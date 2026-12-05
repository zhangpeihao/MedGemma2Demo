import { useMemo, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  recommendMedGemmaDeployment,
  type DeploymentScenario,
} from '../lib/medCalc';
import type { InferenceEngine, LlamaCppConfig } from '../lib/llamaCpp';
import type { ModelVariant } from './ImagingWorkbench';
import { LlamaCppSettingsCard } from './LlamaCppSettingsCard';

const SPEC_ROWS = [
  {
    dimension: '基础架构与参数量',
    moe26b: 'Gemma 4 MoE · 26B 总参数（每 Token 激活约 4B）',
    edge4b: 'Gemma 4 端侧架构 · 4B 有效参数 (E4B)',
  },
  {
    dimension: '上下文窗口长度',
    moe26b: '256K tokens（跨年度纵览 EHR 与多份病理/指南）',
    edge4b: '128K tokens（单次急诊病历与多图会话）',
  },
  {
    dimension: '原生多模态输入',
    moe26b: '2D 医学影像（放射、皮肤、眼底、病理）+ 临床文档/FHIR',
    edge4b: '2D 医学影像 + 临床文本 + 原生临床语音听写输入',
  },
  {
    dimension: '智能体与工具能力',
    moe26b: '多轮思维链推理、HL7 FHIR / SQL 工具调用、Med-Calc 校验代码、指南内联引用',
    edge4b: '轻量工具调用、快速分诊结构化提取、本地离线推理',
  },
  {
    dimension: '典型部署硬件',
    moe26b: '医院私有云 / 单卡 A100·H100 (80GB) 或工作站',
    edge4b: '移动终端 (Android/iOS)、院内平板、个人笔记本 (CPU/GPU/NPU)',
  },
  {
    dimension: '推荐开源推理栈',
    moe26b: 'vLLM · Ollama · Vertex AI 私有化端点',
    edge4b: 'LiteRT-LM · Ollama · llama.cpp（完全离线运行）',
  },
];

interface ModelSpecsViewProps {
  inferenceEngine: InferenceEngine;
  onChangeEngine: (engine: InferenceEngine) => void;
  llamaConfig: LlamaCppConfig;
  onChangeLlamaConfig: (cfg: LlamaCppConfig) => void;
  serverLlamaConfigured: boolean;
  modelVariant: ModelVariant;
}

export function ModelSpecsView({
  inferenceEngine,
  onChangeEngine,
  llamaConfig,
  onChangeLlamaConfig,
  serverLlamaConfigured,
  modelVariant,
}: ModelSpecsViewProps) {
  const [scenario, setScenario] = useState<DeploymentScenario>({
    hardware: 'local_workstation',
    privacyMode: 'hospital_intranet',
    workload: 'ehr_agent_multimodal',
  });

  const recommendation = useMemo(() => recommendMedGemmaDeployment(scenario), [scenario]);

  return (
    <section aria-label="MedGemma 2 模型架构与部署选型" className="space-y-8">
      <div className="pb-5 border-b border-slate-200">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          MedGemma 2 模型规格与本地推理配置
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 max-w-3xl">
          支持在云端演示 API 与本机 llama.cpp（llama-server）之间自由切换，并提供 26B MoE / 4B (E4B) 双规格部署选型。
        </p>
      </div>

      {/* Live Inference Engine & llama.cpp Local Model Configuration */}
      <LlamaCppSettingsCard
        inferenceEngine={inferenceEngine}
        onChangeEngine={onChangeEngine}
        llamaConfig={llamaConfig}
        onChangeLlamaConfig={onChangeLlamaConfig}
        serverLlamaConfigured={serverLlamaConfigured}
        modelVariant={modelVariant}
      />

      {/* Specification Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">双规格核心能力对比</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-3 px-5 w-48">技术维度</th>
                <th className="py-3 px-5">MedGemma 2 26B MoE</th>
                <th className="py-3 px-5">MedGemma 2 4B (E4B)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {SPEC_ROWS.map((row) => (
                <tr key={row.dimension} className="hover:bg-slate-50/60">
                  <td className="py-3.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                    {row.dimension}
                  </td>
                  <td className="py-3.5 px-5 text-slate-700 leading-relaxed">{row.moe26b}</td>
                  <td className="py-3.5 px-5 text-slate-700 leading-relaxed">{row.edge4b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Deployment Advisor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">临床部署架构选型器</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              根据医院算力环境、数据隐私边界与临床业务负载推荐最适配的模型规格
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="deploy-hw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                可用计算硬件环境
              </label>
              <select
                id="deploy-hw"
                value={scenario.hardware}
                onChange={(e) =>
                  setScenario((s) => ({
                    ...s,
                    hardware: e.target.value as DeploymentScenario['hardware'],
                  }))
                }
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
              >
                <option value="cloud_cluster">医院数据中心 GPU 集群 (A100 / H100)</option>
                <option value="local_workstation">科室单卡高显存工作站 (RTX 80GB+ / 统一内存)</option>
                <option value="edge_device">移动查房平板 / 手机 / 轻薄本端侧芯片</option>
              </select>
            </div>

            <div>
              <label htmlFor="deploy-privacy" className="block text-xs font-semibold text-slate-700 mb-1.5">
                患者数据隐私与网络边界
              </label>
              <select
                id="deploy-privacy"
                value={scenario.privacyMode}
                onChange={(e) =>
                  setScenario((s) => ({
                    ...s,
                    privacyMode: e.target.value as DeploymentScenario['privacyMode'],
                  }))
                }
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
              >
                <option value="hospital_intranet">院内局域网私有化部署（数据不出院）</option>
                <option value="strict_offline">完全物理离线 / 无网端侧执行（数据不出设备）</option>
                <option value="hybrid_cloud">合规专有云 API 弹性扩缩容</option>
              </select>
            </div>

            <div>
              <label htmlFor="deploy-workload" className="block text-xs font-semibold text-slate-700 mb-1.5">
                核心临床工作流类型
              </label>
              <select
                id="deploy-workload"
                value={scenario.workload}
                onChange={(e) =>
                  setScenario((s) => ({
                    ...s,
                    workload: e.target.value as DeploymentScenario['workload'],
                  }))
                }
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
              >
                <option value="ehr_agent_multimodal">跨年度 EHR 智能体检索、FHIR 工具调用与复杂影像鉴别</option>
                <option value="quick_triage_dictation">床旁语音病历听写与急诊快速分诊初筛</option>
                <option value="batch_radiology">放射科 / 眼科批量初筛队列分析</option>
              </select>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <span className="text-xs font-semibold text-teal-800">推荐部署方案</span>
            <h3
              data-testid="recommended-variant"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900"
            >
              {recommendation.recommendedVariant}
            </h3>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 text-sm">
            <div>
              <dt className="text-xs text-slate-500">参数与稀疏激活</dt>
              <dd className="mt-1 font-mono text-slate-900 tabular-nums">{recommendation.activeParams}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">上下文窗口</dt>
              <dd className="mt-1 font-mono text-slate-900 tabular-nums">{recommendation.contextWindow}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">参考显存 / 内存需求</dt>
              <dd className="mt-1 font-mono text-slate-900 tabular-nums">{recommendation.vramRequirement}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">推荐推理运行时</dt>
              <dd className="mt-1 text-slate-900 font-medium">{recommendation.runtimeStack}</dd>
            </div>
          </dl>

          <p className="pt-4 border-t border-slate-200 text-sm text-slate-600 leading-relaxed">
            {recommendation.rationale}
          </p>
        </div>
      </div>

      {/* HAI-DEF Clinical Compliance & Research Disclaimer */}
      <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 text-xs sm:text-sm text-slate-600 leading-relaxed">
          <p className="font-semibold text-slate-900">临床科研免责与演示环境说明</p>
          <p>
            本应用为面向医学 AI 开发者的交互式演示工作台，旨在展示 MedGemma 2 在多模态医学影像读片、HL7 FHIR 智能体工具调用、Med-Calc 确定性公式计算及指南循证引用中的完整工作流架构。当前在线沙箱的实时多模态与工具调用推理通过服务端大模型 API 驱动；开放权重版本（26B MoE / 4B E4B）支持医院按 Health AI Developer Foundations (HAI-DEF) 协议私有化部署。所有输出仅作科研与产品原型参考，不构成任何临床诊断或处方依据。
          </p>
        </div>
      </div>
    </section>
  );
}
