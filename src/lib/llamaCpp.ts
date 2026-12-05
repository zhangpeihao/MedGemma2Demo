import { CLINICAL_GUIDELINES, type ClinicalGuideline } from './clinicalData';
import {
  executeDrugInteractionCheck,
  executeFhirQuery,
  executeGuidelineSearch,
  executeMedCalcTool,
} from './clinicalTools';
import type { MedCalcResult } from './medCalc';

export type InferenceEngine = 'cloud-api' | 'llama-browser' | 'llama-server-env';

export interface LlamaCppConfig {
  baseUrl: string;
  modelName: string;
}

export interface LlamaHealthResult {
  reachable: boolean;
  statusText: string;
  models: string[];
  error?: string;
}

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
]);

export function validateLlamaEndpointUrl(rawUrl: string): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: '请输入 llama-server 服务地址（例如 http://127.0.0.1:8080）。' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: '服务地址格式无效，请使用完整的 http:// 或 https:// 地址。' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅允许使用 http:// 或 https:// 协议连接 llama-server。' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '服务地址不应包含内嵌用户名或密码。' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(hostname) || hostname.startsWith('169.254.')) {
    return { ok: false, error: '该地址属于受限元数据网段，禁止作为模型推理端点。' };
  }

  const normalizedUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
  return { ok: true, normalizedUrl };
}

export function stripReasoningTags(rawText: string): string {
  return rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function extractJsonFromModelText<T = Record<string, unknown>>(rawText: string): T {
  const cleaned = stripReasoningTags(rawText);
  const fencedMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : cleaned;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('本地模型返回内容未能解析为有效 JSON 结构，请确认模型支持 JSON 输出或更换更大参数规格。');
  }
}

export function buildLlamaServerCommand(options: {
  variant: '26B-MoE' | '4B-E4B';
  port?: number;
  host?: string;
  ctxSize?: number;
}): string {
  const port = options.port ?? 8080;
  const host = options.host ?? '127.0.0.1';
  const ctxSize = options.ctxSize ?? (options.variant === '26B-MoE' ? 32768 : 16384);
  // File names follow the official ggml-org GGUF releases:
  //   ggml-org/medgemma-2-26B-A4B-it-GGUF
  //   ggml-org/medgemma-2-E4B-it-GGUF
  const modelFile =
    options.variant === '26B-MoE'
      ? './models/medgemma-2-26B-A4B-it-Q4_K_M.gguf'
      : './models/medgemma-2-E4B-it-Q4_K_M.gguf';
  const mmprojFile =
    options.variant === '26B-MoE'
      ? './models/mmproj-medgemma-2-26B-A4B-it-Q8_0.gguf'
      : './models/mmproj-medgemma-2-E4B-it-Q8_0.gguf';

  return [
    'llama-server \\',
    `  -m ${modelFile} \\`,
    `  --mmproj ${mmprojFile} \\`,
    `  --host ${host} --port ${port} \\`,
    `  --ctx-size ${ctxSize} \\`,
    '  --jinja -ngl 99',
  ].join('\n');
}

export interface OpenAiToolSchema {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export function buildLlamaAgentTools(): OpenAiToolSchema[] {
  return [
    {
      type: 'function',
      function: {
        name: 'query_fhir_patient',
        description: '查询指定患者的 HL7 FHIR 电子病历资源，包括检验指标趋势、生命体征、当前医嘱用药与诊断列表。',
        parameters: {
          type: 'object',
          properties: {
            patientId: { type: 'string', description: '患者 FHIR ID，例如 pt-ckd-af-01 或 pt-dm-acs-02' },
            resourceType: {
              type: 'string',
              enum: ['all', 'observations', 'medications', 'conditions'],
              description: '要查询的资源类型',
            },
          },
          required: ['patientId', 'resourceType'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'run_med_calc',
        description: '运行验证过的临床医学评分与生理计算公式（egfr_ckd_epi_2021、cha2ds2_vasc、curb65、wells_pe、anion_gap）。',
        parameters: {
          type: 'object',
          properties: {
            formula: { type: 'string', description: '公式名称' },
            creatinineMgDl: { type: 'number' },
            age: { type: 'number' },
            sex: { type: 'string' },
            chf: { type: 'boolean' },
            hypertension: { type: 'boolean' },
            strokeTia: { type: 'boolean' },
            vascularDisease: { type: 'boolean' },
            diabetes: { type: 'boolean' },
            confusion: { type: 'boolean' },
            bunMmolL: { type: 'number' },
            respRate: { type: 'number' },
            sbp: { type: 'number' },
            dbp: { type: 'number' },
            dvtSigns: { type: 'boolean' },
            peMostLikely: { type: 'boolean' },
            heartRateOver100: { type: 'boolean' },
            immobilizationOrSurgery: { type: 'boolean' },
            priorDvtPe: { type: 'boolean' },
            hemoptysis: { type: 'boolean' },
            malignancy: { type: 'boolean' },
            sodium: { type: 'number' },
            chloride: { type: 'number' },
            bicarbonate: { type: 'number' },
            albuminGdL: { type: 'number' },
          },
          required: ['formula'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'check_drug_interactions',
        description: '核查药物-药物相互作用、肾功能剂量调整与对比剂安全警示。',
        parameters: {
          type: 'object',
          properties: {
            medications: { type: 'array', items: { type: 'string' } },
            eGFR: { type: 'number' },
          },
          required: ['medications'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'search_clinical_guidelines',
        description: '检索权威临床实践指南原文片段以获得内联引用编号 [1]–[5]。',
        parameters: {
          type: 'object',
          properties: {
            topic: { type: 'string' },
          },
          required: ['topic'],
        },
      },
    },
  ];
}

export function buildLlamaImagePrompt(params: {
  modalityContext: string;
  clinicalHistory: string;
  question: string;
  modelVariant: string;
}): string {
  const modeHint =
    params.modelVariant === '4B-E4B'
      ? '请保持结论简明紧凑，适合端侧快速初筛。'
      : '请提供系统分区域描述、鉴别诊断逻辑和结构化 SOAP 病历摘要。';

  return `你是一位严谨的临床多模态医学影像辅助分析专家。${modeHint}
影像模态：${params.modalityContext}
患者病史：${params.clinicalHistory.trim() || '未提供额外病史'}
临床问题：${params.question.trim()}

请严格返回一个合法 JSON 对象（不要输出多余解释文字），JSON 字段结构必须完全如下：
{
  "findings": [
    { "region": "解剖部位", "observation": "客观影像学表现", "significance": "normal | attention | urgent" }
  ],
  "impression": "核心影像学综合印象",
  "differentials": [
    { "condition": "鉴别诊断名称", "probability": "高 | 中 | 低", "rationale": "支持或排除依据" }
  ],
  "recommendedWorkup": ["建议进一步检查1", "建议进一步检查2"],
  "soapSummary": {
    "subjective": "主诉与病史",
    "objective": "影像客观所见",
    "assessment": "临床评估",
    "plan": "诊疗计划"
  },
  "clinicalCaveat": "读片局限性与执业医师复核提示"
}`;
}

export function buildLlamaImagePayload(params: {
  model: string;
  mimeType: string;
  base64Data: string;
  promptText: string;
}) {
  const cleanBase64 = params.base64Data.replace(/^data:[^;]+;base64,/, '');
  return {
    model: params.model || 'local-model',
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image_url',
            image_url: {
              url: `data:${params.mimeType};base64,${cleanBase64}`,
            },
          },
          {
            type: 'text',
            text: params.promptText,
          },
        ],
      },
    ],
    temperature: 0.2,
    max_tokens: 2048,
  };
}

export async function probeLlamaServer(baseUrl: string): Promise<LlamaHealthResult> {
  const check = validateLlamaEndpointUrl(baseUrl);
  if (!check.ok) {
    return { reachable: false, statusText: '地址无效', models: [], error: check.error };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    let statusText = '已连接';
    try {
      const healthRes = await fetch(`${check.normalizedUrl}/health`, { signal: controller.signal });
      if (healthRes.ok) {
        const healthJson = await healthRes.json().catch(() => null);
        if (healthJson && typeof healthJson.status === 'string') {
          statusText = healthJson.status === 'ok' ? '服务就绪 (ok)' : `状态: ${healthJson.status}`;
        }
      }
    } catch {
      // Some OpenAI-compatible wrappers only expose /v1/models
    }

    const modelsRes = await fetch(`${check.normalizedUrl}/v1/models`, { signal: controller.signal });
    if (!modelsRes.ok) {
      throw new Error(`HTTP ${modelsRes.status}：无法读取 /v1/models 模型列表`);
    }
    const modelsJson = (await modelsRes.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ name?: string; model?: string }>;
    };

    const models: string[] = [];
    if (Array.isArray(modelsJson.data)) {
      for (const item of modelsJson.data) {
        if (item.id) models.push(item.id);
      }
    } else if (Array.isArray(modelsJson.models)) {
      for (const item of modelsJson.models) {
        if (item.name) models.push(item.name);
        else if (item.model) models.push(item.model);
      }
    }

    return {
      reachable: true,
      statusText,
      models,
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const isAbort = raw.includes('AbortError') || raw.includes('aborted');
    return {
      reachable: false,
      statusText: '未连接',
      models: [],
      error: isAbort
        ? '连接超时（5秒）：请确认本机 llama-server 已启动并监听对应端口。'
        : `无法连接本地 llama-server（${raw}）。若在 HTTPS 页面访问本机 HTTP 服务，请确保浏览器允许访问 127.0.0.1 且启动了 llama-server。`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchImageUrlAsBase64(imageUrl: string): Promise<{ base64: string; mimeType: string }> {
  const res = await fetch(imageUrl);
  if (!res.ok) {
    throw new Error('无法读取预设影像文件以发送至本地 llama.cpp 服务。');
  }
  const blob = await res.blob();
  const mimeType = blob.type || 'image/jpeg';
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取影像二进制数据失败'));
    reader.readAsDataURL(blob);
  });
  return {
    base64: dataUrl.replace(/^data:[^;]+;base64,/, ''),
    mimeType,
  };
}

export async function runLlamaImageAnalysis(params: {
  baseUrl: string;
  modelName: string;
  imageUrl?: string;
  customImageBase64?: string;
  customImageMimeType?: string;
  modalityContext: string;
  clinicalHistory: string;
  question: string;
  modelVariant: string;
}) {
  const startTime = Date.now();
  const urlCheck = validateLlamaEndpointUrl(params.baseUrl);
  if (!urlCheck.ok) throw new Error(urlCheck.error);

  let base64Data = '';
  let mimeType = 'image/jpeg';

  if (params.customImageBase64 && params.customImageMimeType) {
    base64Data = params.customImageBase64;
    mimeType = params.customImageMimeType;
  } else if (params.imageUrl) {
    const loaded = await fetchImageUrlAsBase64(params.imageUrl);
    base64Data = loaded.base64;
    mimeType = loaded.mimeType;
  } else {
    throw new Error('缺少可分析的影像输入。');
  }

  const promptText = buildLlamaImagePrompt({
    modalityContext: params.modalityContext,
    clinicalHistory: params.clinicalHistory,
    question: params.question,
    modelVariant: params.modelVariant,
  });

  const payload = buildLlamaImagePayload({
    model: params.modelName,
    mimeType,
    base64Data,
    promptText,
  });

  const res = await fetch(`${urlCheck.normalizedUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `llama.cpp 影像推理失败 (HTTP ${res.status})：${errText.slice(0, 200) || '请检查是否已通过 --mmproj 加载多模态视觉投影权重'}`,
    );
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  if (!content.trim()) {
    throw new Error('llama-server 未返回有效推理内容。');
  }

  const analysis = extractJsonFromModelText(content);
  return {
    analysis,
    modelProfile: `llama.cpp · ${data.model || params.modelName || 'local-model'}`,
    latencyMs: Date.now() - startTime,
  };
}

interface LlamaChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
}

export async function runLlamaAgentWorkflow(params: {
  baseUrl: string;
  modelName: string;
  patientId: string;
  prompt: string;
}) {
  const startTime = Date.now();
  const urlCheck = validateLlamaEndpointUrl(params.baseUrl);
  if (!urlCheck.ok) throw new Error(urlCheck.error);

  const systemPrompt = `你是一个运行在本地 llama.cpp 上的 MedGemma 2 智能体临床辅助系统。
工作原则：
1. 必须先调用 query_fhir_patient 检索最新 HL7 FHIR 数据，调用 run_med_calc 执行确定性临床评分，调用 check_drug_interactions 核查药物相互作用与肾功能剂量，并调用 search_clinical_guidelines 检索权威指南依据。
2. 最终回复请使用结构化专业中文（包含：核心风险结论、量化评估结果、用药与处置建议），引用指南时使用 [1]–[5] 方括号标注。
3. 末尾附简明科研免责提示。`;

  const messages: LlamaChatMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: `当前患者 FHIR ID: ${params.patientId}\n临床任务：${params.prompt.trim()}` },
  ];

  const tools = buildLlamaAgentTools();
  const toolTrace: Array<{
    step: number;
    toolName: string;
    args: Record<string, unknown>;
    summary: string;
    result: unknown;
    durationMs: number;
  }> = [];
  const retrievedGuidelines = new Map<number, ClinicalGuideline>();

  let finalAnswer = '';
  let resolvedModel = params.modelName || 'local-model';
  const maxRounds = 4;

  for (let round = 0; round < maxRounds; round++) {
    const res = await fetch(`${urlCheck.normalizedUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: params.modelName || 'local-model',
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2,
        max_tokens: 2048,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `llama.cpp 智能体推理失败 (HTTP ${res.status})：${errText.slice(0, 200) || '请确认启动 llama-server 时已启用 --jinja 参数以支持工具调用'}`,
      );
    }

    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id?: string;
            type?: 'function';
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>;
    };

    if (data.model) resolvedModel = data.model;
    const msg = data.choices?.[0]?.message;
    const calls = msg?.tool_calls;

    if (!calls || calls.length === 0) {
      finalAnswer = stripReasoningTags(msg?.content ?? '');
      break;
    }

    messages.push({
      role: 'assistant',
      content: msg?.content ?? null,
      tool_calls: calls.map((c, idx) => ({
        id: c.id || `call_${round}_${idx}`,
        type: 'function',
        function: {
          name: c.function?.name || 'unknown_tool',
          arguments: c.function?.arguments || '{}',
        },
      })),
    });

    for (let i = 0; i < calls.length; i++) {
      const call = calls[i];
      const toolStart = Date.now();
      const toolName = call.function?.name || 'unknown_tool';
      const callId = call.id || `call_${round}_${i}`;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function?.arguments || '{}');
      } catch {
        args = {};
      }

      let result: unknown;
      let summary = '';
      try {
        if (toolName === 'query_fhir_patient') {
          const pid = typeof args.patientId === 'string' ? args.patientId : params.patientId;
          const rType = (args.resourceType as 'all' | 'observations' | 'medications' | 'conditions') || 'all';
          result = executeFhirQuery(pid, rType);
          summary = `读取患者 ${pid} 的 FHIR ${rType} 资源`;
        } else if (toolName === 'run_med_calc') {
          const calc = executeMedCalcTool(String(args.formula || 'egfr_ckd_epi_2021'), args);
          result = calc;
          summary = `${calc.formulaName} = ${calc.value} ${calc.unit} (${calc.stageOrCategory})`;
        } else if (toolName === 'check_drug_interactions') {
          const meds = Array.isArray(args.medications) ? args.medications.map(String) : [];
          const egfrVal = typeof args.eGFR === 'number' ? args.eGFR : undefined;
          const check = executeDrugInteractionCheck(meds, egfrVal);
          result = check;
          summary = `核查 ${meds.length} 种药物，检出 ${check.alerts.length} 条临床警示`;
        } else if (toolName === 'search_clinical_guidelines') {
          const guidelines = executeGuidelineSearch(String(args.topic || ''));
          guidelines.forEach((g) => retrievedGuidelines.set(g.citationNumber, g));
          result = guidelines;
          summary = `命中 ${guidelines.length} 条权威指南引用 (${guidelines.map((g) => `[${g.citationNumber}]`).join(' ')})`;
        } else {
          result = { error: `未知工具: ${toolName}` };
          summary = `未知工具 ${toolName}`;
        }
      } catch (toolErr) {
        result = { error: toolErr instanceof Error ? toolErr.message : String(toolErr) };
        summary = '工具执行异常';
      }

      toolTrace.push({
        step: toolTrace.length + 1,
        toolName,
        args,
        summary,
        result,
        durationMs: Math.max(1, Date.now() - toolStart),
      });

      messages.push({
        role: 'tool',
        tool_call_id: callId,
        name: toolName,
        content: JSON.stringify(result),
      });
    }
  }

  if (!finalAnswer) {
    const synthRes = await fetch(`${urlCheck.normalizedUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: params.modelName || 'local-model',
        messages,
        temperature: 0.2,
        max_tokens: 2048,
      }),
    });
    if (synthRes.ok) {
      const synthData = (await synthRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      finalAnswer = stripReasoningTags(synthData.choices?.[0]?.message?.content ?? '');
    }
  }

  const citedNumbers = new Set<number>(Array.from(retrievedGuidelines.keys()));
  for (const m of finalAnswer.matchAll(/\[(\d+)\]/g)) {
    const num = Number(m[1]);
    if (CLINICAL_GUIDELINES.some((g) => g.citationNumber === num)) {
      citedNumbers.add(num);
    }
  }

  return {
    answer: finalAnswer || '本地模型已完成工具执行，但未返回总结文本。',
    toolTrace,
    citedGuidelines: CLINICAL_GUIDELINES.filter((g) => citedNumbers.has(g.citationNumber)),
    modelProfile: `llama.cpp · ${resolvedModel}`,
    latencyMs: Date.now() - startTime,
  };
}

export async function runLlamaCalcInterpretation(params: {
  baseUrl: string;
  modelName: string;
  calcResult: MedCalcResult;
  clinicalContext?: string;
}) {
  const startTime = Date.now();
  const urlCheck = validateLlamaEndpointUrl(params.baseUrl);
  if (!urlCheck.ok) throw new Error(urlCheck.error);

  const res = await fetch(`${urlCheck.normalizedUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.modelName || 'local-model',
      messages: [
        {
          role: 'user',
          content: `请以严谨临床医师辅助视角，针对以下 Med-Calc 确定性公式计算结果撰写一段简明临床解读（不超过 220 字，分 3 点列出：关键风险含义、优先核查指标、后续处置建议）：
公式：${params.calcResult.formulaName}
结果：${params.calcResult.value} ${params.calcResult.unit}（${params.calcResult.stageOrCategory}）
基础说明：${params.calcResult.interpretation}
补充临床背景：${params.clinicalContext?.trim() || '无额外补充背景'}`,
        },
      ],
      temperature: 0.2,
      max_tokens: 768,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`llama.cpp 解读请求失败 (HTTP ${res.status})：${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
  };

  return {
    interpretation: stripReasoningTags(data.choices?.[0]?.message?.content ?? ''),
    modelProfile: `llama.cpp · ${data.model || params.modelName || 'local-model'}`,
    latencyMs: Date.now() - startTime,
  };
}
