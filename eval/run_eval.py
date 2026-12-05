#!/usr/bin/env python3
"""Evaluate the local MedGemma 2 llama.cpp service on public medical datasets.

Two tracks are implemented:

1. Vision track (MedMNIST v2)
   - pneumoniamnist_128 : pediatric chest X-ray, binary (normal / pneumonia)
   - retinamnist_224    : retinal fundus photographs, 5 diagnostic classes
   Images are rendered to PNG and sent through the demo app's own
   `/api/medgemma/analyze-image` endpoint, so the measurement covers the
   full production path (Express route -> llama.cpp -> JSON schema parse).

2. Text track
   - MedQA-USMLE (4-option multiple choice, test split)
   - PubMedQA pqa_labeled (yes / no / maybe)
   Questions are sent through the demo app's `/api/medgemma/agent` endpoint
   with the local engine, which exercises the FHIR / Med-Calc / drug
   interaction / guideline tool-calling loop.

Usage:
    eval/.venv/bin/python eval/run_eval.py --track vision --n 20
    eval/.venv/bin/python eval/run_eval.py --track text --n 30
    eval/.venv/bin/python eval/run_eval.py --track all --n 20
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import re
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, asdict
from pathlib import Path
from typing import Any, Iterable

import numpy as np
from PIL import Image

EVAL_DIR = Path(__file__).resolve().parent
DATA_DIR = EVAL_DIR / "data"
RESULTS_DIR = EVAL_DIR / "results"

APP_BASE = os.environ.get("EVAL_APP_BASE", "http://127.0.0.1:3000")

# ---------------------------------------------------------------------------
# MedMNIST label maps (see https://medmnist.com/)
# ---------------------------------------------------------------------------

PNEUMONIA_LABELS = {
    0: "正常 (normal)",
    1: "肺炎 (pneumonia)",
}

RETINA_LABELS = {
    0: "糖尿病视网膜病变 (diabetic retinopathy)",
    1: "青光眼 (glaucoma)",
    2: "健康视网膜 (healthy)",
    3: "年龄相关性黄斑变性 (AMD)",
    4: "视网膜静脉阻塞 (RVO)",
}

# Reference accuracy for context. MedMNIST v2 publishes balanced-accuracy
# targets for 2D models; a 4B general-purpose VLM is not expected to reach
# them, but the gap indicates how much headroom the demo loses versus a
# task-specialised classifier.
#
# Source: https://medmnist.com/ (MedMNIST v2, Yang et al., Sci Data 2023)
PUBLISHED_BALANCED_ACCURACY = {
    "pneumoniamnist_128": 0.867,
    "retinamnist_224": 0.703,
}


@dataclass
class CaseResult:
    dataset: str
    case_id: str
    ground_truth: str
    prediction: str
    correct: bool
    latency_ms: int
    raw_excerpt: str = ""
    error: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)


# ---------------------------------------------------------------------------
# HTTP helper
# ---------------------------------------------------------------------------


def post_json(path: str, payload: dict[str, Any], timeout: int = 900) -> tuple[int, dict[str, Any]]:
    """POST JSON to the demo app using urllib (no third-party deps)."""
    import urllib.error
    import urllib.request

    url = f"{APP_BASE}{path}"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", "replace")
        try:
            return exc.code, json.loads(body)
        except json.JSONDecodeError:
            return exc.code, {"error": body[:500]}
    except Exception as exc:  # noqa: BLE001 - surfaced to the caller
        return 0, {"error": f"{type(exc).__name__}: {exc}"}


# ---------------------------------------------------------------------------
# Vision track
# ---------------------------------------------------------------------------

VISION_PROMPTS = {
    "pneumoniamnist_128": {
        "modality": "放射科 · 胸部 X 光片 (Chest X-Ray, pediatric)",
        "question": (
            "请对该胸部X光片进行判读，判断是否存在肺炎征象，并简要说明主要影像学表现。"
        ),
    },
    "retinamnist_224": {
        "modality": "眼科 · 眼底照相 (Retinal fundus photograph)",
        "question": (
            "请对该眼底照相进行判读，给出最可能的眼底疾病诊断，并简要说明主要影像学表现。"
        ),
    },
}


def npz_to_png_bytes(image: np.ndarray) -> tuple[bytes, str]:
    """Convert a MedMNIST array to PNG bytes.

    pneumoniamnist is grayscale (H, W); retinamnist is RGB (H, W, 3).
    """
    arr = image
    if arr.ndim == 2:
        img = Image.fromarray(arr, mode="L").convert("RGB")
    elif arr.ndim == 3 and arr.shape[2] == 3:
        img = Image.fromarray(arr, mode="RGB")
    else:
        raise ValueError(f"unexpected image shape {arr.shape}")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue(), "image/png"


def build_vision_case(dataset: str, index: int, split: str) -> dict[str, Any]:
    data = np.load(DATA_DIR / f"{dataset}.npz")
    images = data[f"{split}_images"]
    labels = data[f"{split}_labels"].ravel()
    img = images[index]
    label = int(labels[index])
    png_bytes, mime = npz_to_png_bytes(img)
    return {
        "png_b64": base64.b64encode(png_bytes).decode("ascii"),
        "mime": mime,
        "label": label,
        "prompt_cfg": VISION_PROMPTS[dataset],
    }


def score_pneumonia(text: str) -> str:
    """Map the free-text radiology report to a binary pneumonia label."""
    t = text.lower()
    # Explicit negation handling first: 'no pneumonia' must beat 'pneumonia'.
    neg_patterns = [
        r"未见[^。；;]{0,12}肺炎",
        r"无[^。；;]{0,12}肺炎",
        r"不存在[^。；;]{0,12}肺炎",
        r"排除[^。；;]{0,12}肺炎",
        r"no\s+(evidence\s+of\s+)?pneumonia",
    ]
    pos_patterns = [
        r"肺炎",
        r"实变",
        r"渗出",
        r"浸润",
        r"肺部感染",
        r"pneumonia",
        r"consolidat",
        r"opacit",
        r"infiltrat",
    ]
    for pat in neg_patterns:
        if re.search(pat, t):
            return "0"
    for pat in pos_patterns:
        if re.search(pat, t):
            return "1"
    return "?"


def score_retina(text: str) -> str:
    """Map the free-text report to one of the 5 retina classes."""
    t = text.lower()
    rules = [
        ("1", [r"青光眼", r"glaucoma", r"杯盘比", r"视盘凹陷"]),
        ("4", [r"静脉阻塞", r"retinal vein occlusion", r"\brvo\b", r"视网膜静脉"]),
        ("3", [r"黄斑变性", r"\bamd\b", r"macular degeneration", r"drusen", r"玻璃膜疣"]),
        ("0", [r"糖尿病视网膜病变", r"diabetic retinopathy", r"微血管瘤", r"出血点", r"渗出"]),
    ]
    for label, pats in rules:
        for pat in pats:
            if re.search(pat, t):
                return label
    if re.search(r"健康|正常|healthy|normal", t):
        return "2"
    return "?"


def run_vision(
    dataset: str, n: int, split: str, model_variant: str, engine: str, workers: int
) -> list[CaseResult]:
    data = np.load(DATA_DIR / f"{dataset}.npz")
    labels = data[f"{split}_labels"].ravel()
    total = len(labels)
    # Walk the test split with a fixed stride so every class is covered.
    idxs = list(range(total))
    if n < total:
        step = total / n
        idxs = [int(i * step) for i in range(n)]

    label_map = PNEUMONIA_LABELS if dataset == "pneumoniamnist_128" else RETINA_LABELS
    scorer = score_pneumonia if dataset == "pneumoniamnist_128" else score_retina

    def one(idx: int) -> CaseResult:
        case = build_vision_case(dataset, idx, split)
        payload = {
            "customImageBase64": case["png_b64"],
            "customImageMimeType": case["mime"],
            "clinicalHistory": "未提供额外病史",
            "question": case["prompt_cfg"]["question"],
            "modelVariant": model_variant,
            "inferenceEngine": engine,
        }
        t0 = time.time()
        status, body = post_json("/api/medgemma/analyze-image", payload)
        latency = int((time.time() - t0) * 1000)

        if status != 200 or "error" in body:
            err = str(body.get("error", body))[:300]
            return CaseResult(
                dataset, str(idx), label_map[case["label"]], "", False, latency, error=err
            )

        analysis = body.get("analysis", {})
        blob = " ".join(
            str(analysis.get(k, ""))
            for k in ("impression", "clinicalCaveat", "recommendedWorkup")
        )
        blob += " " + " ".join(
            " ".join(str(v) for v in f.values()) for f in analysis.get("findings", [])
        )
        blob += " " + " ".join(
            " ".join(str(v) for v in d.values()) for d in analysis.get("differentials", [])
        )
        pred = scorer(blob)
        return CaseResult(
            dataset,
            str(idx),
            label_map[case["label"]],
            pred,
            pred == str(case["label"]),
            latency,
            raw_excerpt=blob.strip()[:600],
            extra={
                "pred_label": label_map.get(int(pred), "无法判定") if pred != "?" else "无法判定"
            },
        )

    results: list[CaseResult] = []
    done = 0
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for res in pool.map(one, idxs):
            done += 1
            results.append(res)
            if res.error:
                print(f"  [{done}/{len(idxs)}] idx={res.case_id} ERROR: {res.error}", flush=True)
            else:
                gt = res.ground_truth
                pred_txt = res.extra.get("pred_label", res.prediction)
                flag = "OK " if res.correct else "X  "
                print(f"  [{done}/{len(idxs)}] {flag}idx={res.case_id} gt={gt} pred={pred_txt} ({res.latency_ms}ms)", flush=True)
    return results


# ---------------------------------------------------------------------------
# Text track
# ---------------------------------------------------------------------------

MEDQA_OPTIONS = ["A", "B", "C", "D"]


def load_medqa(split: str = "test") -> list[dict[str, Any]]:
    """Load MedQA-USMLE.

    The HF JSONL export uses `sent1` for the stem, `ending0..ending3` for the
    four options and `label` for the 0-based gold index.
    """
    path = DATA_DIR / "medqa" / f"{split}.json"
    rows = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def load_pubmedqa() -> list[dict[str, Any]]:
    import pyarrow.parquet as pq

    t = pq.read_table(DATA_DIR / "pubmedqa" / "pqa_labeled" / "train-00000-of-00001.parquet")
    d = t.to_pydict()
    out = []
    for i in range(len(d["question"])):
        ctx = d["context"][i]
        contexts = ctx.get("contexts", []) if isinstance(ctx, dict) else []
        out.append(
            {
                "id": d["pubid"][i],
                "question": d["question"][i],
                "context": " ".join(contexts),
                "answer": d["final_decision"][i],
            }
        )
    return out


def extract_letter(text: str) -> str:
    """Pull the multiple-choice letter out of a free-text answer."""
    t = text.strip()
    # Prefer an explicit "答案: X" / "Answer: X" style marker.
    m = re.search(r"(?:答案|结论|最终答案|answer|option|选项)\s*(?:是|为|:|：)?\s*[\(\[]?([A-D])[\)\].。,，]?", t, re.I)
    if m:
        return m.group(1).upper()
    # Otherwise take the first standalone option letter.
    m = re.search(r"\b([A-D])\b", t)
    if m:
        return m.group(1).upper()
    return "?"


def extract_yesno(text: str) -> str:
    """Map a PubMedQA answer to yes / no / maybe.

    The model is not always obedient about the requested "答案: X" marker, so
    this falls back to reading the substantive conclusion. The semantic
    fallbacks are checked before the bare token scan, because a single
    stray "no" can appear inside an otherwise affirmative discussion.
    """
    t = text.lower()
    m = re.search(r"(?:答案|结论|最终答案|answer)\s*(?:是|为|:|：)?\s*\**\s*(yes|no|maybe|是|否|可能)\b", t, re.I)
    if m:
        v = m.group(1).lower()
        return {"是": "yes", "否": "no", "可能": "maybe"}.get(v, v)

    # Semantic negatives: the model states a hypothesis is unsupported.
    neg_patterns = [
        r"不支持[^。；;]{0,20}假设",
        r"不支持[^。；;]{0,20}结论",
        r"未显示[^。；;]{0,24}(?:差异|益处|改善|效果|获益)",
        r"没有(?:统计学上的)?显著差异",
        r"无显著差异",
        r"并未(?:显著)?(?:被)?(?:影响|降低|升高|改变)",
        r"不支持该",
        r"does not support",
        r"no significant (?:difference|effect|association|benefit)",
        r"did not (?:significantly )?(?:reduce|increase|improve|affect)",
        r"failed to (?:show|demonstrate)",
    ]
    for pat in neg_patterns:
        if re.search(pat, t):
            return "no"

    # Semantic affirmatives: the model states a significant effect / association.
    pos_patterns = [
        r"显著(?:改善|降低|升高|增加|影响)",
        r"存在显著(?:差异|关联|影响)",
        r"是[^。；;]{0,20}(?:独立|强有力)(?:的)?(?:预测)?(?:因素|指标)",
        r"显著高于|显著低于",
        r"significantly (?:improved|reduced|increased|associated)",
        r"significant(?:ly)? (?:difference|association|effect)",
        r"strong(?:ly)? (?:independent )?predictor",
    ]
    for pat in pos_patterns:
        if re.search(pat, t):
            return "yes"

    for v in ("maybe", "no", "yes"):
        if re.search(rf"\b{v}\b", t):
            return v
    if re.search(r"\b是\b", t):
        return "yes"
    if re.search(r"\b否\b", t):
        return "no"
    if re.search(r"可能", t):
        return "maybe"
    return "?"


def run_text(n: int, model_variant: str, engine: str, workers: int) -> list[CaseResult]:
    results: list[CaseResult] = []

    medqa = load_medqa("test")
    idxs = list(range(len(medqa)))
    if n < len(medqa):
        step = len(medqa) / n
        idxs = [int(i * step) for i in range(n)]

    def one_medqa(idx: int) -> CaseResult:
        row = medqa[idx]
        endings = [str(row.get(f"ending{i}", "")) for i in range(4)]
        opt_text = "\n".join(f"{k}. {v}" for k, v in zip(MEDQA_OPTIONS, endings))
        gold = MEDQA_OPTIONS[int(row["label"])]
        prompt = (
            "请回答下列医学选择题，并给出结论。\n"
            f"题目：{row.get('sent1', '')}\n{opt_text}\n"
            "请在回答的最后一行明确写出「答案: X」，其中 X 为 A、B、C 或 D。"
        )
        t0 = time.time()
        status, body = post_json(
            "/api/medgemma/agent",
            {
                "patientId": "pt-ckd-af-01",
                "prompt": prompt,
                "modelVariant": model_variant,
                "inferenceEngine": engine,
            },
        )
        latency = int((time.time() - t0) * 1000)
        if status != 200 or "error" in body:
            err = str(body.get("error", body))[:300]
            return CaseResult(
                "medqa", row.get("id", str(idx)), gold, "", False, latency, error=err
            )
        answer = body.get("answer", "")
        pred = extract_letter(answer)
        return CaseResult(
            "medqa",
            row.get("id", str(idx)),
            gold,
            pred,
            pred == gold,
            latency,
            # Store the full answer: the model puts its final "答案: X" line at
            # the end, so a head-only excerpt would make rescoring impossible.
            raw_excerpt=answer.strip(),
            extra={"tool_trace_len": len(body.get("toolTrace", []))},
        )

    print(f"MedQA-USMLE: {len(idxs)} cases", flush=True)
    done = 0
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for res in pool.map(one_medqa, idxs):
            done += 1
            results.append(res)
            if res.error:
                print(f"  [{done}/{len(idxs)}] ERROR: {res.error}", flush=True)
            else:
                flag = "OK " if res.correct else "X  "
                print(
                    f"  [{done}/{len(idxs)}] {flag}gold={res.ground_truth} pred={res.prediction} ({res.latency_ms}ms)",
                    flush=True,
                )

    pubmed = load_pubmedqa()
    pidxs = list(range(len(pubmed)))
    if n < len(pubmed):
        step = len(pubmed) / n
        pidxs = [int(i * step) for i in range(n)]

    def one_pubmed(idx: int) -> CaseResult:
        row = pubmed[idx]
        prompt = (
            "请依据以下文献摘要回答 yes / no / maybe 问题。\n"
            f"文献摘要：{row['context'][:1200]}\n"
            f"问题：{row['question']}\n"
            "请在回答的最后一行明确写出「答案: yes」或「答案: no」或「答案: maybe」。"
        )
        t0 = time.time()
        status, body = post_json(
            "/api/medgemma/agent",
            {
                "patientId": "pt-ckd-af-01",
                "prompt": prompt,
                "modelVariant": model_variant,
                "inferenceEngine": engine,
            },
        )
        latency = int((time.time() - t0) * 1000)
        if status != 200 or "error" in body:
            err = str(body.get("error", body))[:300]
            return CaseResult(
                "pubmedqa", row["id"], row["answer"], "", False, latency, error=err
            )
        answer = body.get("answer", "")
        pred = extract_yesno(answer)
        gold = row["answer"].lower()
        return CaseResult(
            "pubmedqa",
            row["id"],
            gold,
            pred,
            pred == gold,
            latency,
            # Full answer, for the same reason as the medqa track above.
            raw_excerpt=answer.strip(),
            extra={"tool_trace_len": len(body.get("toolTrace", []))},
        )

    print(f"PubMedQA: {len(pidxs)} cases", flush=True)
    done = 0
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for res in pool.map(one_pubmed, pidxs):
            done += 1
            results.append(res)
            if res.error:
                print(f"  [{done}/{len(pidxs)}] ERROR: {res.error}", flush=True)
            else:
                flag = "OK " if res.correct else "X  "
                print(
                    f"  [{done}/{len(pidxs)}] {flag}gold={res.ground_truth} pred={res.prediction} ({res.latency_ms}ms)",
                    flush=True,
                )

    return results


# ---------------------------------------------------------------------------
# Reporting
# ---------------------------------------------------------------------------


def summarize(results: list[CaseResult]) -> dict[str, Any]:
    by_ds: dict[str, list[CaseResult]] = defaultdict(list)
    for r in results:
        by_ds[r.dataset].append(r)

    summary: dict[str, Any] = {"datasets": {}, "total": len(results)}
    for ds, rows in sorted(by_ds.items()):
        errors = [r for r in rows if r.error]
        scored = [r for r in rows if not r.error]
        correct = sum(1 for r in scored if r.correct)
        unparsable = sum(1 for r in scored if r.prediction == "?")
        lats = sorted(r.latency_ms for r in rows)
        summary["datasets"][ds] = {
            "n": len(rows),
            "n_errors": len(errors),
            "n_scored": len(scored),
            "accuracy": round(correct / len(scored), 4) if scored else None,
            "correct": correct,
            "unparsable_predictions": unparsable,
            "latency_ms": {
                "min": lats[0] if lats else None,
                "median": lats[len(lats) // 2] if lats else None,
                "p90": lats[int(len(lats) * 0.9)] if lats else None,
                "max": lats[-1] if lats else None,
                "mean": round(sum(lats) / len(lats)) if lats else None,
            },
            "error_kinds": dict(Counter(r.error.split(":")[0][:60] for r in errors)),
        }
        if ds in PUBLISHED_BALANCED_ACCURACY and summary["datasets"][ds]["accuracy"] is not None:
            summary["datasets"][ds]["published_balanced_accuracy_ref"] = PUBLISHED_BALANCED_ACCURACY[ds]
    return summary


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--track", choices=["vision", "text", "all"], default="all")
    ap.add_argument("--n", type=int, default=20, help="samples per dataset")
    ap.add_argument("--split", default="test")
    ap.add_argument("--model-variant", default="4B-E4B")
    ap.add_argument("--engine", default="llama-server-env")
    ap.add_argument("--datasets", default="pneumoniamnist_128,retinamnist_224")
    ap.add_argument("--workers", type=int, default=4, help="concurrent requests (match llama-server slots)")
    ap.add_argument("--out", default=None, help="output json path")
    args = ap.parse_args()

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)

    all_results: list[CaseResult] = []
    t_start = time.time()

    if args.track in ("vision", "all"):
        for ds in [d.strip() for d in args.datasets.split(",") if d.strip()]:
            print(f"\n=== MedMNIST vision: {ds} (split={args.split}, n={args.n}) ===", flush=True)
            all_results.extend(
                run_vision(ds, args.n, args.split, args.model_variant, args.engine, args.workers)
            )

    if args.track in ("text", "all"):
        print(f"\n=== Public medical QA text track (n={args.n} per dataset) ===", flush=True)
        all_results.extend(run_text(args.n, args.model_variant, args.engine, args.workers))

    summary = summarize(all_results)
    summary["wall_clock_seconds"] = int(time.time() - t_start)
    summary["config"] = {
        "track": args.track,
        "n_per_dataset": args.n,
        "split": args.split,
        "model_variant": args.model_variant,
        "engine": args.engine,
        "workers": args.workers,
        "app_base": APP_BASE,
    }

    ts = time.strftime("%Y%m%d-%H%M%S")
    out_path = Path(args.out) if args.out else RESULTS_DIR / f"eval-{ts}.json"
    out_path.write_text(
        json.dumps(
            {
                "summary": summary,
                "cases": [asdict(c) for c in all_results],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    print("\n" + "=" * 68)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print("=" * 68)
    print(f"results written to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
