import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeDrugInteractionCheck,
  executeFhirQuery,
  executeGuidelineSearch,
  executeMedCalcTool,
} from './clinicalTools';

test('executeFhirQuery returns observations for CKD/AF patient', () => {
  const bundle = executeFhirQuery('pt-ckd-af-01', 'observations');
  assert.equal(bundle.patientId, 'pt-ckd-af-01');
  assert.ok('observations' in bundle && Array.isArray(bundle.observations));
  assert.ok(bundle.observations.length >= 4);
});

test('executeDrugInteractionCheck detects triple whammy, DOAC+NSAID bleeding, and renal rivaroxaban dosing', () => {
  const report = executeDrugInteractionCheck(
    ['利伐沙班片 (Rivaroxaban)', '缬沙坦胶囊 (Valsartan)', '螺内酯片 (Spironolactone)', '布洛芬 (Ibuprofen)'],
    36.4,
  );
  assert.ok(report.alerts.length >= 4, `Expected >=4 critical/major alerts, got ${report.alerts.length}`);
  assert.ok(report.alerts.some((a) => a.pair.includes('利伐沙班') && a.pair.includes('布洛芬')));
  assert.ok(report.alerts.some((a) => a.pair.includes('三重打击')));
  assert.ok(report.alerts.some((a) => a.pair.includes('eGFR 36.4')));
});

test('executeMedCalcTool dispatches formulas deterministically', () => {
  const curb = executeMedCalcTool('curb65', {
    confusion: false,
    bunMmolL: 9.8,
    respRate: 26,
    sbp: 118,
    dbp: 68,
    age: 72,
  });
  assert.equal(curb.formulaId, 'curb65');
  assert.equal(curb.value, 2);
});

test('executeGuidelineSearch returns matched grounded guideline citations', () => {
  const results = executeGuidelineSearch('利伐沙班 房颤 肾功能 抗凝');
  assert.ok(results.length >= 1);
  assert.ok(results.some((g) => g.id === 'esc-2024-af'));
});
