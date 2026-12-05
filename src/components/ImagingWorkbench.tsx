import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { IMAGING_CASES, type ImagingCase } from '../lib/clinicalData';
import {
  runLlamaImageAnalysis,
  type InferenceEngine,
  type LlamaCppConfig,
} from '../lib/llamaCpp';

export type ModelVariant = '26B-MoE' | '4B-E4B';

export interface ImagingAnalysisReport {
  findings: Array<{
    region: string;
    observation: string;
    significance: 'normal' | 'attention' | 'urgent';
  }>;
  impression: string;
  differentials: Array<{
    condition: string;
    probability: '高' | '中' | '低';
    rationale: string;
  }>;
  recommendedWorkup: string[];
  soapSummary: {
    subjective: string;
    objective: string;
    assessment: string;
    plan: string;
  };
  clinicalCaveat: string;
}

export interface ImagingSessionSnapshot {
  caseTitle: string;
  modelProfile: string;
  analysis: ImagingAnalysisReport | null;
}

interface ImagingWorkbenchProps {
  modelVariant: ModelVariant;
  onChangeVariant: (v: ModelVariant) => void;
  inferenceEngine: InferenceEngine;
  onChangeEngine: (engine: InferenceEngine) => void;
  llamaConfig: LlamaCppConfig;
  onOpenEngineSettings: () => void;
  onSnapshotChange: (snapshot: ImagingSessionSnapshot) => void;
}

function normalizeImagingReport(raw: unknown): ImagingAnalysisReport {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const soap =
    obj.soapSummary && typeof obj.soapSummary === 'object'
      ? (obj.soapSummary as Record<string, unknown>)
      : {};
  return {
    findings: Array.isArray(obj.findings)
      ? obj.findings.map((f) => {
          const item = (f ?? {}) as Record<string, unknown>;
          const sig =
            item.significance === 'urgent' || item.significance === 'attention'
              ? item.significance
              : 'normal';
          return {
            region: String(item.region || '影像区域'),
            observation: String(item.observation || ''),
            significance: sig,
          };
        })
      : [],
    impression: String(obj.impression || '已完成本地影像解析，请结合临床复核。'),
    differentials: Array.isArray(obj.differentials)
      ? obj.differentials.map((d) => {
          const item = (d ?? {}) as Record<string, unknown>;
          const prob =
            item.probability === '高' || item.probability === '低' ? item.probability : '中';
          return {
            condition: String(item.condition || '待明确诊断'),
            probability: prob,
            rationale: String(item.rationale || ''),
          };
        })
      : [],
    recommendedWorkup: Array.isArray(obj.recommendedWorkup)
      ? obj.recommendedWorkup.map(String)
      : [],
    soapSummary: {
      subjective: String(soap.subjective || '结合患者主诉及现病史。'),
      objective: String(soap.objective || '详见影像学分区域所见。'),
      assessment: String(soap.assessment || String(obj.impression || '')),
      plan: String(soap.plan || '建议结合检验及进一步专科检查综合评估。'),
    },
    clinicalCaveat: String(
      obj.clinicalCaveat || '以上结果由模型辅助生成，所有临床诊断须经执业医师核准。',
    ),
  };
}

export function ImagingWorkbench({
  modelVariant,
  onChangeVariant,
  inferenceEngine,
  onChangeEngine,
  llamaConfig,
  onOpenEngineSettings,
  onSnapshotChange,
}: ImagingWorkbenchProps) {
  const [selectedCase, setSelectedCase] = useState<ImagingCase>(IMAGING_CASES[0]);
  const [customImage, setCustomImage] = useState<{
    dataUrl: string;
    mimeType: string;
    fileName: string;
  } | null>(null);
  const [imageLoadFailed, setImageLoadFailed] = useState(false);

  const [clinicalHistory, setClinicalHistory] = useState(IMAGING_CASES[0].clinicalHistory);
  const [question, setQuestion] = useState(IMAGING_CASES[0].defaultQuestion);

  // PACS Viewer optical controls
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [zoom, setZoom] = useState(1);
  const [inverted, setInverted] = useState(false);
  const [showRoi, setShowRoi] = useState(true);

  // Inference state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImagingAnalysisReport | null>(null);
  const [metaInfo, setMetaInfo] = useState<{ modelProfile: string; latencyMs: number } | null>(null);
  const [reportTab, setReportTab] = useState<'structured' | 'soap'>('structured');
  const [copiedSoap, setCopiedSoap] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSelectCase = (c: ImagingCase) => {
    setSelectedCase(c);
    setCustomImage(null);
    setImageLoadFailed(false);
    setClinicalHistory(c.clinicalHistory);
    setQuestion(c.defaultQuestion);
    setReport(null);
    setError(null);
    setMetaInfo(null);
    resetViewerControls();
    onSnapshotChange({ caseTitle: c.title, modelProfile: modelVariant, analysis: null });
  };

  const resetViewerControls = () => {
    setBrightness(100);
    setContrast(100);
    setZoom(1);
    setInverted(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('仅支持常见医学影像图片格式（PNG / JPG / WebP）。');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setCustomImage({
        dataUrl,
        mimeType: file.type,
        fileName: file.name,
      });
      setImageLoadFailed(false);
      setClinicalHistory('');
      setQuestion('请系统分析该医学影像的关键解剖特征与异常所见，给出鉴别诊断及进一步检查建议。');
      setReport(null);
      setError(null);
      setShowRoi(false);
      resetViewerControls();
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRunAnalysis = async () => {
    if (!question.trim()) {
      setError('请输入临床读片问题后再运行分析。');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      let analysisData: ImagingAnalysisReport;
      let modelProfile: string;
      let latencyMs: number;

      if (inferenceEngine === 'llama-browser') {
        const llamaRes = await runLlamaImageAnalysis({
          baseUrl: llamaConfig.baseUrl,
          modelName: llamaConfig.modelName,
          imageUrl: customImage ? undefined : selectedCase.imageUrl,
          customImageBase64: customImage?.dataUrl,
          customImageMimeType: customImage?.mimeType,
          modalityContext: customImage
            ? `用户上传医学影像 · ${customImage.fileName}`
            : `${selectedCase.modality} · ${selectedCase.title}`,
          clinicalHistory,
          question,
          modelVariant,
        });
        analysisData = normalizeImagingReport(llamaRes.analysis);
        modelProfile = llamaRes.modelProfile;
        latencyMs = llamaRes.latencyMs;
      } else {
        const payload = customImage
          ? {
              customImageBase64: customImage.dataUrl,
              customImageMimeType: customImage.mimeType,
              clinicalHistory,
              question,
              modelVariant,
              inferenceEngine,
              llamaModelName: llamaConfig.modelName,
            }
          : {
              caseId: selectedCase.id,
              clinicalHistory,
              question,
              modelVariant,
              inferenceEngine,
              llamaModelName: llamaConfig.modelName,
            };

        const res = await fetch('/api/medgemma/analyze-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || '影像分析请求失败，请稍后重试。');
        }
        analysisData = normalizeImagingReport(data.analysis);
        modelProfile = data.modelProfile;
        latencyMs = data.latencyMs;
      }

      setReport(analysisData);
      setMetaInfo({ modelProfile, latencyMs });
      onSnapshotChange({
        caseTitle: customImage ? customImage.fileName : selectedCase.title,
        modelProfile,
        analysis: analysisData,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '无法连接分析服务，请检查网络或配置。');
    } finally {
      setLoading(false);
    }
  };

  const handleCopySoap = async () => {
    if (!report) return;
    const text = [
      `S (主诉与病史): ${report.soapSummary.subjective}`,
      `O (影像客观所见): ${report.soapSummary.objective}`,
      `A (临床评估): ${report.soapSummary.assessment}`,
      `P (诊疗计划): ${report.soapSummary.plan}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSoap(true);
      setTimeout(() => setCopiedSoap(false), 1800);
    } catch {
      // Clipboard may be restricted in headless mode
    }
  };

  const significanceMeta = (sig: 'normal' | 'attention' | 'urgent') => {
    if (sig === 'urgent') return { label: '高度关注', cls: 'text-red-700 font-semibold' };
    if (sig === 'attention') return { label: '异常提示', cls: 'text-amber-700 font-semibold' };
    return { label: '大致正常', cls: 'text-emerald-700 font-medium' };
  };

  const activeImageSrc = customImage ? customImage.dataUrl : selectedCase.imageUrl;

  return (
    <section aria-label="多模态医学影像工作台" className="space-y-6">
      {/* Workspace context & controls row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            多模态医学影像读片工作台
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            支持放射科胸片、皮肤镜、眼底彩照与 H&amp;E 组织病理切片的多模态结构化分析与 SOAP 病历生成。
          </p>
        </div>

        {/* Inference Engine & Model Variant Controls */}
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="推理算力来源切换"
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
            aria-label="模型推理规格选择"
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

      {/* Case modality selector strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="预设临床影像案例" className="flex flex-wrap items-center gap-2">
          {IMAGING_CASES.map((c) => {
            const isSelected = !customImage && selectedCase.id === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleSelectCase(c)}
                className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {c.modality}
              </button>
            );
          })}
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
            id="medical-image-upload"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <span>{customImage ? `已上传: ${customImage.fileName}` : '上传本地影像'}</span>
          </button>
        </div>
      </div>

      {/* Main Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Calibrated Medical Image Viewer + Clinical Prompt */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Case metadata bar (clean unboxed text) */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {customImage ? `自定义影像 · ${customImage.fileName}` : selectedCase.title}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>{customImage ? '用户本地上传' : selectedCase.department}</span>
                <span aria-hidden="true">·</span>
                <span>{customImage ? '请补充患者病史以提升准确率' : selectedCase.patientSummary}</span>
              </div>
            </div>

            {!customImage && (
              <button
                type="button"
                onClick={() => setShowRoi((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                {showRoi ? (
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{showRoi ? '隐藏关注区' : '显示关注区'}</span>
              </button>
            )}
          </div>

          {/* Calibrated PACS Darkroom Viewport */}
          <div
            data-testid="pacs-viewport"
            className="relative bg-[#090D14] aspect-[4/3] lg:max-h-[430px] w-full overflow-hidden flex items-center justify-center select-none"
          >
            {!imageLoadFailed ? (
              <div
                className="relative w-full h-full flex items-center justify-center transition-transform duration-150"
                style={{ transform: `scale(${zoom})` }}
              >
                <img
                  src={activeImageSrc}
                  alt={customImage ? customImage.fileName : selectedCase.title}
                  referrerPolicy="no-referrer"
                  onError={() => setImageLoadFailed(true)}
                  className="w-full h-full object-contain"
                  style={{
                    filter: `brightness(${brightness}%) contrast(${contrast}%) ${
                      inverted ? 'invert(100%)' : ''
                    }`,
                  }}
                />

                {/* Optional anatomical ROI overlay */}
                {!customImage && showRoi && (
                  <div
                    aria-label={selectedCase.roiHint.label}
                    className="pointer-events-none absolute border border-teal-400/90 bg-teal-400/10 rounded-sm"
                    style={{
                      left: `${selectedCase.roiHint.xPct}%`,
                      top: `${selectedCase.roiHint.yPct}%`,
                      width: `${selectedCase.roiHint.wPct}%`,
                      height: `${selectedCase.roiHint.hPct}%`,
                    }}
                  >
                    <span className="absolute -top-6 left-0 px-2 py-0.5 text-[11px] font-mono bg-[#090D14]/85 text-teal-200 border border-teal-500/40 whitespace-nowrap">
                      {selectedCase.roiHint.label}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center text-slate-400 p-8 text-center">
                <ImageIcon className="w-10 h-10 mb-3 text-slate-500" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-300">影像加载失败</p>
                <p className="text-xs text-slate-500 mt-1">请切换其他临床案例或重新上传本地图像文件</p>
              </div>
            )}

            {/* Optical telemetry corner readout */}
            <div className="pointer-events-none absolute bottom-3 left-3 px-2.5 py-1 bg-[#090D14]/80 text-[11px] font-mono tabular-nums text-slate-300 rounded">
              ZOOM {zoom.toFixed(1)}x · W/L {contrast}%/{brightness}%{inverted ? ' · INV' : ''}
            </div>
          </div>

          {/* Optical Viewer Controls Ribbon */}
          <div className="px-5 py-3 bg-slate-50 border-y border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span className="whitespace-nowrap">亮度</span>
                <input
                  type="range"
                  min={50}
                  max={160}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  aria-label="影像亮度调节"
                  className="w-20 accent-teal-700"
                />
                <span className="font-mono tabular-nums w-9 text-right text-slate-700">
                  {brightness}%
                </span>
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span className="whitespace-nowrap">对比度</span>
                <input
                  type="range"
                  min={60}
                  max={180}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  aria-label="影像对比度调节"
                  className="w-20 accent-teal-700"
                />
                <span className="font-mono tabular-nums w-9 text-right text-slate-700">
                  {contrast}%
                </span>
              </label>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
                aria-label="缩小影像"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-md transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.25).toFixed(2))))}
                aria-label="放大影像"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-md transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setInverted((v) => !v)}
                aria-pressed={inverted}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                  inverted
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                反色
              </button>
              <button
                type="button"
                onClick={resetViewerControls}
                aria-label="重置影像显示参数"
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-md transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Clinical History & Prompt Form */}
          <div className="p-5 space-y-4">
            <div>
              <label htmlFor="imaging-history" className="block text-xs font-semibold text-slate-700 mb-1.5">
                患者病史与检查摘要
              </label>
              <textarea
                id="imaging-history"
                rows={2}
                value={clinicalHistory}
                onChange={(e) => setClinicalHistory(e.target.value)}
                placeholder="输入年龄、主诉、化验结果或既往史..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700 transition-colors"
              />
            </div>

            <div>
              <label htmlFor="imaging-question" className="block text-xs font-semibold text-slate-700 mb-1.5">
                读片问题与分析指令
              </label>
              <textarea
                id="imaging-question"
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="例如：请评估肺野实变区域及心影形态，并给出鉴别诊断..."
                className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700 transition-colors"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500">
                实时调用服务端多模态推理接口 · 遵循结构化临床 JSON 输出规范
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleRunAnalysis}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{loading ? '正在执行多模态读片...' : '运行影像分析'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Structured Clinical Report */}
        <div className="lg:col-span-5 lg:sticky lg:top-20 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">结构化临床读片报告</h2>
              {metaInfo ? (
                <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                  <span>{metaInfo.modelProfile}</span>
                  <span aria-hidden="true">·</span>
                  <span>{(metaInfo.latencyMs / 1000).toFixed(2)}s</span>
                </div>
              ) : (
                <p className="mt-0.5 text-xs text-slate-500">
                  点击左侧「运行影像分析」生成完整报告与 SOAP 摘要
                </p>
              )}
            </div>

            {report && (
              <div
                role="tablist"
                aria-label="报告视图切换"
                className="inline-flex p-0.5 bg-slate-100 rounded-md border border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={reportTab === 'structured'}
                  onClick={() => setReportTab('structured')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    reportTab === 'structured'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  影像报告
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={reportTab === 'soap'}
                  onClick={() => setReportTab('soap')}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    reportTab === 'soap'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  SOAP 病历
                </button>
              </div>
            )}
          </div>

          <div className="p-5">
            {error && (
              <div
                role="alert"
                className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 space-y-2"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
                  <p className="leading-relaxed">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={handleRunAnalysis}
                  className="text-xs font-semibold text-red-800 underline underline-offset-2 hover:text-red-900"
                >
                  重新尝试分析
                </button>
              </div>
            )}

            {loading && (
              <div className="space-y-4" aria-live="polite" aria-busy="true">
                <div className="h-4 w-32 bg-slate-200 rounded animate-pulse" />
                <div className="h-20 w-full bg-slate-100 rounded-lg animate-pulse" />
                <div className="h-4 w-28 bg-slate-200 rounded animate-pulse" />
                <div className="space-y-2.5">
                  <div className="h-12 w-full bg-slate-100 rounded-lg animate-pulse" />
                  <div className="h-12 w-full bg-slate-100 rounded-lg animate-pulse" />
                  <div className="h-12 w-full bg-slate-100 rounded-lg animate-pulse" />
                </div>
              </div>
            )}

            {!loading && !error && !report && (
              <div className="space-y-5">
                {!customImage && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-500 mb-2.5">
                      当前案例教学关注要点
                    </h3>
                    <ul className="space-y-2 text-sm text-slate-700">
                      {selectedCase.keyVisualMarkers.map((marker, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="font-mono text-xs text-teal-700 mt-0.5 tabular-nums">
                            0{idx + 1}.
                          </span>
                          <span>{marker}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-4 border-t border-slate-200">
                  <p className="text-sm text-slate-600 leading-relaxed">
                    点击左侧「运行影像分析」后，模型将结合图像视觉特征与患者病史，输出分区域影像学所见、鉴别诊断概率排序、下一步检查路径及标准 SOAP 病历记录。
                  </p>
                </div>
              </div>
            )}

            {!loading && report && reportTab === 'structured' && (
              <div className="space-y-6">
                {/* Primary Impression */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                  <h3 className="text-xs font-semibold text-teal-800 mb-1.5">核心诊断印象 (Impression)</h3>
                  <p className="text-sm text-slate-900 leading-relaxed font-medium">
                    {report.impression}
                  </p>
                </div>

                {/* Regional Findings */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-3">分区域影像学所见</h3>
                  <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                    {report.findings.map((f, i) => {
                      const sig = significanceMeta(f.significance);
                      return (
                        <div key={i} className="py-3 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900">{f.region}</span>
                            <span className={sig.cls}>{sig.label}</span>
                          </div>
                          <p className="text-sm text-slate-600 leading-relaxed">{f.observation}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Differentials */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-3">鉴别诊断评估</h3>
                  <div className="space-y-3">
                    {report.differentials.map((d, i) => (
                      <div key={i} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {i + 1}. {d.condition}
                          </span>
                          <span className="text-xs font-mono text-slate-600 whitespace-nowrap">
                            可能性：{d.probability}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                          {d.rationale}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Recommended Workup */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2.5">建议进一步检查与随访</h3>
                  <ol className="space-y-1.5 text-sm text-slate-700 list-decimal list-inside">
                    {report.recommendedWorkup.map((item, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {item}
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Clinical Caveat */}
                <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
                  复核提示：{report.clinicalCaveat}
                </div>
              </div>
            )}

            {!loading && report && reportTab === 'soap' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">标准化 SOAP 病程记录草稿</span>
                  <button
                    type="button"
                    onClick={handleCopySoap}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                  >
                    {copiedSoap ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{copiedSoap ? '已复制' : '复制 SOAP'}</span>
                  </button>
                </div>

                <dl className="divide-y divide-slate-200 border-t border-b border-slate-200 text-sm">
                  <div className="py-3">
                    <dt className="text-xs font-mono font-semibold text-teal-800 mb-1">S · Subjective（主诉与病史）</dt>
                    <dd className="text-slate-700 leading-relaxed">{report.soapSummary.subjective}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs font-mono font-semibold text-teal-800 mb-1">O · Objective（影像客观所见）</dt>
                    <dd className="text-slate-700 leading-relaxed">{report.soapSummary.objective}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs font-mono font-semibold text-teal-800 mb-1">A · Assessment（临床评估）</dt>
                    <dd className="text-slate-700 leading-relaxed">{report.soapSummary.assessment}</dd>
                  </div>
                  <div className="py-3">
                    <dt className="text-xs font-mono font-semibold text-teal-800 mb-1">P · Plan（处置与检查计划）</dt>
                    <dd className="text-slate-700 leading-relaxed">{report.soapSummary.plan}</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
