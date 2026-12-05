import { useCallback, useEffect, useState } from 'react';
import { TopNav, type WorkbenchTab } from './components/TopNav';
import {
  ImagingWorkbench,
  type ImagingSessionSnapshot,
  type ModelVariant,
} from './components/ImagingWorkbench';
import { AgentWorkbench, type AgentSessionResult } from './components/AgentWorkbench';
import { MedCalcWorkbench } from './components/MedCalcWorkbench';
import { ModelSpecsView } from './components/ModelSpecsView';
import type { InferenceEngine, LlamaCppConfig } from './lib/llamaCpp';
import type { MedCalcResult } from './lib/medCalc';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('imaging');
  const [modelVariant, setModelVariant] = useState<ModelVariant>('26B-MoE');
  const [inferenceEngine, setInferenceEngine] = useState<InferenceEngine>('cloud-api');
  const [llamaConfig, setLlamaConfig] = useState<LlamaCppConfig>({
    baseUrl: 'http://127.0.0.1:8080',
    modelName: 'medgemma-2',
  });
  const [serverLlamaConfigured, setServerLlamaConfigured] = useState(false);

  const [imagingSnapshot, setImagingSnapshot] = useState<ImagingSessionSnapshot>({
    caseTitle: '胸部后前位 X 光片 (PA Chest X-Ray)',
    modelProfile: '26B-MoE',
    analysis: null,
  });
  const [agentResult, setAgentResult] = useState<AgentSessionResult | null>(null);
  const [medCalcResult, setMedCalcResult] = useState<MedCalcResult | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { hasServerLlamaCpp?: boolean; serverLlamaModel?: string } | null) => {
        if (cancelled || !data) return;
        const configured = Boolean(data.hasServerLlamaCpp);
        setServerLlamaConfigured(configured);
        if (configured && data.serverLlamaModel) {
          setLlamaConfig((prev) => ({ ...prev, modelName: data.serverLlamaModel! }));
        }
      })
      .catch(() => {
        // Ignore transient health fetch error on initial boot
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleMedCalcResult = useCallback((res: MedCalcResult) => {
    setMedCalcResult(res);
  }, []);

  const engineLabel =
    inferenceEngine === 'cloud-api'
      ? '云端 API'
      : inferenceEngine === 'llama-browser'
        ? `llama.cpp 浏览器直连 (${llamaConfig.baseUrl})`
        : 'llama.cpp 服务端代理 (LLAMA_CPP_BASE_URL)';

  const handleExportReport = () => {
    const timestamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const sections: string[] = [
      `# MedGemma 2 临床智能工作台导出报告`,
      `导出时间：${timestamp}`,
      `推理引擎：${engineLabel}`,
      `当前模型配置：${modelVariant === '4B-E4B' ? 'MedGemma 2 4B (E4B)' : 'MedGemma 2 26B MoE'}`,
      '',
    ];

    if (imagingSnapshot.analysis) {
      sections.push(
        `## 一、多模态影像读片报告 (${imagingSnapshot.caseTitle})`,
        `- **核心诊断印象**：${imagingSnapshot.analysis.impression}`,
        `- **影像学所见**：`,
        ...imagingSnapshot.analysis.findings.map(
          (f) => `  - ${f.region} (${f.significance}): ${f.observation}`,
        ),
        `- **鉴别诊断**：`,
        ...imagingSnapshot.analysis.differentials.map(
          (d) => `  - ${d.condition} [${d.probability}]：${d.rationale}`,
        ),
        `- **SOAP 摘要**：`,
        `  - S: ${imagingSnapshot.analysis.soapSummary.subjective}`,
        `  - O: ${imagingSnapshot.analysis.soapSummary.objective}`,
        `  - A: ${imagingSnapshot.analysis.soapSummary.assessment}`,
        `  - P: ${imagingSnapshot.analysis.soapSummary.plan}`,
        '',
      );
    }

    if (agentResult) {
      sections.push(
        `## 二、智能体临床推理与工具调用 (${agentResult.patientName})`,
        `- **临床问题**：${agentResult.prompt}`,
        `- **调用工具步数**：${agentResult.toolTrace.length} 步`,
        ...agentResult.toolTrace.map((t) => `  - Step ${t.step} [${t.toolName}]: ${t.summary}`),
        '',
        `### 循证综合评估`,
        agentResult.answer,
        '',
      );
    }

    if (medCalcResult) {
      sections.push(
        `## 三、Med-Calc 确定性公式校验`,
        `- **公式**：${medCalcResult.formulaName}`,
        `- **结果**：${medCalcResult.value} ${medCalcResult.unit} (${medCalcResult.stageOrCategory})`,
        `- **临床建议**：${medCalcResult.recommendation}`,
        '',
      );
    }

    if (!imagingSnapshot.analysis && !agentResult && !medCalcResult) {
      sections.push(
        `当前会话尚未生成实时推理记录，已导出工作台摘要模板。请运行影像分析或智能体问诊后再次导出完整临床报告。`,
      );
    }

    sections.push(
      `---`,
      `免责声明：本报告由 MedGemma 2 临床演示工作台生成，仅用于医学 AI 研发演示，不可作为独立临床诊断依据。`,
    );

    const blob = new Blob([sections.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `medgemma2-clinical-report-${Date.now()}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setExportNotice('已生成并下载当前会话 Markdown 临床报告');
    setTimeout(() => setExportNotice(null), 3000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportReport={handleExportReport}
      />

      {exportNotice && (
        <div
          role="status"
          aria-live="polite"
          className="bg-teal-50 border-b border-teal-200 px-4 py-2 text-center text-xs font-medium text-teal-900"
        >
          {exportNotice}
        </div>
      )}

      <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeTab === 'imaging' && (
          <ImagingWorkbench
            modelVariant={modelVariant}
            onChangeVariant={setModelVariant}
            inferenceEngine={inferenceEngine}
            onChangeEngine={setInferenceEngine}
            llamaConfig={llamaConfig}
            onOpenEngineSettings={() => setActiveTab('specs')}
            onSnapshotChange={setImagingSnapshot}
          />
        )}
        {activeTab === 'agent' && (
          <AgentWorkbench
            modelVariant={modelVariant}
            onChangeVariant={setModelVariant}
            inferenceEngine={inferenceEngine}
            onChangeEngine={setInferenceEngine}
            llamaConfig={llamaConfig}
            onOpenEngineSettings={() => setActiveTab('specs')}
            onResultChange={setAgentResult}
          />
        )}
        {activeTab === 'medcalc' && (
          <MedCalcWorkbench
            modelVariant={modelVariant}
            inferenceEngine={inferenceEngine}
            llamaConfig={llamaConfig}
            onOpenEngineSettings={() => setActiveTab('specs')}
            onResultChange={handleMedCalcResult}
          />
        )}
        {activeTab === 'specs' && (
          <ModelSpecsView
            inferenceEngine={inferenceEngine}
            onChangeEngine={setInferenceEngine}
            llamaConfig={llamaConfig}
            onChangeLlamaConfig={setLlamaConfig}
            serverLlamaConfigured={serverLlamaConfigured}
            modelVariant={modelVariant}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>MedGemma 2 临床智能工作台演示 · 仅供医疗 AI 研究与原型评估使用</span>
          <span>不构成临床诊断依据 · 所有医疗决策须由执业医师复核</span>
        </div>
      </footer>
    </div>
  );
}
