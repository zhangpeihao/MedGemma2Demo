import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EVAL_DIR = path.dirname(fileURLToPath(import.meta.url));
const PY = path.join(EVAL_DIR, '.venv', 'bin', 'python');

const PY_AVAILABLE = fs.existsSync(PY);

// The scoring rules live in Python (eval/run_eval.py) so the eval harness stays
// dependency-free. These tests exercise that Python code directly.
function runPy(snippet: string): string {
  return execFileSync(PY, ['-c', snippet], {
    cwd: EVAL_DIR,
    encoding: 'utf8',
  });
}

const IMPORT = `
import sys
sys.path.insert(0, ".")
from run_eval import score_pneumonia, score_retina, extract_letter, extract_yesno
`;

// The Python venv is a local, uncommitted artifact. Skip rather than fail when
// it has not been provisioned (see eval/README.md).
const skip = PY_AVAILABLE ? false : 'eval/.venv not provisioned';

test('score_pneumonia treats explicit negation as normal', { skip }, () => {
  const out = runPy(`${IMPORT}
print(score_pneumonia("胸部X光片正常，未见肺炎征象。肺野通透，无明显浸润影、实变或结节。"))`);
  assert.equal(out.trim(), '0');
});

test('score_pneumonia detects consolidation as pneumonia', { skip }, () => {
  const out = runPy(`${IMPORT}
print(score_pneumonia("右肺下叶可见片状、弥漫性阴影，提示肺实质内有渗出或炎症。右肺下叶片状密度增高，符合肺炎的影像学表现。"))`);
  assert.equal(out.trim(), '1');
});

test('score_pneumonia prefers negation over bare keyword mention', { skip }, () => {
  // The model often writes "肺炎 低" in its differential list while the
  // impression says the study is normal. Negation must win.
  const out = runPy(`${IMPORT}
print(score_pneumonia("胸部X光片未见急性肺炎。肺炎 低 影像学上无肺部实变或浸润影。"))`);
  assert.equal(out.trim(), '0');
});

test('score_pneumonia returns unknown when no signal is present', { skip }, () => {
  const out = runPy(`${IMPORT}
print(score_pneumonia("心影轮廓清晰，纵隔未见异常。"))`);
  assert.equal(out.trim(), '?');
});

test('score_retina maps glaucoma and RVO correctly', { skip }, () => {
  const out = runPy(`${IMPORT}
print(score_retina("视盘凹陷加深，杯盘比增大，符合青光眼表现。"))`);
  assert.equal(out.trim(), '1');

  const rvo = runPy(`${IMPORT}
print(score_retina("眼底可见视网膜静脉阻塞表现，沿血管分布的出血。"))`);
  assert.equal(rvo.trim(), '4');
});

test('score_retina falls back to healthy and unknown', { skip }, () => {
  const healthy = runPy(`${IMPORT}
print(score_retina("眼底结构清晰，未见异常，健康视网膜。"))`);
  assert.equal(healthy.trim(), '2');

  const unknown = runPy(`${IMPORT}
print(score_retina("图像质量尚可，建议复查。"))`);
  assert.equal(unknown.trim(), '?');
});

test('extract_letter prefers an explicit answer marker', { skip }, () => {
  const out = runPy(`${IMPORT}
print(extract_letter("分析过程略。综上，答案: B。"))`);
  assert.equal(out.trim(), 'B');

  const bold = runPy(`${IMPORT}
print(extract_letter("**答案：C**"))`);
  assert.equal(bold.trim(), 'C');
});

test('extract_letter falls back to first standalone option letter', { skip }, () => {
  const out = runPy(`${IMPORT}
print(extract_letter("选项 A 是正确处理方式。"))`);
  assert.equal(out.trim(), 'A');
});

test('extract_letter returns unknown when no option is present', { skip }, () => {
  const out = runPy(`${IMPORT}
print(extract_letter("该病例需要进一步检查。"))`);
  assert.equal(out.trim(), '?');
});

test('extract_yesno handles explicit markers and bare tokens', { skip }, () => {
  const explicit = runPy(`${IMPORT}
print(extract_yesno("结论: no"))`);
  assert.equal(explicit.trim(), 'no');

  const bare = runPy(`${IMPORT}
print(extract_yesno("the study does not support the hypothesis"))`);
  assert.equal(bare.trim(), 'no');

  const maybe = runPy(`${IMPORT}
print(extract_yesno("证据不足，可能需要进一步研究。"))`);
  assert.equal(maybe.trim(), 'maybe');
});

test('extract_yesno reads a substantive conclusion without an explicit marker', { skip }, () => {
  // The model often omits the requested "答案: X" marker but still states a
  // clear conclusion. This is the shape seen in the real PubMedQA run.
  const neg = runPy(`${IMPORT}
print(extract_yesno("根据研究结果，两组之间没有统计学上的显著差异（p = 0.20）。因此，该研究不支持同时进行修复能显著改善 OAB 症状的假设。"))`);
  assert.equal(neg.trim(), 'no');

  const pos = runPy(`${IMPORT}
print(extract_yesno("结果显示手术和放疗对所有分期的生存率均有显著改善，是独立于年龄的强有力预测因素。"))`);
  assert.equal(pos.trim(), 'yes');
});

test('extract_yesno returns unknown for an unrelated answer', { skip }, () => {
  const out = runPy(`${IMPORT}
print(extract_yesno("请重新上传影像资料。"))`);
  assert.equal(out.trim(), '?');
});
