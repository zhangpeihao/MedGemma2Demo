export type RiskLevel = 'low' | 'moderate' | 'high';

export interface MedCalcResult {
  formulaId: string;
  formulaName: string;
  value: number;
  unit: string;
  secondaryValue?: string;
  riskLevel: RiskLevel;
  riskLabel: string;
  stageOrCategory: string;
  interpretation: string;
  recommendation: string;
  formulaSummary: string;
  pythonCode: string;
}

export interface EgfrInput {
  creatinineMgDl: number;
  age: number;
  sex: 'male' | 'female';
}

export function umolToMgDl(umolPerL: number): number {
  return Number((umolPerL / 88.4).toFixed(2));
}

export function calculateEGFR(input: EgfrInput): MedCalcResult {
  const { creatinineMgDl, age, sex } = input;
  if (!Number.isFinite(creatinineMgDl) || creatinineMgDl <= 0 || !Number.isFinite(age) || age <= 0) {
    throw new Error('血肌酐和年龄必须为正数');
  }

  const kappa = sex === 'female' ? 0.7 : 0.9;
  const alpha = sex === 'female' ? -0.241 : -0.302;
  const sexFactor = sex === 'female' ? 1.012 : 1.0;

  const ratio = creatinineMgDl / kappa;
  const minPart = Math.pow(Math.min(ratio, 1), alpha);
  const maxPart = Math.pow(Math.max(ratio, 1), -1.2);
  const agePart = Math.pow(0.9938, age);
  const raw = 142 * minPart * maxPart * agePart * sexFactor;
  const value = Math.round(raw * 10) / 10;

  let stageOrCategory = 'G1 正常或偏高';
  let riskLevel: RiskLevel = 'low';
  let riskLabel = '肾功能正常';
  let recommendation = '常规随访；若合并蛋白尿或糖尿病，建议每年复查 eGFR 及 UACR。';

  if (value >= 90) {
    stageOrCategory = 'G1 (≥90)';
    riskLevel = 'low';
    riskLabel = '正常或偏高';
  } else if (value >= 60) {
    stageOrCategory = 'G2 (60–89)';
    riskLevel = 'low';
    riskLabel = '轻度下降';
    recommendation = '关注血压、血糖控制，避免长期大剂量肾毒性药物（如 NSAIDs）。';
  } else if (value >= 45) {
    stageOrCategory = 'G3a (45–59)';
    riskLevel = 'moderate';
    riskLabel = '轻中度下降';
    recommendation = '需核查所有经肾排泄药物（如直接口服抗凝药、二甲双胍、抗生素）剂量，每 3–6 个月复查肾功能。';
  } else if (value >= 30) {
    stageOrCategory = 'G3b (30–44)';
    riskLevel = 'moderate';
    riskLabel = '中重度下降';
    recommendation = '显著增加药物蓄积与高钾风险，必须依据肾功能调整抗凝药与降糖药方案，建议肾内科会诊。';
  } else if (value >= 15) {
    stageOrCategory = 'G4 (15–29)';
    riskLevel = 'high';
    riskLabel = '重度下降';
    recommendation = '停用二甲双胍及肾毒性造影剂/NSAIDs，严格监测电解质与酸碱平衡，肾内科专科随访。';
  } else {
    stageOrCategory = 'G5 (<15)';
    riskLevel = 'high';
    riskLabel = '肾衰竭期';
    recommendation = '肾脏替代治疗评估（透析/移植）并严密监测容量、血钾与尿毒症症状。';
  }

  const umolApprox = Math.round(creatinineMgDl * 88.4);

  return {
    formulaId: 'egfr_ckd_epi_2021',
    formulaName: 'CKD-EPI 2021 估算肾小球滤过率 (eGFR)',
    value,
    unit: 'mL/min/1.73m²',
    secondaryValue: `Scr ${creatinineMgDl.toFixed(2)} mg/dL (≈ ${umolApprox} µmol/L)`,
    riskLevel,
    riskLabel,
    stageOrCategory,
    interpretation: `基于 2021 无种族因子 CKD-EPI 肌酐方程，估算 eGFR 为 ${value.toFixed(1)} mL/min/1.73m²，对应 KDIGO 分期 ${stageOrCategory}。`,
    recommendation,
    formulaSummary: 'eGFR = 142 × min(Scr/κ, 1)^α × max(Scr/κ, 1)^(-1.200) × 0.9938^Age × [1.012 if Female]',
    pythonCode: `def ckd_epi_2021_egfr(scr_mg_dl: float, age: int, sex: str) -> float:
    kappa = 0.7 if sex == "female" else 0.9
    alpha = -0.241 if sex == "female" else -0.302
    sex_factor = 1.012 if sex == "female" else 1.0
    ratio = scr_mg_dl / kappa
    egfr = 142 * (min(ratio, 1.0) ** alpha) * (max(ratio, 1.0) ** -1.200) * (0.9938 ** age) * sex_factor
    return round(egfr, 1)

# Executed parameters
result = ckd_epi_2021_egfr(scr_mg_dl=${creatinineMgDl.toFixed(2)}, age=${age}, sex="${sex}")
# => ${value.toFixed(1)} mL/min/1.73m² (${stageOrCategory})`,
  };
}

export interface Cha2ds2VascInput {
  age: number;
  sex: 'male' | 'female';
  chf: boolean;
  hypertension: boolean;
  strokeTia: boolean;
  vascularDisease: boolean;
  diabetes: boolean;
}

const STROKE_RISK_TABLE: Record<number, string> = {
  0: '0.2%',
  1: '0.6%',
  2: '2.2%',
  3: '3.2%',
  4: '4.8%',
  5: '7.2%',
  6: '9.7%',
  7: '11.2%',
  8: '10.8%',
  9: '12.2%',
};

export function calculateCHA2DS2VASc(input: Cha2ds2VascInput): MedCalcResult {
  let score = 0;
  if (input.chf) score += 1;
  if (input.hypertension) score += 1;
  if (input.age >= 75) score += 2;
  else if (input.age >= 65) score += 1;
  if (input.diabetes) score += 1;
  if (input.strokeTia) score += 2;
  if (input.vascularDisease) score += 1;
  if (input.sex === 'female') score += 1;

  const nonSexScore = input.sex === 'female' ? score - 1 : score;
  let riskLevel: RiskLevel = 'low';
  let riskLabel = '低卒中风险';
  let recommendation = '通常无需长期口服抗凝治疗，建议定期随访评估新发危险因素。';

  if (nonSexScore >= 2) {
    riskLevel = 'high';
    riskLabel = '高卒中风险（强烈推荐抗凝）';
    recommendation = '符合 I 类口服抗凝指征；优先选择直接口服抗凝药 (DOAC)，并结合肾功能 (eGFR/CrCl) 与出血风险 (HAS-BLED) 确定给药剂量。';
  } else if (nonSexScore === 1) {
    riskLevel = 'moderate';
    riskLabel = '中度卒中风险（建议个体化评估）';
    recommendation = '可考虑启动口服抗凝治疗，需结合患者出血风险、合并症及个人意愿共同决策。';
  }

  const annualRisk = STROKE_RISK_TABLE[Math.min(score, 9)] ?? '12.2%';

  return {
    formulaId: 'cha2ds2_vasc',
    formulaName: 'CHA₂DS₂-VASc 房颤卒中风险评分',
    value: score,
    unit: '分 (0–9)',
    secondaryValue: `预估年缺血性卒中率约 ${annualRisk}`,
    riskLevel,
    riskLabel,
    stageOrCategory: nonSexScore >= 2 ? '高危 (需抗凝)' : nonSexScore === 1 ? '中危 (酌情抗凝)' : '低危',
    interpretation: `总分 ${score} 分（非性别因素 ${nonSexScore} 分），年缺血性卒中风险约 ${annualRisk}。`,
    recommendation,
    formulaSummary: 'CHF(+1) + HTN(+1) + Age≥75(+2) / 65-74(+1) + DM(+1) + Stroke/TIA(+2) + Vascular(+1) + Female(+1)',
    pythonCode: `def cha2ds2_vasc(age: int, sex: str, chf: bool, htn: bool, stroke_tia: bool, vascular: bool, dm: bool) -> int:
    score = int(chf) + int(htn) + int(dm) + int(vascular)
    score += 2 if age >= 75 else (1 if age >= 65 else 0)
    score += 2 if stroke_tia else 0
    score += 1 if sex == "female" else 0
    return score

# Executed parameters
score = cha2ds2_vasc(age=${input.age}, sex="${input.sex}", chf=${input.chf ? 'True' : 'False'}, htn=${input.hypertension ? 'True' : 'False'}, stroke_tia=${input.strokeTia ? 'True' : 'False'}, vascular=${input.vascularDisease ? 'True' : 'False'}, dm=${input.diabetes ? 'True' : 'False'})
# => ${score} points (Est. annual stroke risk: ${annualRisk})`,
  };
}

export interface Curb65Input {
  confusion: boolean;
  bunMmolL: number;
  respRate: number;
  sbp: number;
  dbp: number;
  age: number;
}

export function calculateCURB65(input: Curb65Input): MedCalcResult {
  let score = 0;
  if (input.confusion) score += 1;
  if (input.bunMmolL > 7) score += 1;
  if (input.respRate >= 30) score += 1;
  if (input.sbp < 90 || input.dbp <= 60) score += 1;
  if (input.age >= 65) score += 1;

  const mortalityMap: Record<number, string> = {
    0: '0.6%',
    1: '2.7%',
    2: '6.8%',
    3: '14.0%',
    4: '27.8%',
    5: '27.8%+',
  };

  let riskLevel: RiskLevel = 'low';
  let riskLabel = '低危';
  let stageOrCategory = '建议门诊治疗';
  let recommendation = '30天死亡风险低，可在门诊规范口服抗菌药物并嘱48–72小时复诊。';

  if (score >= 3) {
    riskLevel = 'high';
    riskLabel = '高危重症肺炎';
    stageOrCategory = '紧急住院 / 评估 ICU';
    recommendation = '立即收治住院并评估入住重症监护室 (ICU) 指征，尽早启动静脉经验性抗感染与呼吸支持监测。';
  } else if (score === 2) {
    riskLevel = 'moderate';
    riskLabel = '中危';
    stageOrCategory = '建议住院治疗';
    recommendation = '建议普通病房住院治疗或急诊留观密切随访，完善血气、血培养及影像学动态评估。';
  }

  return {
    formulaId: 'curb65',
    formulaName: 'CURB-65 社区获得性肺炎严重度评分',
    value: score,
    unit: '分 (0–5)',
    secondaryValue: `30天参考死亡率 ${mortalityMap[score]}`,
    riskLevel,
    riskLabel,
    stageOrCategory,
    interpretation: `CURB-65 总分 ${score} 分，30天死亡风险约 ${mortalityMap[score]}，分诊建议：${stageOrCategory}。`,
    recommendation,
    formulaSummary: 'Confusion(+1) + Urea >7 mmol/L(+1) + RR ≥30(+1) + SBP <90 或 DBP ≤60(+1) + Age ≥65(+1)',
    pythonCode: `def curb65_score(confusion: bool, bun_mmol: float, rr: int, sbp: int, dbp: int, age: int) -> int:
    return sum([
        int(confusion),
        int(bun_mmol > 7.0),
        int(rr >= 30),
        int(sbp < 90 or dbp <= 60),
        int(age >= 65),
    ])

# Executed parameters
score = curb65_score(confusion=${input.confusion ? 'True' : 'False'}, bun_mmol=${input.bunMmolL}, rr=${input.respRate}, sbp=${input.sbp}, dbp=${input.dbp}, age=${input.age})
# => ${score}/5 (${stageOrCategory})`,
  };
}

export interface WellsPeInput {
  dvtSigns: boolean;
  peMostLikely: boolean;
  heartRateOver100: boolean;
  immobilizationOrSurgery: boolean;
  priorDvtPe: boolean;
  hemoptysis: boolean;
  malignancy: boolean;
}

export function calculateWellsPE(input: WellsPeInput): MedCalcResult {
  let score = 0;
  if (input.dvtSigns) score += 3;
  if (input.peMostLikely) score += 3;
  if (input.heartRateOver100) score += 1.5;
  if (input.immobilizationOrSurgery) score += 1.5;
  if (input.priorDvtPe) score += 1.5;
  if (input.hemoptysis) score += 1;
  if (input.malignancy) score += 1;

  const peLikely = score > 4;
  let riskLevel: RiskLevel = 'low';
  let riskLabel = '低概率';
  let stageOrCategory = '两分类：PE 不太可能 (≤4)';
  let recommendation = '若 PERC 规则阴性可基本排除；否则先行高敏 D-二聚体检测，阴性可排除急性肺栓塞。';

  if (score > 6) {
    riskLevel = 'high';
    riskLabel = '高概率';
    stageOrCategory = '两分类：PE 很可能 (>4)';
    recommendation = '直接行肺动脉 CT 血管造影 (CTPA) 明确诊断，若无抗凝禁忌症可同步评估经验性抗凝治疗。';
  } else if (score >= 2) {
    riskLevel = 'moderate';
    riskLabel = '中概率';
    stageOrCategory = peLikely ? '两分类：PE 很可能 (>4)' : '两分类：PE 不太可能 (≤4)';
    recommendation = peLikely
      ? '评分 > 4 分提示 PE 很可能，建议直接行 CTPA 影像学确诊，而非单独依赖 D-二聚体排除。'
      : '建议先行年龄校正高敏 D-二聚体检测，阳性则行 CTPA 检查。';
  }

  return {
    formulaId: 'wells_pe',
    formulaName: 'Wells 急性肺栓塞 (PE) 临床可能性评分',
    value: score,
    unit: '分 (0–12.5)',
    secondaryValue: peLikely ? 'PE Likely (>4.0)' : 'PE Unlikely (≤4.0)',
    riskLevel,
    riskLabel,
    stageOrCategory,
    interpretation: `Wells PE 评分 ${score} 分，三分类为「${riskLabel}」，${stageOrCategory}。`,
    recommendation,
    formulaSummary: 'DVT体征(+3) + PE最可能(+3) + HR>100(+1.5) + 制动/手术(+1.5) + 既往VTE(+1.5) + 咯血(+1) + 恶性肿瘤(+1)',
    pythonCode: `def wells_pe(dvt: bool, pe_likely: bool, hr100: bool, immob: bool, prior_vte: bool, hemoptysis: bool, cancer: bool) -> float:
    return (3.0*dvt + 3.0*pe_likely + 1.5*hr100 + 1.5*immob + 1.5*prior_vte + 1.0*hemoptysis + 1.0*cancer)

# Executed parameters
score = wells_pe(${input.dvtSigns ? 'True' : 'False'}, ${input.peMostLikely ? 'True' : 'False'}, ${input.heartRateOver100 ? 'True' : 'False'}, ${input.immobilizationOrSurgery ? 'True' : 'False'}, ${input.priorDvtPe ? 'True' : 'False'}, ${input.hemoptysis ? 'True' : 'False'}, ${input.malignancy ? 'True' : 'False'})
# => ${score} (${peLikely ? 'PE Likely' : 'PE Unlikely'})`,
  };
}

export interface AnionGapInput {
  sodium: number;
  chloride: number;
  bicarbonate: number;
  albuminGdL: number;
}

export function calculateAnionGap(input: AnionGapInput): MedCalcResult {
  const { sodium, chloride, bicarbonate, albuminGdL } = input;
  if (sodium <= 0 || chloride <= 0 || bicarbonate <= 0 || albuminGdL <= 0) {
    throw new Error('电解质与白蛋白参数必须为正数');
  }

  const uncorrected = Math.round((sodium - (chloride + bicarbonate)) * 10) / 10;
  const corrected = Math.round((uncorrected + 2.5 * (4.0 - albuminGdL)) * 10) / 10;

  let riskLevel: RiskLevel = 'low';
  let riskLabel = '正常阴离子间隙';
  let stageOrCategory = '参考范围 (8–12 mEq/L)';
  let recommendation = '校正后阴离子间隙位于正常参考区间；如伴代谢性酸中毒需评估高氯性（非 AG）病因。';

  if (corrected > 16) {
    riskLevel = 'high';
    riskLabel = '显著升高（高 AG 代谢性酸中毒）';
    stageOrCategory = '高危 (>16 mEq/L)';
    recommendation = '立即排查乳酸酸中毒、糖尿病酮症酸中毒 (DKA)、尿毒症或毒物摄入（GOLDMARK 鉴别），完善动脉血气与血乳酸。';
  } else if (corrected > 12) {
    riskLevel = 'moderate';
    riskLabel = '轻度升高';
    stageOrCategory = '临界升高 (12–16 mEq/L)';
    recommendation = '结合动脉血气 pH、乳酸、酮体及肾功能复查，评估是否存在隐匿性高 AG 酸中毒或合并低白蛋白影响。';
  }

  return {
    formulaId: 'anion_gap',
    formulaName: '白蛋白校正阴离子间隙 (Corrected Anion Gap)',
    value: corrected,
    unit: 'mEq/L',
    secondaryValue: `未校正 AG ${uncorrected.toFixed(1)} mEq/L`,
    riskLevel,
    riskLabel,
    stageOrCategory,
    interpretation: `未校正阴离子间隙为 ${uncorrected.toFixed(1)} mEq/L，经血清白蛋白 (${albuminGdL.toFixed(1)} g/dL) 校正后为 ${corrected.toFixed(1)} mEq/L。`,
    recommendation,
    formulaSummary: 'AG = Na - (Cl + HCO3); Corrected AG = AG + 2.5 × (4.0 - Albumin g/dL)',
    pythonCode: `def corrected_anion_gap(na: float, cl: float, hco3: float, albumin_g_dl: float) -> tuple[float, float]:
    ag = na - (cl + hco3)
    corrected = ag + 2.5 * (4.0 - albumin_g_dl)
    return round(ag, 1), round(corrected, 1)

# Executed parameters
ag, c_ag = corrected_anion_gap(na=${sodium}, cl=${chloride}, hco3=${bicarbonate}, albumin_g_dl=${albuminGdL})
# => uncorrected=${uncorrected.toFixed(1)}, corrected=${corrected.toFixed(1)} mEq/L`,
  };
}

export interface DeploymentScenario {
  hardware: 'cloud_cluster' | 'local_workstation' | 'edge_device';
  privacyMode: 'hospital_intranet' | 'strict_offline' | 'hybrid_cloud';
  workload: 'ehr_agent_multimodal' | 'quick_triage_dictation' | 'batch_radiology';
}

export interface DeploymentRecommendation {
  recommendedVariant: 'MedGemma 2 26B MoE' | 'MedGemma 2 4B (E4B)';
  activeParams: string;
  contextWindow: string;
  runtimeStack: string;
  vramRequirement: string;
  rationale: string;
}

export function recommendMedGemmaDeployment(scenario: DeploymentScenario): DeploymentRecommendation {
  const mustBeEdge = scenario.hardware === 'edge_device' || scenario.privacyMode === 'strict_offline';
  const lightweightTask = scenario.workload === 'quick_triage_dictation' && scenario.hardware !== 'cloud_cluster';

  if (mustBeEdge || lightweightTask) {
    return {
      recommendedVariant: 'MedGemma 2 4B (E4B)',
      activeParams: '4B 有效参数（端侧优化）',
      contextWindow: '128K tokens',
      runtimeStack: scenario.hardware === 'edge_device' ? 'LiteRT-LM / MLC LLM (移动端 NPU/GPU)' : 'Ollama / llama.cpp (本地 CPU/单卡)',
      vramRequirement: '4–8 GB 显存或统一内存 (INT4/BF16)',
      rationale: '满足严格离线与低显存端侧约束，原生支持临床语音听写、急诊初筛及 2D 医学影像快速问答，无需依赖云端回传患者数据。',
    };
  }

  return {
    recommendedVariant: 'MedGemma 2 26B MoE',
    activeParams: '26B 总参数 / 约 4B 每 Token 激活',
    contextWindow: '256K tokens',
    runtimeStack: scenario.hardware === 'cloud_cluster' ? 'vLLM / Vertex AI 私有化集群 (A100/H100 80GB)' : 'vLLM / Ollama 单卡高显存工作站 (RTX 80GB+ / 统一内存)',
    vramRequirement: '约 20–56 GB 显存（视 FP8/BF16 量化而定）',
    rationale: 'MoE 稀疏激活架构兼顾高吞吐与深层临床推理，适合 256K 跨年度纵览 EHR 检索、多轮 FHIR 工具调用、复杂影像鉴别诊断与批量报告辅助。',
  };
}
