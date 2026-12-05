import { useState } from 'react';
import { AlertCircle, Check, Copy, Cpu, Loader2, RefreshCw, Terminal } from 'lucide-react';
import {
  buildLlamaServerCommand,
  probeLlamaServer,
  validateLlamaEndpointUrl,
  type InferenceEngine,
  type LlamaCppConfig,
  type LlamaHealthResult,
} from '../lib/llamaCpp';
import type { ModelVariant } from './ImagingWorkbench';

interface LlamaCppSettingsCardProps {
  inferenceEngine: InferenceEngine;
  onChangeEngine: (engine: InferenceEngine) => void;
  llamaConfig: LlamaCppConfig;
  onChangeLlamaConfig: (cfg: LlamaCppConfig) => void;
  serverLlamaConfigured: boolean;
  modelVariant: ModelVariant;
}

export function LlamaCppSettingsCard({
  inferenceEngine,
  onChangeEngine,
  llamaConfig,
  onChangeLlamaConfig,
  serverLlamaConfigured,
  modelVariant,
}: LlamaCppSettingsCardProps) {
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<LlamaHealthResult | null>(null);
  const [cmdVariant, setCmdVariant] = useState<ModelVariant>(modelVariant);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const urlValidation = validateLlamaEndpointUrl(llamaConfig.baseUrl);

  const handleTestConnection = async () => {
    setProbing(true);
    setProbeResult(null);

    try {
      if (inferenceEngine === 'llama-server-env') {
        const res = await fetch('/api/llama-cpp/server-status');
        const data = (await res.json()) as LlamaHealthResult & { configured?: boolean };
        setProbeResult({
          reachable: Boolean(data.reachable),
          statusText: data.statusText || (data.reachable ? '服务就绪' : '未连接'),
          models: Array.isArray(data.models) ? data.models : [],
          error: data.error,
        });
        if (data.reachable && data.models?.length > 0 && !llamaConfig.modelName) {
          onChangeLlamaConfig({ ...llamaConfig, modelName: data.models[0] });
        }
      } else {
        const res = await probeLlamaServer(llamaConfig.baseUrl);
        setProbeResult(res);
        if (res.reachable && res.models.length > 0) {
          onChangeLlamaConfig({ ...llamaConfig, modelName: res.models[0] });
        }
      }
    } catch (err) {
      setProbeResult({
        reachable: false,
        statusText: '检测失败',
        models: [],
        error: err instanceof Error ? err.message : '无法完成连接检测',
      });
    } finally {
      setProbing(false);
    }
  };

  const cliCommand = buildLlamaServerCommand({ variant: cmdVariant, port: 8080 });

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              推理引擎与 llama.cpp 本地模型配置
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              支持切换至本机运行的 llama.cpp（llama-server）加载真实 MedGemma 2 GGUF 权重，实现完全离线推理
            </p>
          </div>
        </div>

        <span className="text-xs font-mono text-slate-600">
          当前引擎：
          {inferenceEngine === 'cloud-api'
            ? '云端 API'
            : inferenceEngine === 'llama-browser'
              ? 'llama.cpp (浏览器直连)'
              : 'llama.cpp (服务端代理)'}
        </span>
      </div>

      <div className="p-5 space-y-6">
        {/* Engine mode selector */}
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-2">选择推理后端模式</span>
          <div
            role="radiogroup"
            aria-label="推理后端模式选择"
            className="grid grid-cols-1 md:grid-cols-3 gap-3"
          >
            {[
              {
                id: 'cloud-api' as const,
                title: '云端 API 演示（默认）',
                desc: '通过应用服务端调用云端模型，无需本机 GPU，开箱即用。',
              },
              {
                id: 'llama-browser' as const,
                title: 'llama.cpp 浏览器直连本机',
                desc: '直接连接本机 llama-server（如 127.0.0.1:8080），影像与病历数据不出本机。',
              },
              {
                id: 'llama-server-env' as const,
                title: 'llama.cpp 服务端环境变量',
                desc: serverLlamaConfigured
                  ? '已检测到服务端 LLAMA_CPP_BASE_URL，经由本地后端转发。'
                  : '适用于自托管部署：在 .env 中设置 LLAMA_CPP_BASE_URL 后启用。',
              },
            ].map((opt) => {
              const selected = inferenceEngine === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    onChangeEngine(opt.id);
                    setProbeResult(null);
                  }}
                  className={`p-4 text-left rounded-lg border transition-colors ${
                    selected
                      ? 'bg-teal-50/70 border-teal-700'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900">{opt.title}</div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{opt.desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Local llama.cpp endpoint settings */}
        {inferenceEngine !== 'cloud-api' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 border-t border-slate-200">
            <div className="lg:col-span-6 space-y-4">
              {inferenceEngine === 'llama-browser' ? (
                <div>
                  <label
                    htmlFor="llama-base-url"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    本机 llama-server 地址 (OpenAI 兼容接口)
                  </label>
                  <input
                    id="llama-base-url"
                    type="url"
                    value={llamaConfig.baseUrl}
                    onChange={(e) =>
                      onChangeLlamaConfig({ ...llamaConfig, baseUrl: e.target.value })
                    }
                    placeholder="http://127.0.0.1:8080"
                    className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                  />
                  {!urlValidation.ok && (
                    <p className="mt-1 text-xs text-red-700">{urlValidation.error}</p>
                  )}
                </div>
              ) : (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 leading-relaxed">
                  服务端代理模式仅读取环境变量 <code className="font-mono text-slate-900">LLAMA_CPP_BASE_URL</code>，当前状态：
                  <span className={serverLlamaConfigured ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                    {serverLlamaConfigured ? '已配置' : '未配置（请在本地 .env 中设置后重启服务）'}
                  </span>
                </div>
              )}

              <div>
                <label
                  htmlFor="llama-model-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  模型名称 / Alias（传递给 /v1/chat/completions）
                </label>
                <input
                  id="llama-model-name"
                  type="text"
                  value={llamaConfig.modelName}
                  onChange={(e) =>
                    onChangeLlamaConfig({ ...llamaConfig, modelName: e.target.value })
                  }
                  placeholder="medgemma-2"
                  className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                />
                {probeResult?.models && probeResult.models.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-slate-500">已检测模型：</span>
                    {probeResult.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onChangeLlamaConfig({ ...llamaConfig, modelName: m })}
                        className="px-2 py-0.5 text-xs font-mono text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={probing || (inferenceEngine === 'llama-browser' && !urlValidation.ok)}
                  onClick={handleTestConnection}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {probing ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{probing ? '检测连接中...' : '检测 llama-server 连接'}</span>
                </button>

                {probeResult && (
                  <span
                    data-testid="llama-probe-status"
                    className={`text-xs font-medium ${
                      probeResult.reachable ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {probeResult.reachable
                      ? `已连接 · ${probeResult.statusText}${probeResult.models.length ? ` (${probeResult.models.length} 个模型)` : ''}`
                      : `连接失败 · ${probeResult.statusText}`}
                  </span>
                )}
              </div>

              {probeResult?.error && (
                <div
                  role="alert"
                  className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2 leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
                  <span>{probeResult.error}</span>
                </div>
              )}
            </div>

            {/* Right 6 Cols: Copyable llama-server launch guide */}
            <div className="lg:col-span-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-800">
                    本机 llama-server 启动命令参考
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex p-0.5 bg-slate-100 rounded-md border border-slate-200">
                    {(['4B-E4B', '26B-MoE'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setCmdVariant(v)}
                        className={`px-2 py-0.5 text-xs font-medium rounded transition-colors ${
                          cmdVariant === v
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyCmd}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                  >
                    {copiedCmd ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedCmd ? '已复制' : '复制命令'}</span>
                  </button>
                </div>
              </div>

              <pre
                data-testid="llama-cli-command"
                className="p-4 bg-slate-950 text-slate-200 text-xs font-mono rounded-lg overflow-x-auto leading-relaxed"
              >
                {cliCommand}
              </pre>

              <p className="text-xs text-slate-500 leading-relaxed">
                要点：<code className="font-mono text-slate-700">--mmproj</code> 用于启用医学影像多模态编码，
                <code className="font-mono text-slate-700">--jinja</code> 用于启用智能体 FHIR / Med-Calc 原生工具调用。启动后点击左侧「检测 llama-server 连接」，即可在影像分析、智能体问诊与临床计算中使用本地算力。
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
