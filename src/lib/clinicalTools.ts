import { CLINICAL_GUIDELINES, EHR_PATIENTS, type ClinicalGuideline } from './clinicalData';
import {
  calculateAnionGap,
  calculateCHA2DS2VASc,
  calculateCURB65,
  calculateEGFR,
  calculateWellsPE,
  type MedCalcResult,
} from './medCalc';

export interface DrugInteractionAlert {
  severity: 'critical' | 'major' | 'moderate';
  pair: string;
  mechanism: string;
  clinicalAction: string;
}

export interface DrugCheckReport {
  medicationsChecked: string[];
  eGFRContext?: number;
  alerts: DrugInteractionAlert[];
  safeSummary: string;
}

export function executeFhirQuery(patientId: string, resourceType: 'all' | 'observations' | 'medications' | 'conditions') {
  const patient = EHR_PATIENTS.find((p) => p.id === patientId) ?? EHR_PATIENTS[0];

  const baseMeta = {
    resourceType: 'Bundle',
    patientId: patient.id,
    mrn: patient.mrn,
    patientName: patient.name,
    age: patient.age,
    sex: patient.sex,
  };

  if (resourceType === 'observations') {
    return { ...baseMeta, count: patient.observations.length, observations: patient.observations };
  }
  if (resourceType === 'medications') {
    return { ...baseMeta, count: patient.medications.length, medications: patient.medications };
  }
  if (resourceType === 'conditions') {
    return { ...baseMeta, count: patient.conditions.length, conditions: patient.conditions };
  }

  return {
    ...baseMeta,
    conditions: patient.conditions,
    observations: patient.observations,
    medications: patient.medications,
  };
}

export function executeDrugInteractionCheck(medications: string[], eGFR?: number): DrugCheckReport {
  const normalized = medications.map((m) => m.toLowerCase());
  const has = (patterns: string[]) => normalized.some((m) => patterns.some((p) => m.includes(p)));

  const alerts: DrugInteractionAlert[] = [];

  const hasNsaid = has(['ibuprofen', '布洛芬', 'naproxen', 'diclofenac', '双氯芬酸', 'nsaid', 'celecoxib']);
  const hasArbOrAce = has(['valsartan', '缬沙坦', 'losartan', 'irbesartan', 'enalapril', 'perindopril', '普利', '沙坦']);
  const hasSpironolactone = has(['spironolactone', '螺内酯', 'eplerenone']);
  const hasRivaroxaban = has(['rivaroxaban', '利伐沙班']);
  const hasMetformin = has(['metformin', '二甲双胍']);
  const hasSglt2 = has(['empagliflozin', '恩格列净', 'dapagliflozin', '达格列净', 'canagliflozin']);
  const hasContrast = has(['contrast', '碘对比剂', '造影剂', 'ctpa']);

  if (hasRivaroxaban && hasNsaid) {
    alerts.push({
      severity: 'critical',
      pair: '利伐沙班 (DOAC) + 布洛芬 (NSAID)',
      mechanism: 'NSAIDs 抑制血小板聚集并损伤胃黏膜，叠加 Xa 因子抑制剂抗凝效应显著提高胃肠道及系统性大出血风险。',
      clinicalAction: '立即停用布洛芬；发热止痛可改用物理降温或评估对乙酰氨基酚（注意肝功能）。',
    });
  }

  if (hasNsaid && hasArbOrAce) {
    alerts.push({
      severity: 'critical',
      pair: hasSpironolactone
        ? '缬沙坦 (ARB) + 螺内酯 (利尿剂) + 布洛芬 (NSAID) — “三重打击”'
        : '缬沙坦 (ARB) + 布洛芬 (NSAID)',
      mechanism: 'ARB 扩张出球小动脉而 NSAID 收缩入球小动脉，叠加利尿剂容量耗竭可急剧降低肾小球滤过压，诱发急性肾损伤 (AKI) 与严重高钾血症。',
      clinicalAction: '立即停用 NSAID；复查血肌酐与血钾，必要时暂缓高钾相关药物并监测尿量。',
    });
  }

  if (hasArbOrAce && hasSpironolactone) {
    alerts.push({
      severity: 'major',
      pair: '缬沙坦 (ARB) + 螺内酯 (保钾利尿剂)',
      mechanism: '双重抑制肾素-血管紧张素-醛固酮系统 (RAAS)，在 CKD 基础上显著增加高钾血症风险（当前血钾若 >5.2 mmol/L 需立即干预）。',
      clinicalAction: '密切复查血钾与心电图；若血钾持续 ≥5.5 mmol/L 应暂停螺内酯并启动降钾管理。',
    });
  }

  if (hasRivaroxaban && typeof eGFR === 'number' && eGFR < 50) {
    alerts.push({
      severity: 'critical',
      pair: `利伐沙班 20 mg QD 与低肾功能 (eGFR ${eGFR.toFixed(1)} mL/min/1.73m²)`,
      mechanism: '利伐沙班约 1/3 原形经肾排泄，在 eGFR/CrCl 15–49 mL/min 时继续按 20 mg QD 给药会导致药物蓄积与出血风险上升。',
      clinicalAction: '依据 ESC 2024 房颤指南，非瓣膜性房颤患者 eGFR 15–49 区间应减量至 15 mg 每日一次（随餐口服），并在急性肾损伤期动态复核。',
    });
  }

  if (hasMetformin && (hasContrast || (typeof eGFR === 'number' && eGFR < 45))) {
    alerts.push({
      severity: 'major',
      pair: hasContrast ? '二甲双胍 + 碘对比剂 (CTPA)' : `二甲双胍与肾功能下降 (eGFR ${eGFR?.toFixed(1)})`,
      mechanism: '急性缺氧、肾功能受损或对比剂相关 AKI 可减少二甲双胍清除，增加乳酸性酸中毒风险。',
      clinicalAction: '急性期及拟行 CTPA 碘造影检查前后暂停二甲双胍，造影 48 小时后复查肾功能稳定再恢复使用。',
    });
  }

  if (hasSglt2) {
    alerts.push({
      severity: 'moderate',
      pair: '恩格列净 (SGLT2 抑制剂) — 急性应激期警戒',
      mechanism: '在急性呼吸窘迫、手术前后、感染或摄入减少状态下，SGLT2 抑制剂可能诱发正常血糖性糖尿病酮症酸中毒 (euDKA)。',
      clinicalAction: '急性急诊评估或住院期间建议暂停恩格列净，改用基础/餐时胰岛素平稳控糖并监测血酮。',
    });
  }

  return {
    medicationsChecked: medications,
    eGFRContext: eGFR,
    alerts,
    safeSummary:
      alerts.length > 0
        ? `共检出 ${alerts.length} 项临床药物相互作用或肾功能剂量警示，需优先处理严重警示项。`
        : '在当前核查列表中未发现高危药物相互作用或肾功能剂量禁忌。',
  };
}

export function executeMedCalcTool(formula: string, params: Record<string, unknown>): MedCalcResult {
  const key = formula.toLowerCase();
  if (key.includes('egfr') || key.includes('ckd')) {
    return calculateEGFR({
      creatinineMgDl: Number(params.creatinineMgDl ?? params.scr ?? 1.2),
      age: Number(params.age ?? 65),
      sex: params.sex === 'female' ? 'female' : 'male',
    });
  }
  if (key.includes('cha2ds2') || key.includes('vasc')) {
    return calculateCHA2DS2VASc({
      age: Number(params.age ?? 70),
      sex: params.sex === 'female' ? 'female' : 'male',
      chf: Boolean(params.chf),
      hypertension: Boolean(params.hypertension),
      strokeTia: Boolean(params.strokeTia),
      vascularDisease: Boolean(params.vascularDisease),
      diabetes: Boolean(params.diabetes),
    });
  }
  if (key.includes('curb')) {
    return calculateCURB65({
      confusion: Boolean(params.confusion),
      bunMmolL: Number(params.bunMmolL ?? params.bun ?? 7.0),
      respRate: Number(params.respRate ?? params.rr ?? 20),
      sbp: Number(params.sbp ?? 120),
      dbp: Number(params.dbp ?? 75),
      age: Number(params.age ?? 65),
    });
  }
  if (key.includes('wells')) {
    return calculateWellsPE({
      dvtSigns: Boolean(params.dvtSigns),
      peMostLikely: Boolean(params.peMostLikely),
      heartRateOver100: Boolean(params.heartRateOver100),
      immobilizationOrSurgery: Boolean(params.immobilizationOrSurgery),
      priorDvtPe: Boolean(params.priorDvtPe),
      hemoptysis: Boolean(params.hemoptysis),
      malignancy: Boolean(params.malignancy),
    });
  }
  if (key.includes('anion')) {
    return calculateAnionGap({
      sodium: Number(params.sodium ?? 140),
      chloride: Number(params.chloride ?? 102),
      bicarbonate: Number(params.bicarbonate ?? 24),
      albuminGdL: Number(params.albuminGdL ?? 4.0),
    });
  }

  throw new Error(`未支持的临床计算公式: ${formula}`);
}

export function executeGuidelineSearch(query: string): ClinicalGuideline[] {
  const q = query.toLowerCase();
  const scored = CLINICAL_GUIDELINES.map((g) => {
    let score = 0;
    for (const kw of g.keywords) {
      if (q.includes(kw.toLowerCase())) score += 2;
    }
    if (g.title.toLowerCase().includes(q) || g.excerpt.toLowerCase().includes(q)) {
      score += 1;
    }
    return { g, score };
  })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.g);

  return scored.length > 0 ? scored.slice(0, 3) : CLINICAL_GUIDELINES.slice(0, 2);
}
