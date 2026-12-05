import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Code2, Copy, Loader2 } from 'lucide-react';
import {
  calculateAnionGap,
  calculateCHA2DS2VASc,
  calculateCURB65,
  calculateEGFR,
  calculateWellsPE,
  type MedCalcResult,
} from '../lib/medCalc';
import type { ModelVariant } from './ImagingWorkbench';
import {
  runLlamaCalcInterpretation,
  type InferenceEngine,
  type LlamaCppConfig,
} from '../lib/llamaCpp';

type FormulaKey = 'egfr' | 'cha2ds2' | 'curb65' | 'wells' | 'anion_gap';

interface MedCalcWorkbenchProps {
  modelVariant: ModelVariant;
  inferenceEngine: InferenceEngine;
  llamaConfig: LlamaCppConfig;
  onOpenEngineSettings: () => void;
  onResultChange: (result: MedCalcResult) => void;
}

const FORMULAS: Array<{ id: FormulaKey; label: string; subtitle: string }> = [
  { id: 'egfr', label: 'CKD-EPI 2021 eGFR', subtitle: '肾小球滤过率与 CKD 分期' },
  { id: 'cha2ds2', label: 'CHA₂DS₂-VASc', subtitle: '房颤卒中风险与抗凝指征' },
  { id: 'curb65', label: 'CURB-65', subtitle: '社区获得性肺炎住院分诊' },
  { id: 'wells', label: 'Wells PE 评分', subtitle: '急性肺栓塞临床可能性' },
  { id: 'anion_gap', label: '校正阴离子间隙', subtitle: '白蛋白校正代谢性酸中毒评估' },
];

export function MedCalcWorkbench({
  modelVariant,
  inferenceEngine,
  llamaConfig,
  onOpenEngineSettings,
  onResultChange,
}: MedCalcWorkbenchProps) {
  const [activeFormula, setActiveFormula] = useState<FormulaKey>('egfr');

  // eGFR inputs
  const [egfrScr, setEgfrScr] = useState(1.92);
  const [egfrAge, setEgfrAge] = useState(72);
  const [egfrSex, setEgfrSex] = useState<'male' | 'female'>('male');

  // CHA2DS2-VASc inputs
  const [afAge, setAfAge] = useState(72);
  const [afSex, setAfSex] = useState<'male' | 'female'>('male');
  const [afChf, setAfChf] = useState(false);
  const [afHtn, setAfHtn] = useState(true);
  const [afStroke, setAfStroke] = useState(false);
  const [afVascular, setAfVascular] = useState(false);
  const [afDm, setAfDm] = useState(false);

  // CURB-65 inputs
  const [curbConfusion, setCurbConfusion] = useState(false);
  const [curbBun, setCurbBun] = useState(9.8);
  const [curbRr, setCurbRr] = useState(26);
  const [curbSbp, setCurbSbp] = useState(118);
  const [curbDbp, setCurbDbp] = useState(68);
  const [curbAge, setCurbAge] = useState(72);

  // Wells PE inputs
  const [wellsDvt, setWellsDvt] = useState(true);
  const [wellsPeLikely, setWellsPeLikely] = useState(true);
  const [wellsHr100, setWellsHr100] = useState(true);
  const [wellsImmob, setWellsImmob] = useState(true);
  const [wellsPrior, setWellsPrior] = useState(false);
  const [wellsHemo, setWellsHemo] = useState(false);
  const [wellsCancer, setWellsCancer] = useState(false);

  // Anion Gap inputs
  const [agNa, setAgNa] = useState(139);
  const [agCl, setAgCl] = useState(101);
  const [agHco3, setAgHco3] = useState(19);
  const [agAlb, setAgAlb] = useState(2.8);

  const [copiedCode, setCopiedCode] = useState(false);
  const [clinicalContext, setClinicalContext] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiText, setAiText] = useState<string | null>(null);

  const { result, validationError } = useMemo(() => {
    try {
      let calc: MedCalcResult;
      if (activeFormula === 'egfr') {
        calc = calculateEGFR({ creatinineMgDl: egfrScr, age: egfrAge, sex: egfrSex });
      } else if (activeFormula === 'cha2ds2') {
        calc = calculateCHA2DS2VASc({
          age: afAge,
          sex: afSex,
          chf: afChf,
          hypertension: afHtn,
          strokeTia: afStroke,
          vascularDisease: afVascular,
          diabetes: afDm,
        });
      } else if (activeFormula === 'curb65') {
        calc = calculateCURB65({
          confusion: curbConfusion,
          bunMmolL: curbBun,
          respRate: curbRr,
          sbp: curbSbp,
          dbp: curbDbp,
          age: curbAge,
        });
      } else if (activeFormula === 'wells') {
        calc = calculateWellsPE({
          dvtSigns: wellsDvt,
          peMostLikely: wellsPeLikely,
          heartRateOver100: wellsHr100,
          immobilizationOrSurgery: wellsImmob,
          priorDvtPe: wellsPrior,
          hemoptysis: wellsHemo,
          malignancy: wellsCancer,
        });
      } else {
        calc = calculateAnionGap({
          sodium: agNa,
          chloride: agCl,
          bicarbonate: agHco3,
          albuminGdL: agAlb,
        });
      }
      return { result: calc, validationError: null };
    } catch (err) {
      return {
        result: null,
        validationError: err instanceof Error ? err.message : '输入参数无效',
      };
    }
  }, [
    activeFormula,
    egfrScr,
    egfrAge,
    egfrSex,
    afAge,
    afSex,
    afChf,
    afHtn,
    afStroke,
    afVascular,
    afDm,
    curbConfusion,
    curbBun,
    curbRr,
    curbSbp,
    curbDbp,
    curbAge,
    wellsDvt,
    wellsPeLikely,
    wellsHr100,
    wellsImmob,
    wellsPrior,
    wellsHemo,
    wellsCancer,
    agNa,
    agCl,
    agHco3,
    agAlb,
  ]);

  useEffect(() => {
    if (result) {
      onResultChange(result);
    }
  }, [result, onResultChange]);

  const handleCopyPython = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.pythonCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  const handleAiInterpret = async () => {
    if (!result) return;
    setAiLoading(true);
    setAiError(null);
    try {
      if (inferenceEngine === 'llama-browser') {
        const llamaRes = await runLlamaCalcInterpretation({
          baseUrl: llamaConfig.baseUrl,
          modelName: llamaConfig.modelName,
          calcResult: result,
          clinicalContext,
        });
        setAiText(llamaRes.interpretation);
      } else {
        const res = await fetch('/api/medgemma/interpret-calc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            calcResult: result,
            clinicalContext,
            modelVariant,
            inferenceEngine,
            llamaModelName: llamaConfig.modelName,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '临床解读生成失败');
        setAiText(data.interpretation);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '请求失败，请重试');
    } finally {
      setAiLoading(false);
    }
  };

  const riskTone = (level: 'low' | 'moderate' | 'high') => {
    if (level === 'high') return 'text-red-700 bg-red-50 border-red-200';
    if (level === 'moderate') return 'text-amber-800 bg-amber-50 border-amber-200';
    return 'text-emerald-800 bg-emerald-50 border-emerald-200';
  };

  return (
    <section aria-label="Med-Calc 临床公式与代码沙箱" className="space-y-6">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Med-Calc 临床公式与确定性代码沙箱
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
          对应 MedGemma 2 原生临床代码计算能力：所有医学公式由确定性引擎实时演算并同步生成可审计 Python 校验代码，避免大模型数值幻觉。
        </p>
      </div>

      {/* Formula Selector */}
      <div role="tablist" aria-label="选择临床公式" className="flex flex-wrap gap-2">
        {FORMULAS.map((f) => {
          const active = activeFormula === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveFormula(f.id);
                setAiText(null);
                setAiError(null);
              }}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 5 Cols: Parameter Inputs */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {FORMULAS.find((f) => f.id === activeFormula)?.label}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {FORMULAS.find((f) => f.id === activeFormula)?.subtitle}
            </p>
          </div>

          {activeFormula === 'egfr' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="egfr-scr" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  血清肌酐 Scr (mg/dL)
                </label>
                <input
                  id="egfr-scr"
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="20"
                  value={egfrScr}
                  onChange={(e) => setEgfrScr(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                />
                <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  约合 {Number.isFinite(egfrScr) ? Math.round(egfrScr * 88.4) : 0} µmol/L
                </p>
              </div>

              <div>
                <label htmlFor="egfr-age" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  患者年龄（岁）
                </label>
                <input
                  id="egfr-age"
                  type="number"
                  min="18"
                  max="110"
                  value={egfrAge}
                  onChange={(e) => setEgfrAge(Number(e.target.value))}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">生理性别</span>
                <div className="grid grid-cols-2 gap-2">
                  {(['male', 'female'] as const).map((sex) => (
                    <button
                      key={sex}
                      type="button"
                      onClick={() => setEgfrSex(sex)}
                      className={`py-2 text-sm font-medium rounded-lg border transition-colors ${
                        egfrSex === sex
                          ? 'bg-teal-50 text-teal-900 border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {sex === 'male' ? '男性' : '女性'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeFormula === 'cha2ds2' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="af-age" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    年龄（岁）
                  </label>
                  <input
                    id="af-age"
                    type="number"
                    min="18"
                    max="110"
                    value={afAge}
                    onChange={(e) => setAfAge(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="af-sex" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    性别
                  </label>
                  <select
                    id="af-sex"
                    value={afSex}
                    onChange={(e) => setAfSex(e.target.value as 'male' | 'female')}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="male">男性 (0分)</option>
                    <option value="female">女性 (+1分)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                {[
                  { id: 'af-chf', label: '充血性心力衰竭 / 左室功能不全 (+1)', checked: afChf, set: setAfChf },
                  { id: 'af-htn', label: '高血压病史 (+1)', checked: afHtn, set: setAfHtn },
                  { id: 'af-dm', label: '糖尿病 (+1)', checked: afDm, set: setAfDm },
                  { id: 'af-stroke', label: '既往卒中 / TIA / 血栓栓塞史 (+2)', checked: afStroke, set: setAfStroke },
                  { id: 'af-vasc', label: '血管疾病（心梗 / 外周动脉 / 主动脉斑块）(+1)', checked: afVascular, set: setAfVascular },
                ].map((item) => (
                  <label key={item.id} className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                    <input
                      id={item.id}
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.set(e.target.checked)}
                      className="w-4 h-4 accent-teal-700 rounded"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {activeFormula === 'curb65' && (
            <div className="space-y-4">
              <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={curbConfusion}
                  onChange={(e) => setCurbConfusion(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>新发意识障碍 / 定向力下降 (Confusion, +1)</span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="curb-bun" className="block text-xs font-semibold text-slate-700 mb-1">
                    血尿素氮 BUN (mmol/L)
                  </label>
                  <input
                    id="curb-bun"
                    type="number"
                    step="0.1"
                    value={curbBun}
                    onChange={(e) => setCurbBun(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="curb-rr" className="block text-xs font-semibold text-slate-700 mb-1">
                    呼吸频率 (次/分)
                  </label>
                  <input
                    id="curb-rr"
                    type="number"
                    value={curbRr}
                    onChange={(e) => setCurbRr(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="curb-sbp" className="block text-xs font-semibold text-slate-700 mb-1">
                    收缩压 SBP (mmHg)
                  </label>
                  <input
                    id="curb-sbp"
                    type="number"
                    value={curbSbp}
                    onChange={(e) => setCurbSbp(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="curb-dbp" className="block text-xs font-semibold text-slate-700 mb-1">
                    舒张压 DBP (mmHg)
                  </label>
                  <input
                    id="curb-dbp"
                    type="number"
                    value={curbDbp}
                    onChange={(e) => setCurbDbp(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="curb-age" className="block text-xs font-semibold text-slate-700 mb-1">
                  患者年龄（岁）
                </label>
                <input
                  id="curb-age"
                  type="number"
                  value={curbAge}
                  onChange={(e) => setCurbAge(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          )}

          {activeFormula === 'wells' && (
            <div className="space-y-2.5">
              {[
                { id: 'w-dvt', label: '深静脉血栓 (DVT) 临床体征 (+3.0)', checked: wellsDvt, set: setWellsDvt },
                { id: 'w-likely', label: 'PE 是最可能诊断或与他病同等可能 (+3.0)', checked: wellsPeLikely, set: setWellsPeLikely },
                { id: 'w-hr', label: '心率 > 100 次/分 (+1.5)', checked: wellsHr100, set: setWellsHr100 },
                { id: 'w-immob', label: '近 4 周手术或卧床制动 ≥3 天 (+1.5)', checked: wellsImmob, set: setWellsImmob },
                { id: 'w-prior', label: '既往 DVT / PE 病史 (+1.5)', checked: wellsPrior, set: setWellsPrior },
                { id: 'w-hemo', label: '咯血 (+1.0)', checked: wellsHemo, set: setWellsHemo },
                { id: 'w-cancer', label: '活动性恶性肿瘤（6个月内治疗或姑息）(+1.0)', checked: wellsCancer, set: setWellsCancer },
              ].map((item) => (
                <label key={item.id} className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                  <input
                    id={item.id}
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.set(e.target.checked)}
                    className="w-4 h-4 accent-teal-700"
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
          )}

          {activeFormula === 'anion_gap' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ag-na" className="block text-xs font-semibold text-slate-700 mb-1">
                  血钠 Na⁺ (mEq/L)
                </label>
                <input
                  id="ag-na"
                  type="number"
                  value={agNa}
                  onChange={(e) => setAgNa(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="ag-cl" className="block text-xs font-semibold text-slate-700 mb-1">
                  血氯 Cl⁻ (mEq/L)
                </label>
                <input
                  id="ag-cl"
                  type="number"
                  value={agCl}
                  onChange={(e) => setAgCl(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="ag-hco3" className="block text-xs font-semibold text-slate-700 mb-1">
                  碳酸氢根 HCO₃⁻ (mEq/L)
                </label>
                <input
                  id="ag-hco3"
                  type="number"
                  value={agHco3}
                  onChange={(e) => setAgHco3(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="ag-alb" className="block text-xs font-semibold text-slate-700 mb-1">
                  血清白蛋白 (g/dL)
                </label>
                <input
                  id="ag-alb"
                  type="number"
                  step="0.1"
                  value={agAlb}
                  onChange={(e) => setAgAlb(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          )}

          {validationError && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {validationError}
            </div>
          )}
        </div>

        {/* Right 7 Cols: Deterministic Result + Python Verification Code + Optional AI Context */}
        <div className="lg:col-span-7 space-y-6">
          {result && (
            <>
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-slate-500">{result.formulaName}</div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span
                        data-testid="medcalc-value"
                        className="text-4xl font-mono font-bold tracking-tight text-slate-900 tabular-nums"
                      >
                        {result.value}
                      </span>
                      <span className="text-sm font-mono text-slate-500">{result.unit}</span>
                    </div>
                    {result.secondaryValue && (
                      <div className="mt-1 text-xs font-mono text-slate-500 tabular-nums">
                        {result.secondaryValue}
                      </div>
                    )}
                  </div>

                  <div className={`px-3.5 py-2 rounded-lg border text-right ${riskTone(result.riskLevel)}`}>
                    <div className="text-xs font-semibold">{result.stageOrCategory}</div>
                    <div className="text-xs mt-0.5 opacity-90">{result.riskLabel}</div>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 space-y-2.5 text-sm">
                  <p className="text-slate-800 leading-relaxed">{result.interpretation}</p>
                  <p className="text-slate-600 leading-relaxed">
                    <span className="font-semibold text-slate-800">临床处置参考：</span>
                    {result.recommendation}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 text-xs font-mono text-slate-500">
                  公式定义：{result.formulaSummary}
                </div>
              </div>

              {/* Inspectable Med-Calc Python Sandbox */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-teal-700" aria-hidden="true" />
                    <span className="text-xs font-semibold text-slate-800">
                      Med-Calc 可验证 Python 演算代码
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPython}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedCode ? '已复制' : '复制 Python'}</span>
                  </button>
                </div>
                <pre className="p-4 bg-slate-950 text-slate-200 text-xs font-mono overflow-x-auto leading-relaxed">
                  {result.pythonCode}
                </pre>
              </div>

              {/* AI Clinical Context Interpretation */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">结合病例上下文进行 AI 临床解读</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      当前引擎：
                      {inferenceEngine === 'cloud-api'
                        ? '云端 API'
                        : `llama.cpp (${llamaConfig.modelName || 'local-model'})`}
                      {' · '}
                      <button
                        type="button"
                        onClick={onOpenEngineSettings}
                        className="text-teal-800 underline underline-offset-2 hover:text-teal-900"
                      >
                        切换引擎
                      </button>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={handleAiInterpret}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {aiLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>{aiLoading ? '生成解读中...' : '生成 AI 临床解读'}</span>
                  </button>
                </div>

                <input
                  type="text"
                  value={clinicalContext}
                  onChange={(e) => setClinicalContext(e.target.value)}
                  aria-label="补充患者临床背景"
                  placeholder="可选：补充合并症或当前用药（例如：合并房颤正在服用利伐沙班 20mg QD）"
                  className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                />

                {aiError && (
                  <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{aiError}</span>
                  </div>
                )}

                {aiText && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                    {aiText}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
