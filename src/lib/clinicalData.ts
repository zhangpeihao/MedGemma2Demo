export interface ImagingCase {
  id: string;
  title: string;
  modality: string;
  department: string;
  imageUrl: string;
  serverAssetName: string;
  patientSummary: string;
  clinicalHistory: string;
  defaultQuestion: string;
  roiHint: {
    label: string;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
  };
  keyVisualMarkers: string[];
}

export interface FhirObservation {
  id: string;
  code: string;
  display: string;
  category: 'laboratory' | 'vital-signs';
  value: number;
  unit: string;
  referenceRange: string;
  flag: 'normal' | 'high' | 'low' | 'critical';
  effectiveDate: string;
  trend?: number[];
}

export interface FhirMedication {
  id: string;
  name: string;
  genericKey: string;
  dosage: string;
  route: string;
  status: 'active' | 'on-hold';
  indication: string;
}

export interface EhrPatient {
  id: string;
  name: string;
  sex: 'male' | 'female';
  age: number;
  mrn: string;
  shortTag: string;
  chiefComplaint: string;
  admissionSummary: string;
  conditions: Array<{
    code: string;
    display: string;
    clinicalStatus: string;
    onsetYear: string;
  }>;
  observations: FhirObservation[];
  medications: FhirMedication[];
  presetQuestions: Array<{
    id: string;
    label: string;
    prompt: string;
  }>;
}

export interface ClinicalGuideline {
  id: string;
  citationNumber: number;
  title: string;
  organization: string;
  year: number;
  keywords: string[];
  excerpt: string;
}

export const IMAGING_CASES: ImagingCase[] = [
  {
    id: 'cxr-cap-01',
    title: '胸部后前位 X 光片 (PA Chest X-Ray)',
    modality: '放射科 · DR',
    department: '呼吸内科',
    imageUrl: '/src/assets/images/case_chest_xray_1796447912743.jpg',
    serverAssetName: 'case_chest_xray_1796447912743.jpg',
    patientSummary: '男 · 68岁 · 发热伴黄脓痰 5 天',
    clinicalHistory: '患者 68 岁男性，既往高血压病史，5 天前受凉后出现寒战、高热（最高 38.9℃）、咳嗽及右侧胸痛。实验室检查：WBC 14.8 × 10⁹/L，中性粒细胞 84%，CRP 92 mg/L。',
    defaultQuestion: '请对该胸片进行系统影像学读片，重点评估右下肺野实变范围、心影及纵隔形态，并给出鉴别诊断与后续检查建议。',
    roiHint: {
      label: '右下肺野斑片状渗出/实变关注区',
      xPct: 16,
      yPct: 54,
      wPct: 26,
      hPct: 24,
    },
    keyVisualMarkers: ['右下肺野斑片状模糊实变影', '右侧肋膈角基本清晰/轻度变钝', '心胸比大致正常，纵隔无明显移位'],
  },
  {
    id: 'derm-mel-02',
    title: '皮肤镜色素性皮损影像 (Dermoscopy)',
    modality: '皮肤科 · 偏振皮肤镜',
    department: '皮肤肿瘤门诊',
    imageUrl: '/src/assets/images/case_dermoscopy_lesion_1796447913462.jpg',
    serverAssetName: 'case_dermoscopy_lesion_1796447913462.jpg',
    patientSummary: '女 · 54岁 · 左前臂色素斑渐进增大 8 个月',
    clinicalHistory: '54 岁女性，自述左前臂伸侧深褐色色素斑近 8 个月逐渐扩大，直径约 9 mm，偶有轻度瘙痒，无破溃出血。有户外日晒史。',
    defaultQuestion: '请按皮肤镜 ABCDE 与色素网结构特征分析该皮损，评估不典型色素网及颜色不均表现，并给出皮肤镜分诊与活检建议。',
    roiHint: {
      label: '皮损主体不对称色素网与不规则边缘区',
      xPct: 24,
      yPct: 22,
      wPct: 52,
      hPct: 56,
    },
    keyVisualMarkers: ['不对称色素分布与局部增宽色素网', '多色调棕褐色与局部蓝灰色区域', '外周边缘呈不规则分支/伪足样延伸'],
  },
  {
    id: 'oph-dr-03',
    title: '眼底彩色照相 (Retinal Fundus)',
    modality: '眼科 · 免散瞳眼底照相',
    department: '内分泌与眼底病科',
    imageUrl: '/src/assets/images/case_fundus_retina_1796447914284.jpg',
    serverAssetName: 'case_fundus_retina_1796447914284.jpg',
    patientSummary: '男 · 61岁 · 2型糖尿病 12 年，近期视物轻度模糊',
    clinicalHistory: '61 岁男性，2 型糖尿病病史 12 年，近期糖化血红蛋白 HbA1c 8.7%，合并高血压 6 年，年度糖尿病微血管并发症筛查。',
    defaultQuestion: '请评估视盘、黄斑中心凹及视网膜血管走行，识别散在微动脉瘤、点片状出血与硬性渗出，并参考国际分级评估糖尿病视网膜病变程度。',
    roiHint: {
      label: '颞侧及后极部散在硬性渗出与点状出血区',
      xPct: 54,
      yPct: 26,
      wPct: 30,
      hPct: 48,
    },
    keyVisualMarkers: ['视盘边界尚清，色泽正常', '多象限散在点状视网膜出血/微动脉瘤', '颞侧血管弓附近见黄白色硬性渗出灶'],
  },
  {
    id: 'path-br-04',
    title: '组织病理 H&E 染色切片 (Histopathology)',
    modality: '病理科 · H&E 高倍镜',
    department: '临床病理诊断中心',
    imageUrl: '/src/assets/images/case_histopathology_he_1796447914011.jpg',
    serverAssetName: 'case_histopathology_he_1796447914011.jpg',
    patientSummary: '女 · 59岁 · 乳腺超声 BI-RADS 4B 穿刺活检',
    clinicalHistory: '59 岁女性，体检发现右侧乳腺外上象限 1.4 cm 低回声结节，边界欠清，行空芯针穿刺活检（CNB），常规苏木精-伊红 (H&E) 染色。',
    defaultQuestion: '请从腺体排列结构、细胞核异型性、核浆比及间质纤维反应等形态学维度描述该 H&E 切片特征，并建议需补充的免疫组化 (IHC) 标志物组合。',
    roiHint: {
      label: '腺管上皮密集增生与核异型聚集灶',
      xPct: 20,
      yPct: 12,
      wPct: 60,
      hPct: 76,
    },
    keyVisualMarkers: ['腺管结构不规则拥挤并见筛状/实性增生趋势', '细胞核增大、深染、大小不等且核仁明显', '周围可见粉染促纤维结缔组织间质'],
  },
];

export const EHR_PATIENTS: EhrPatient[] = [
  {
    id: 'pt-ckd-af-01',
    name: '张明远',
    sex: 'male',
    age: 72,
    mrn: 'FHIR-2026-08419',
    shortTag: 'CKD 3b / 房颤 / 肺炎',
    chiefComplaint: '咳嗽、发热 4 天，伴轻度气促与下肢水肿加重',
    admissionSummary: '72 岁男性，慢性肾脏病 3b 期、持续性心房颤动及高血压病史。近 4 天发热（38.5℃）、咳黄痰，门诊自服布洛芬退热后感尿量略减少。现急诊评估肺炎严重度、肾功能恶化风险及抗凝用药安全性。',
    conditions: [
      { code: 'N18.32', display: '慢性肾脏病 3b 期 (CKD Stage 3b)', clinicalStatus: 'active', onsetYear: '2022' },
      { code: 'I48.19', display: '持续性心房颤动 (Atrial Fibrillation)', clinicalStatus: 'active', onsetYear: '2021' },
      { code: 'I10', display: '原发性高血压', clinicalStatus: 'active', onsetYear: '2016' },
      { code: 'J18.9', display: '社区获得性肺炎（待分级）', clinicalStatus: 'active', onsetYear: '2026' },
    ],
    observations: [
      {
        id: 'obs-scr',
        code: '2160-0',
        display: '血清肌酐 (Scr)',
        category: 'laboratory',
        value: 1.92,
        unit: 'mg/dL',
        referenceRange: '0.70–1.30',
        flag: 'high',
        effectiveDate: '2026-12-04',
        trend: [1.48, 1.54, 1.62, 1.71, 1.92],
      },
      {
        id: 'obs-bun',
        code: '3094-0',
        display: '血尿素氮 (BUN)',
        category: 'laboratory',
        value: 9.8,
        unit: 'mmol/L',
        referenceRange: '2.9–7.1',
        flag: 'high',
        effectiveDate: '2026-12-04',
        trend: [6.4, 6.8, 7.2, 7.9, 9.8],
      },
      {
        id: 'obs-k',
        code: '2823-3',
        display: '血清钾 (K⁺)',
        category: 'laboratory',
        value: 5.4,
        unit: 'mmol/L',
        referenceRange: '3.5–5.1',
        flag: 'high',
        effectiveDate: '2026-12-04',
        trend: [4.5, 4.6, 4.8, 5.0, 5.4],
      },
      {
        id: 'obs-crp',
        code: '1988-5',
        display: 'C反应蛋白 (CRP)',
        category: 'laboratory',
        value: 86.5,
        unit: 'mg/L',
        referenceRange: '0–8.0',
        flag: 'critical',
        effectiveDate: '2026-12-04',
        trend: [3.2, 4.1, 3.8, 12.0, 86.5],
      },
      {
        id: 'obs-bp',
        code: '85354-9',
        display: '收缩压 / 舒张压',
        category: 'vital-signs',
        value: 118,
        unit: 'mmHg (舒张压 68)',
        referenceRange: '90–139 / 60–89',
        flag: 'normal',
        effectiveDate: '2026-12-04',
      },
      {
        id: 'obs-rr',
        code: '9279-1',
        display: '呼吸频率 (RR)',
        category: 'vital-signs',
        value: 26,
        unit: '次/分',
        referenceRange: '12–20',
        flag: 'high',
        effectiveDate: '2026-12-04',
      },
    ],
    medications: [
      {
        id: 'med-1',
        name: '利伐沙班片 (Rivaroxaban)',
        genericKey: 'rivaroxaban',
        dosage: '20 mg 口服 每日一次',
        route: '口服',
        status: 'active',
        indication: '房颤卒中预防',
      },
      {
        id: 'med-2',
        name: '缬沙坦胶囊 (Valsartan)',
        genericKey: 'valsartan',
        dosage: '80 mg 口服 每日一次',
        route: '口服',
        status: 'active',
        indication: '高血压与肾脏保护',
      },
      {
        id: 'med-3',
        name: '布洛芬缓释胶囊 (Ibuprofen)',
        genericKey: 'ibuprofen',
        dosage: '300 mg 发热时口服（近3日自服）',
        route: '口服',
        status: 'active',
        indication: '患者自行退热止痛',
      },
      {
        id: 'med-4',
        name: '螺内酯片 (Spironolactone)',
        genericKey: 'spironolactone',
        dosage: '20 mg 口服 每日一次',
        route: '口服',
        status: 'active',
        indication: '利尿消肿',
      },
    ],
    presetQuestions: [
      {
        id: 'q-renal-anticoag',
        label: '评估肾功能、高钾与抗凝/药物相互作用风险',
        prompt: '请先调取患者 FHIR 检验数据，计算最新 CKD-EPI eGFR 与 CHA2DS2-VASc 评分，并全面核查当前在用药物（利伐沙班、缬沙坦、螺内酯、布洛芬）的相互作用及肾功能剂量调整建议，给出带指南引用的临床处置方案。',
      },
      {
        id: 'q-cap-triage',
        label: '计算肺炎 CURB-65 分级并制定住院分诊方案',
        prompt: '请检索患者的生命体征与血尿素氮指标，调用 Med-Calc 计算 CURB-65 评分，结合患者慢性肾脏病基础评估是否需要住院及抗菌药物选药注意事项，并附循证指南引用。',
      },
    ],
  },
  {
    id: 'pt-dm-acs-02',
    name: '林慧芳',
    sex: 'female',
    age: 58,
    mrn: 'FHIR-2026-09104',
    shortTag: '2型糖尿病 / 疑似 PE',
    chiefComplaint: '长途乘机后突发活动后气促、右侧胸闷 6 小时',
    admissionSummary: '58 岁女性，2 型糖尿病 9 年，3 周前因右膝关节镜手术制动休养，昨日长途飞行 7 小时后出现活动后气促、心悸及右小腿轻度酸胀，血氧饱和度 93%。需评估急性肺栓塞 (PE) 风险与代谢指标。',
    conditions: [
      { code: 'E11.9', display: '2 型糖尿病', clinicalStatus: 'active', onsetYear: '2017' },
      { code: 'Z98.89', display: '右膝关节镜术后 3 周', clinicalStatus: 'active', onsetYear: '2026' },
      { code: 'R06.02', display: '急性呼吸困难待查（警惕 PE）', clinicalStatus: 'active', onsetYear: '2026' },
    ],
    observations: [
      {
        id: 'obs-hr',
        code: '8867-4',
        display: '心率 (HR)',
        category: 'vital-signs',
        value: 112,
        unit: '次/分',
        referenceRange: '60–100',
        flag: 'high',
        effectiveDate: '2026-12-04',
      },
      {
        id: 'obs-spo2',
        code: '59408-5',
        display: '指脉血氧饱和度 (SpO₂)',
        category: 'vital-signs',
        value: 93,
        unit: '%',
        referenceRange: '95–100',
        flag: 'low',
        effectiveDate: '2026-12-04',
      },
      {
        id: 'obs-ddimer',
        code: '48065-7',
        display: 'D-二聚体 (FEU)',
        category: 'laboratory',
        value: 1.85,
        unit: 'mg/L',
        referenceRange: '<0.50',
        flag: 'critical',
        effectiveDate: '2026-12-04',
        trend: [0.28, 0.31, 0.35, 0.42, 1.85],
      },
      {
        id: 'obs-scr-2',
        code: '2160-0',
        display: '血清肌酐 (Scr)',
        category: 'laboratory',
        value: 0.95,
        unit: 'mg/dL',
        referenceRange: '0.50–1.10',
        flag: 'normal',
        effectiveDate: '2026-12-04',
        trend: [0.88, 0.90, 0.91, 0.93, 0.95],
      },
      {
        id: 'obs-hba1c',
        code: '4548-4',
        display: '糖化血红蛋白 (HbA1c)',
        category: 'laboratory',
        value: 8.2,
        unit: '%',
        referenceRange: '4.0–6.0',
        flag: 'high',
        effectiveDate: '2026-11-20',
        trend: [7.4, 7.6, 7.9, 8.0, 8.2],
      },
    ],
    medications: [
      {
        id: 'med-2-1',
        name: '二甲双胍缓释片 (Metformin)',
        genericKey: 'metformin',
        dosage: '1000 mg 口服 每日两次',
        route: '口服',
        status: 'active',
        indication: '2 型糖尿病基础降糖',
      },
      {
        id: 'med-2-2',
        name: '恩格列净片 (Empagliflozin)',
        genericKey: 'empagliflozin',
        dosage: '10 mg 口服 每日一次',
        route: '口服',
        status: 'active',
        indication: '降糖及心血管保护',
      },
    ],
    presetQuestions: [
      {
        id: 'q-wells-pe',
        label: '计算 Wells PE 评分并评估造影剂与二甲双胍安全',
        prompt: '请调取患者 FHIR 体征与检验指标，计算 Wells 肺栓塞评分和当前 eGFR；若拟急诊行肺动脉 CT 血管造影 (CTPA)，请核查二甲双胍与碘对比剂的临床管理要求，给出分步急诊路径并标注指南引用。',
      },
      {
        id: 'q-dm-plan',
        label: '评估围急诊期血糖控制与 SGLT2 抑制剂风险',
        prompt: '请检索患者 HbA1c 与当前用药，评估急性应激或拟住院状态下继续使用二甲双胍和恩格列净（SGLT2i）的酮症酸中毒与乳酸酸中毒风险，给出调整建议与指南依据。',
      },
    ],
  },
];

export const CLINICAL_GUIDELINES: ClinicalGuideline[] = [
  {
    id: 'kdigo-2024-ckd',
    citationNumber: 1,
    title: 'KDIGO 2024 慢性肾脏病评估与管理临床实践指南',
    organization: 'Kidney Disease: Improving Global Outcomes (KDIGO)',
    year: 2024,
    keywords: ['ckd', 'egfr', '肾功能', '肌酐', 'nsaid', '布洛芬', '高钾', '血钾', '对比剂', '二甲双胍', '造影'],
    excerpt: 'KDIGO 2024 推荐采用 2021 无种族因子 CKD-EPI 方程计算 eGFR。对于 CKD G3–G5 期患者（eGFR <60 mL/min/1.73m²），应严格避免使用非甾体抗炎药 (NSAIDs)，并警惕 RAS 阻滞剂（ARB/ACEi）联用盐皮质激素受体拮抗剂（如螺内酯）叠加 NSAIDs 引发的急性肾损伤 (AKI) 与高钾血症（“三重打击”效应）。',
  },
  {
    id: 'esc-2024-af',
    citationNumber: 2,
    title: 'ESC 2024 心房颤动管理指南：肾功能不全患者抗凝剂量',
    organization: 'European Society of Cardiology (ESC)',
    year: 2024,
    keywords: ['房颤', '抗凝', '利伐沙班', 'rivaroxaban', 'cha2ds2', 'doac', '卒中', '出血'],
    excerpt: '非瓣膜性房颤患者若 CHA₂DS₂-VASc 评分男性 ≥2 分或女性 ≥3 分，强烈推荐长期口服抗凝治疗。利伐沙班在 CrCl/eGFR 15–49 mL/min 区间需由 20 mg QD 减量至 15 mg QD（与餐同服）；若并发 NSAIDs 用药将显著增加胃肠道及系统性大出血风险，应立即停用非必要 NSAIDs。',
  },
  {
    id: 'cap-curb65-guideline',
    citationNumber: 3,
    title: '中国成人社区获得性肺炎诊断和治疗指南 (CURB-65 分层)',
    organization: '中华医学会呼吸病学分会',
    year: 2023,
    keywords: ['肺炎', 'curb', 'curb-65', '尿素氮', '住院', '分诊', '呼吸', '抗菌'],
    excerpt: 'CURB-65 评分 0–1 分通常建议门诊治疗；2 分建议住院或在严格随访下院外治疗；≥3 分应紧急住院并评估 ICU 监护指征。合并 CKD 的高龄肺炎患者选择 β-内酰胺类或氟喹诺酮类抗菌药物时，必须按实时 eGFR 调整给药间隔或剂量。',
  },
  {
    id: 'esc-pe-wells-guideline',
    citationNumber: 4,
    title: 'ESC/ERS 急性肺栓塞诊断与管理指南 (Wells 与 CTPA 路径)',
    organization: 'European Society of Cardiology / ERS',
    year: 2024,
    keywords: ['肺栓塞', 'pe', 'wells', 'ctpa', 'd-二聚体', '血栓', '制动', '胸闷', '气促'],
    excerpt: '对于临床可能性高或 Wells 两分类 >4 分（PE 很可能）的疑似患者，建议直接行肺动脉 CT 血管造影 (CTPA) 确诊，避免因等待 D-二聚体延误诊治；若临床评估极高度怀疑且无明显出血禁忌，可在影像检查前评估启动胃肠外抗凝。',
  },
  {
    id: 'ada-2025-dm-acute',
    citationNumber: 5,
    title: 'ADA 2025 糖尿病诊疗标准：急性病与造影剂期降糖药管理',
    organization: 'American Diabetes Association (ADA)',
    year: 2025,
    keywords: ['糖尿病', '二甲双胍', 'metformin', '恩格列净', 'sglt2', '造影剂', 'ctpa', '酮症', 'hba1c'],
    excerpt: '急性住院、缺氧、血流动力学不稳定或拟接受碘对比剂检查（尤其 eGFR <60 或合并急性肾损风险）时，应暂停二甲双胍并于造影后 48 小时复查肾功能稳定再恢复；同时在急性应激、手术或禁食状态下应暂停 SGLT2 抑制剂（如恩格列净）以防正常血糖性酮症酸中毒 (euDKA)。',
  },
];
