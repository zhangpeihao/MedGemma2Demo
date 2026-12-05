import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Play,
  Wrench,
} from 'lucide-react';
import { EHR_PATIENTS, type ClinicalGuideline, type EhrPatient } from '../lib/clinicalData';
import {
  runLlamaAgentWorkflow,
  type InferenceEngine,
  type LlamaCppConfig,
} from '../lib/llamaCpp';
import type { ModelVariant } from './ImagingWorkbench';

export interface AgentToolTraceStep {
  step: number;
  toolName: string;
  args: Record<string, unknown>;
  summary: string;
  result: unknown;
  durationMs: number;
}

export interface AgentSessionResult {
  patientName: string;
  prompt: string;
  answer: string;
  toolTrace: AgentToolTraceStep[];
  citedGuidelines: ClinicalGuideline[];
  modelProfile: string;
  latencyMs: number;
}

interface AgentWorkbenchProps {
  modelVariant: ModelVariant;
  onChangeVariant: (v: ModelVariant) => void;
  inferenceEngine: InferenceEngine;
  onChangeEngine: (engine: InferenceEngine) => void;
  llamaConfig: LlamaCppConfig;
  onOpenEngineSettings: () => void;
  onResultChange: (result: AgentSessionResult | null) => void;
}

function MiniSparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 64;
  const height = 20;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - ((v - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="#0F766E"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

const TOOL_LABELS: Record<string, string> = {
  query_fhir_patient: 'FHIR 病历资源查询',
  run_med_calc: 'Med-Calc 确定性公式计算',
  check_drug_interactions: '药物相互作用与肾剂量核查',
  search_clinical_guidelines: '临床实践指南循证检索',
};

export function AgentWorkbench({
  modelVariant,
  onChangeVariant,
  inferenceEngine,
  onChangeEngine,
  llamaConfig,
  onOpenEngineSettings,
  onResultChange,
}: AgentWorkbenchProps) {
  const [selectedPatient, setSelectedPatient] = useState<EhrPatient>(EHR_PATIENTS[0]);
  const [ehrViewMode, setEhrViewMode] = useState<'clinical' | 'fhir'>('clinical');
  const [prompt, setPrompt] = useState(EHR_PATIENTS[0].presetQuestions[0].prompt);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentSessionResult | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<number, boolean>>({});
  const [highlightedCitation, setHighlightedCitation] = useState<number | null>(null);
  const [copiedFhir, setCopiedFhir] = useState(false);

  const handleSelectPatient = (p: EhrPatient) => {
    setSelectedPatient(p);
    setPrompt(p.presetQuestions[0].prompt);
    setResult(null);
    setError(null);
    setExpandedSteps({});
    setHighlightedCitation(null);
    onResultChange(null);
  };

  const handleRunAgent = async (overridePrompt?: string) => {
    const queryText = (overridePrompt ?? prompt).trim();
    if (!queryText) {
      setError('请输入需要智能体分析的临床任务。');
      return;
    }
    if (overridePrompt) setPrompt(overridePrompt);

    setLoading(true);
    setError(null);
    setHighlightedCitation(null);

    try {
      let nextResult: AgentSessionResult;

      if (inferenceEngine === 'llama-browser') {
        const llamaRes = await runLlamaAgentWorkflow({
          baseUrl: llamaConfig.baseUrl,
          modelName: llamaConfig.modelName,
          patientId: selectedPatient.id,
          prompt: queryText,
        });
        nextResult = {
          patientName: selectedPatient.name,
          prompt: queryText,
          answer: llamaRes.answer,
          toolTrace: llamaRes.toolTrace,
          citedGuidelines: llamaRes.citedGuidelines,
          modelProfile: llamaRes.modelProfile,
          latencyMs: llamaRes.latencyMs,
        };
      } else {
        const res = await fetch('/api/medgemma/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            patientId: selectedPatient.id,
            prompt: queryText,
            modelVariant,
            inferenceEngine,
            llamaModelName: llamaConfig.modelName,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || '智能体推理执行失败，请稍后重试。');
        }
        nextResult = {
          patientName: selectedPatient.name,
          prompt: queryText,
          answer: data.answer,
          toolTrace: data.toolTrace || [],
          citedGuidelines: data.citedGuidelines || [],
          modelProfile: data.modelProfile,
          latencyMs: data.latencyMs,
        };
      }

      setResult(nextResult);
      onResultChange(nextResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法连接临床智能体服务端。');
    } finally {
      setLoading(false);
    }
  };

  const toggleStep = (stepNum: number) => {
    setExpandedSteps((prev) => ({ ...prev, [stepNum]: !prev[stepNum] }));
  };

  const fhirBundleJson = JSON.stringify(
    {
      resourceType: 'Bundle',
      type: 'collection',
      entry: [
        {
          resource: {
            resourceType: 'Patient',
            id: selectedPatient.id,
            identifier: [{ value: selectedPatient.mrn }],
            name: [{ text: selectedPatient.name }],
            gender: selectedPatient.sex,
            ageYears: selectedPatient.age,
          },
        },
        ...selectedPatient.conditions.map((c) => ({
          resource: { resourceType: 'Condition', code: c.code, display: c.display, clinicalStatus: c.clinicalStatus },
        })),
        ...selectedPatient.observations.map((o) => ({
          resource: {
            resourceType: 'Observation',
            id: o.id,
            loinc: o.code,
            display: o.display,
            valueQuantity: { value: o.value, unit: o.unit },
            effectiveDateTime: o.effectiveDate,
          },
        })),
        ...selectedPatient.medications.map((m) => ({
          resource: {
            resourceType: 'MedicationRequest',
            id: m.id,
            medication: m.name,
            dosageInstruction: m.dosage,
            status: m.status,
          },
        })),
      ],
    },
    null,
    2,
  );

  const handleCopyFhir = async () => {
    try {
      await navigator.clipboard.writeText(fhirBundleJson);
      setCopiedFhir(true);
      setTimeout(() => setCopiedFhir(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  const flagDisplay = (flag: 'normal' | 'high' | 'low' | 'critical') => {
    if (flag === 'critical') return { text: '危急', cls: 'text-red-700 font-semibold' };
    if (flag === 'high') return { text: '偏高', cls: 'text-amber-700 font-semibold' };
    if (flag === 'low') return { text: '偏低', cls: 'text-amber-700 font-semibold' };
    return { text: '正常', cls: 'text-emerald-700' };
  };

  // Render inline clickable [1]..[5] citation buttons inside grounded answer text
  const renderAnswerWithCitations = (text: string) => {
    const paragraphs = text.split(/\n+/).filter((p) => p.trim().length > 0);
    return paragraphs.map((para, pIdx) => {
      const parts = para.split(/(\[\d+\])/g);
      return (
        <p key={pIdx} className="text-sm text-slate-800 leading-relaxed">
          {parts.map((part, idx) => {
            const match = part.match(/^\[(\d+)\]$/);
            if (match) {
              const num = Number(match[1]);
              const isHighlighted = highlightedCitation === num;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setHighlightedCitation(num)}
                  aria-label={`查看指南引用 [${num}]`}
                  className={`inline-flex items-center mx-0.5 px-1.5 py-0.5 text-xs font-mono font-semibold rounded transition-colors ${
                    isHighlighted
                      ? 'bg-teal-700 text-white'
                      : 'bg-teal-50 text-teal-800 hover:bg-teal-100'
                  }`}
                >
                  [{num}]
                </button>
              );
            }
            return <span key={idx}>{part}</span>;
          })}
        </p>
      );
    });
  };

  return (
    <section aria-label="智能体临床问诊与 FHIR 工具调用" className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            智能体临床推理与 HL7 FHIR 工具调用
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            演示 MedGemma 2 从被动问答向自主工具调用临床工作流的演进：自动检索 FHIR 纵览病历、调用确定性 Med-Calc 公式、核查药物相互作用并附指南原文引用。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="智能体推理算力来源切换"
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200"
          >
            <button
              type="button"
              onClick={() => onChangeEngine('cloud-api')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                inferenceEngine === 'cloud-api'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              云端 API
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeEngine(inferenceEngine === 'llama-server-env' ? 'llama-server-env' : 'llama-browser')
              }
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                inferenceEngine !== 'cloud-api'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              llama.cpp 本地
            </button>
          </div>

          <div
            role="group"
            aria-label="智能体模型配置"
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200"
          >
            <button
              type="button"
              onClick={() => onChangeVariant('26B-MoE')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                modelVariant === '26B-MoE'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              26B MoE · 深度推理
            </button>
            <button
              type="button"
              onClick={() => onChangeVariant('4B-E4B')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                modelVariant === '4B-E4B'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              4B (E4B) · 端侧快速
            </button>
          </div>

          {inferenceEngine !== 'cloud-api' && (
            <button
              type="button"
              onClick={onOpenEngineSettings}
              className="text-xs font-medium text-teal-800 underline underline-offset-4 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              配置本机端口
            </button>
          )}
        </div>
      </div>

      {/* Patient Case Selector */}
      <div role="group" aria-label="选择模拟患者纵览病历" className="flex flex-wrap items-center gap-2.5">
        {EHR_PATIENTS.map((p) => {
          const active = selectedPatient.id === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPatient(p)}
              className={`px-4 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              {p.name} · {p.age}岁 {p.sex === 'male' ? '男' : '女'} · {p.shortTag}
            </button>
          );
        })}
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 5 cols: Longitudinal EHR / FHIR Inspector */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {selectedPatient.name} · 纵览电子病历
              </h2>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                <span>{selectedPatient.mrn}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedPatient.age}岁 {selectedPatient.sex === 'male' ? '男' : '女'}</span>
              </div>
            </div>

            <div
              role="tablist"
              aria-label="病历展示模式"
              className="inline-flex p-0.5 bg-slate-100 rounded-md border border-slate-200"
            >
              <button
                type="button"
                role="tab"
                aria-selected={ehrViewMode === 'clinical'}
                onClick={() => setEhrViewMode('clinical')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  ehrViewMode === 'clinical'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                临床视图
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ehrViewMode === 'fhir'}
                onClick={() => setEhrViewMode('fhir')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  ehrViewMode === 'fhir'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                FHIR JSON
              </button>
            </div>
          </div>

          {ehrViewMode === 'clinical' ? (
            <div className="p-5 space-y-5">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-1.5">主诉与病情摘要</h3>
                <p className="text-sm text-slate-800 font-medium">{selectedPatient.chiefComplaint}</p>
                <p className="mt-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {selectedPatient.admissionSummary}
                </p>
              </div>

              {/* Active Conditions */}
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">活动性诊断 (ICD-10)</h3>
                <ul className="divide-y divide-slate-200 border-t border-b border-slate-200 text-sm">
                  {selectedPatient.conditions.map((c) => (
                    <li key={c.code} className="py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-800">{c.display}</span>
                      <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                        {c.code} · {c.onsetYear}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Observations Table */}
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">关键检验与生命体征趋势</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500">
                        <th className="py-2 font-medium">项目</th>
                        <th className="py-2 font-medium text-right">最新值</th>
                        <th className="py-2 font-medium text-center">趋势</th>
                        <th className="py-2 font-medium text-right">状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                      {selectedPatient.observations.map((obs) => {
                        const f = flagDisplay(obs.flag);
                        return (
                          <tr key={obs.id} className="hover:bg-slate-50">
                            <td className="py-2.5 pr-2">
                              <div className="font-medium text-slate-800">{obs.display}</div>
                              <div className="text-[11px] text-slate-400 font-mono">
                                参考 {obs.referenceRange}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                              <span className="font-semibold text-slate-900">{obs.value}</span>
                              <span className="text-[11px] text-slate-500 ml-1">{obs.unit}</span>
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <div className="inline-flex justify-center">
                                {obs.trend ? <MiniSparkline values={obs.trend} /> : <span className="text-xs text-slate-400">—</span>}
                              </div>
                            </td>
                            <td className={`py-2.5 pl-2 text-right text-xs whitespace-nowrap ${f.cls}`}>
                              {f.text}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Active Medications */}
              <div>
                <h3 className="text-xs font-semibold text-slate-500 mb-2">当前在用医嘱 (MedicationRequest)</h3>
                <ul className="divide-y divide-slate-200 border-t border-b border-slate-200 text-sm">
                  {selectedPatient.medications.map((m) => (
                    <li key={m.id} className="py-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-slate-900">{m.name}</span>
                        <span className="text-xs text-slate-500 whitespace-nowrap">{m.indication}</span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 font-mono">{m.dosage}</div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-slate-500">HL7 FHIR R4 Bundle</span>
                <button
                  type="button"
                  onClick={handleCopyFhir}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                >
                  {copiedFhir ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{copiedFhir ? '已复制' : '复制 JSON'}</span>
                </button>
              </div>
              <pre className="p-4 bg-slate-950 text-slate-200 text-xs font-mono rounded-lg overflow-auto max-h-[540px] leading-relaxed">
                {fhirBundleJson}
              </pre>
            </div>
          )}
        </div>

        {/* Right 7 cols: Agentic Reasoning & Tool Trace Console */}
        <div className="lg:col-span-7 space-y-6">
          {/* Prompt & Preset Clinical Tasks */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <span className="block text-xs font-semibold text-slate-500 mb-2">
                典型智能体临床任务预设
              </span>
              <div className="flex flex-wrap gap-2">
                {selectedPatient.presetQuestions.map((pq) => (
                  <button
                    key={pq.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleRunAgent(pq.prompt)}
                    className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors text-left"
                  >
                    {pq.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="agent-prompt" className="block text-xs font-semibold text-slate-700 mb-1.5">
                自定义临床推理指令
              </label>
              <textarea
                id="agent-prompt"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="输入需要智能体跨工具调用分析的临床问题..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700 transition-colors"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                已挂载工具：FHIR 查询 · Med-Calc · 药物相互作用 · 权威指南检索
              </span>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleRunAgent()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{loading ? '智能体正在调用临床工具...' : '运行智能体推理'}</span>
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
              <div>
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => handleRunAgent()}
                  className="mt-1.5 text-xs font-semibold underline underline-offset-2"
                >
                  重新执行推理
                </button>
              </div>
            </div>
          )}

          {loading && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4" aria-busy="true">
              <div className="h-4 w-44 bg-slate-200 rounded animate-pulse" />
              <div className="h-14 w-full bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-14 w-full bg-slate-100 rounded-lg animate-pulse" />
              <div className="h-28 w-full bg-slate-100 rounded-lg animate-pulse" />
            </div>
          )}

          {!loading && !result && !error && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">等待执行智能体工作流</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                点击上方任一预设临床任务或「运行智能体推理」，系统将真实展示多轮 Function Calling 链路：先由模型主动发起 HL7 FHIR 病历检索与 Med-Calc 公式计算，再核查药物相互作用并检索临床实践指南，最后汇总输出可溯源的循证诊疗建议。
              </p>
            </div>
          )}

          {!loading && result && (
            <div className="space-y-6">
              {/* Agent Tool Trace Panel */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-teal-700" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      工具调用执行轨迹（共 {result.toolTrace.length} 步）
                    </h3>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {result.modelProfile} · {(result.latencyMs / 1000).toFixed(2)}s
                  </span>
                </div>

                {result.toolTrace.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500">本次推理未触发外部工具调用。</p>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {result.toolTrace.map((trace) => {
                      const isOpen = Boolean(expandedSteps[trace.step]);
                      return (
                        <div key={trace.step} className="px-5 py-3">
                          <button
                            type="button"
                            onClick={() => toggleStep(trace.step)}
                            aria-expanded={isOpen}
                            className="w-full flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {isOpen ? (
                                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              )}
                              <span className="text-xs font-mono text-teal-800 font-semibold shrink-0 tabular-nums">
                                #{trace.step}
                              </span>
                              <span className="text-xs sm:text-sm font-medium text-slate-900 truncate">
                                {TOOL_LABELS[trace.toolName] ?? trace.toolName}
                              </span>
                              <span className="hidden sm:inline text-xs text-slate-500 truncate">
                                — {trace.summary}
                              </span>
                            </div>
                            <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                              {trace.durationMs}ms
                            </span>
                          </button>

                          {isOpen && (
                            <div className="mt-3 pl-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <div className="text-[11px] font-mono text-slate-500 mb-1">
                                  调用参数 ({trace.toolName})
                                </div>
                                <pre className="p-3 bg-slate-50 border border-slate-200 rounded-md text-[11px] font-mono text-slate-800 overflow-auto max-h-44">
                                  {JSON.stringify(trace.args, null, 2)}
                                </pre>
                              </div>
                              <div>
                                <div className="text-[11px] font-mono text-slate-500 mb-1">
                                  确定性返回结果
                                </div>
                                <pre className="p-3 bg-slate-950 text-slate-200 rounded-md text-[11px] font-mono overflow-auto max-h-44">
                                  {JSON.stringify(trace.result, null, 2)}
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Grounded Clinical Answer */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="text-base font-semibold text-slate-900">循证临床综合评估</h3>
                  <span className="text-xs text-slate-500">点击文中 [编号] 高亮对应指南原文</span>
                </div>
                <div className="space-y-3">{renderAnswerWithCitations(result.answer)}</div>
              </div>

              {/* Grounded Guideline Citations */}
              {result.citedGuidelines.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-teal-700" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-slate-900">关联临床指南原文依据</h3>
                  </div>

                  <div className="divide-y divide-slate-200 border-t border-slate-200">
                    {result.citedGuidelines.map((g) => {
                      const active = highlightedCitation === g.citationNumber;
                      return (
                        <div
                          key={g.id}
                          className={`py-3.5 px-3 -mx-3 rounded-lg transition-colors ${
                            active ? 'bg-teal-50/80' : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-xs font-mono font-bold text-teal-800">
                              [{g.citationNumber}]
                            </span>
                            <span className="text-sm font-semibold text-slate-900">{g.title}</span>
                            <span className="text-xs text-slate-500">
                              {g.organization} · {g.year}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
                            {g.excerpt}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
