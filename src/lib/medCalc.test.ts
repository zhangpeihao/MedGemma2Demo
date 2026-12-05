import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAnionGap,
  calculateCHA2DS2VASc,
  calculateCURB65,
  calculateEGFR,
  calculateWellsPE,
  recommendMedGemmaDeployment,
  umolToMgDl,
} from './medCalc';

test('CKD-EPI 2021 eGFR computes accurate stage G3b for 72yo male with Scr 1.92 mg/dL', () => {
  const res = calculateEGFR({ creatinineMgDl: 1.92, age: 72, sex: 'male' });
  assert.ok(res.value >= 34 && res.value <= 39, `Expected eGFR ~36, got ${res.value}`);
  assert.equal(res.riskLevel, 'moderate');
  assert.match(res.stageOrCategory, /G3b/);
  assert.match(res.pythonCode, /ckd_epi_2021_egfr/);
});

test('CKD-EPI 2021 eGFR computes normal stage G1 for healthy young female', () => {
  const res = calculateEGFR({ creatinineMgDl: 0.7, age: 30, sex: 'female' });
  assert.ok(res.value >= 110, `Expected eGFR >= 110, got ${res.value}`);
  assert.equal(res.riskLevel, 'low');
  assert.match(res.stageOrCategory, /G1/);
});

test('CKD-EPI 2021 eGFR rejects non-positive inputs', () => {
  assert.throws(() => calculateEGFR({ creatinineMgDl: 0, age: 50, sex: 'male' }));
  assert.throws(() => calculateEGFR({ creatinineMgDl: 1.0, age: -5, sex: 'female' }));
});

test('umolToMgDl converts creatinine accurately', () => {
  assert.equal(umolToMgDl(88.4), 1);
  assert.equal(umolToMgDl(176.8), 2);
});

test('CHA2DS2-VASc scores high risk properly for 72yo male with HTN and CHF', () => {
  const res = calculateCHA2DS2VASc({
    age: 72,
    sex: 'male',
    chf: true,
    hypertension: true,
    strokeTia: false,
    vascularDisease: false,
    diabetes: false,
  });
  assert.equal(res.value, 3);
  assert.equal(res.riskLevel, 'high');
});

test('CURB-65 classifies inpatient and ICU risk boundaries accurately', () => {
  const mod = calculateCURB65({
    confusion: false,
    bunMmolL: 9.8,
    respRate: 26,
    sbp: 118,
    dbp: 68,
    age: 72,
  });
  assert.equal(mod.value, 2);
  assert.equal(mod.riskLevel, 'moderate');

  const high = calculateCURB65({
    confusion: true,
    bunMmolL: 11.2,
    respRate: 32,
    sbp: 85,
    dbp: 55,
    age: 76,
  });
  assert.equal(high.value, 5);
  assert.equal(high.riskLevel, 'high');
});

test('Wells PE distinguishes unlikely vs likely pulmonary embolism', () => {
  const likely = calculateWellsPE({
    dvtSigns: true,
    peMostLikely: true,
    heartRateOver100: true,
    immobilizationOrSurgery: true,
    priorDvtPe: false,
    hemoptysis: false,
    malignancy: false,
  });
  assert.equal(likely.value, 9);
  assert.equal(likely.riskLevel, 'high');
  assert.match(likely.stageOrCategory, /PE 很可能/);
});

test('Corrected Anion Gap adjusts for hypoalbuminemia', () => {
  const res = calculateAnionGap({
    sodium: 140,
    chloride: 102,
    bicarbonate: 22,
    albuminGdL: 2.0,
  });
  // Uncorrected = 16; Corrected = 16 + 2.5*(4-2) = 21
  assert.equal(res.value, 21);
  assert.equal(res.riskLevel, 'high');
});

test('MedGemma deployment advisor maps edge/offline to 4B E4B and hospital cluster to 26B MoE', () => {
  const edge = recommendMedGemmaDeployment({
    hardware: 'edge_device',
    privacyMode: 'strict_offline',
    workload: 'quick_triage_dictation',
  });
  assert.equal(edge.recommendedVariant, 'MedGemma 2 4B (E4B)');

  const cluster = recommendMedGemmaDeployment({
    hardware: 'cloud_cluster',
    privacyMode: 'hospital_intranet',
    workload: 'ehr_agent_multimodal',
  });
  assert.equal(cluster.recommendedVariant, 'MedGemma 2 26B MoE');
});
