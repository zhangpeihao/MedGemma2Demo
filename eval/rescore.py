#!/usr/bin/env python3
"""Re-score an existing eval result file with the current scoring rules.

Useful when the label-extraction rules change: the raw model answers are
already stored in the result JSON, so no inference has to be repeated.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from run_eval import (  # noqa: E402
    PNEUMONIA_LABELS,
    RETINA_LABELS,
    CaseResult,
    extract_letter,
    extract_yesno,
    summarize,
)


def rescore(case: dict) -> CaseResult:
    ds = case["dataset"]
    if ds == "pneumoniamnist_128":
        pred = case["prediction"]
        label_map = PNEUMONIA_LABELS
    elif ds == "retinamnist_224":
        pred = case["prediction"]
        label_map = RETINA_LABELS
    elif ds == "medqa":
        pred = extract_letter(case.get("raw_excerpt", ""))
        label_map = None
    elif ds == "pubmedqa":
        pred = extract_yesno(case.get("raw_excerpt", ""))
        label_map = None
    else:
        return CaseResult(**case)

    gold = case["ground_truth"]
    extra = dict(case.get("extra", {}))
    if label_map is not None:
        # Vision: gold is stored as the label name, prediction as the index.
        inv = {v: k for k, v in label_map.items()}
        gold_key = str(inv.get(gold, "?"))
        correct = pred == gold_key
        extra["pred_label"] = (
            label_map.get(int(pred), "无法判定") if pred not in ("?", "") else "无法判定"
        )
    else:
        # Text: gold is already the label string.
        correct = pred == gold

    extra["rescored"] = True
    return CaseResult(
        dataset=ds,
        case_id=case["case_id"],
        ground_truth=gold,
        prediction=pred,
        correct=correct,
        latency_ms=case["latency_ms"],
        raw_excerpt=case.get("raw_excerpt", ""),
        error=case.get("error"),
        extra=extra,
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("infile")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    data = json.loads(Path(args.infile).read_text(encoding="utf-8"))
    cases = [rescore(c) for c in data["cases"]]
    summary = summarize(cases)
    summary["rescored_from"] = args.infile

    out = Path(args.out) if args.out else Path(args.infile).with_name(
        Path(args.infile).stem + "-rescored.json"
    )
    out.write_text(
        json.dumps(
            {"summary": summary, "cases": [asdict(c) for c in cases]},
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print(f"\nwritten to {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
