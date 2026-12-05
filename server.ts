import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';
import { CLINICAL_GUIDELINES, IMAGING_CASES, type ClinicalGuideline } from './src/lib/clinicalData';
import {
  executeDrugInteractionCheck,
  executeFhirQuery,
  executeGuidelineSearch,
  executeMedCalcTool,
} from './src/lib/clinicalTools';
import {
  probeLlamaServer,
  runLlamaAgentWorkflow,
  runLlamaCalcInterpretation,
  runLlamaImageAnalysis,
  validateLlamaEndpointUrl,
} from './src/lib/llamaCpp';
import type { MedCalcResult } from './src/lib/medCalc';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

function getServerLlamaConfig(): { configured: boolean; baseUrl: string; modelName: string } {
  const rawUrl = (process.env.LLAMA_CPP_BASE_URL || '').trim();
  if (!rawUrl) {
    return { configured: false, baseUrl: '', modelName: '' };
  }
  const validated = validateLlamaEndpointUrl(rawUrl);
  if (!validated.ok) {
    return { configured: false, baseUrl: '', modelName: '' };
  }
  return {
    configured: true,
    baseUrl: validated.normalizedUrl,
    modelName: (process.env.LLAMA_CPP_MODEL || 'medgemma-2').trim(),
  };
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('服务端未配置 GEMINI_API_KEY，请在 AI Studio 的 Settings > Secrets 面板中检查密钥配置。');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getThinkingLevel(modelVariant?: string): ThinkingLevel {
  return modelVariant === '4B-E4B' ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM;
}

function isTransientUpstreamError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err);
  return (
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('504') ||
    raw.includes('DEADLINE_EXCEEDED') ||
    raw.includes('UPSTREAM_TIMEOUT')
  );
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('UPSTREAM_TIMEOUT')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
) {
  try {
    return await withTimeout(ai.models.generateContent(params), 18000);
  } catch (err) {
    // On transient 503 high-demand or timeout, fail over swiftly to gemini-3.1-flash-lite
    if (isTransientUpstreamError(err) && params.model === PRIMARY_MODEL) {
      const fallbackConfig = params.config ? { ...params.config } : undefined;
      if (fallbackConfig && 'thinkingConfig' in fallbackConfig) {
        delete (fallbackConfig as Record<string, unknown>).thinkingConfig;
      }
      return await withTimeout(
        ai.models.generateContent({
          ...params,
          model: FALLBACK_MODEL,
          config: fallbackConfig,
        }),
        25000,
      );
    }
    throw err;
  }
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('GEMINI_API_KEY')) {
    return {
      status: 401,
      message: 'API 密钥无效或未配置，请在 AI Studio 的 Settings > Secrets 面板中检查您的 GEMINI_API_KEY。',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: '当前 API 配额已达上限，请稍后重试或在 Settings > Secrets 中检查计费状态。',
    };
  }
  if (isTransientUpstreamError(err)) {
    return {
      status: 503,
      message: '上游推理服务当前负载较高（503 临时繁忙），请稍候几秒后点击重试。',
    };
  }
  return {
    status: 500,
    message: `临床推理请求失败：${raw}`,
  };
}

const agentFunctionDeclarations: FunctionDeclaration[] = [
  {
    name: 'query_fhir_patient',
    description: '查询指定患者的 HL7 FHIR 电子病历资源，包括检验指标趋势、生命体征、当前医嘱用药与诊断列表。',
    parameters: {
      type: Type.OBJECT,
      properties: {
        patientId: {
          type: Type.STRING,
          description: '患者 FHIR ID，例如 pt-ckd-af-01 或 pt-dm-acs-02',
        },
        resourceType: {
          type: Type.STRING,
          description: '要查询的资源类型：all、observations、medications 或 conditions',
        },
      },
      required: ['patientId', 'resourceType'],
    },
  },
  {
    name: 'run_med_calc',
    description: '在确定性临床公式引擎中运行验证过的医学评分或生理指标计算（eGFR、CHA2DS2-VASc、CURB-65、Wells PE、Anion Gap）。',
    parameters: {
      type: Type.OBJECT,
      properties: {
        formula: {
          type: Type.STRING,
          description: '公式名称：egfr_ckd_epi_2021、cha2ds2_vasc、curb65、wells_pe 或 anion_gap',
        },
        creatinineMgDl: { type: Type.NUMBER, description: '血肌酐 (mg/dL)，用于 eGFR' },
        age: { type: Type.NUMBER, description: '患者年龄（岁）' },
        sex: { type: Type.STRING, description: '性别：male 或 female' },
        chf: { type: Type.BOOLEAN, description: '心力衰竭史（CHA2DS2-VASc）' },
        hypertension: { type: Type.BOOLEAN, description: '高血压史（CHA2DS2-VASc）' },
        strokeTia: { type: Type.BOOLEAN, description: '卒中/TIA 史（CHA2DS2-VASc）' },
        vascularDisease: { type: Type.BOOLEAN, description: '血管疾病史（CHA2DS2-VASc）' },
        diabetes: { type: Type.BOOLEAN, description: '糖尿病史（CHA2DS2-VASc）' },
        confusion: { type: Type.BOOLEAN, description: '意识障碍（CURB-65）' },
        bunMmolL: { type: Type.NUMBER, description: '血尿素氮 mmol/L（CURB-65）' },
        respRate: { type: Type.NUMBER, description: '呼吸频率 次/分（CURB-65）' },
        sbp: { type: Type.NUMBER, description: '收缩压 mmHg（CURB-65）' },
        dbp: { type: Type.NUMBER, description: '舒张压 mmHg（CURB-65）' },
        dvtSigns: { type: Type.BOOLEAN, description: 'DVT 临床体征（Wells PE）' },
        peMostLikely: { type: Type.BOOLEAN, description: 'PE 为最可能诊断（Wells PE）' },
        heartRateOver100: { type: Type.BOOLEAN, description: '心率 >100 次/分（Wells PE）' },
        immobilizationOrSurgery: { type: Type.BOOLEAN, description: '近4周制动或手术（Wells PE）' },
        priorDvtPe: { type: Type.BOOLEAN, description: '既往 DVT/PE 史（Wells PE）' },
        hemoptysis: { type: Type.BOOLEAN, description: '咯血（Wells PE）' },
        malignancy: { type: Type.BOOLEAN, description: '活动性恶性肿瘤（Wells PE）' },
        sodium: { type: Type.NUMBER, description: '血钠 mEq/L（Anion Gap）' },
        chloride: { type: Type.NUMBER, description: '血氯 mEq/L（Anion Gap）' },
        bicarbonate: { type: Type.NUMBER, description: '碳酸氢根 mEq/L（Anion Gap）' },
        albuminGdL: { type: Type.NUMBER, description: '白蛋白 g/dL（Anion Gap）' },
      },
      required: ['formula'],
    },
  },
  {
    name: 'check_drug_interactions',
    description: '核查药物-药物相互作用、肾功能剂量调整与对比剂安全警示。',
    parameters: {
      type: Type.OBJECT,
      properties: {
        medications: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: '患者当前用药及拟用检查对比剂名称列表',
        },
        eGFR: {
          type: Type.NUMBER,
          description: '可选：患者最新估算肾小球滤过率 (mL/min/1.73m²)',
        },
      },
      required: ['medications'],
    },
  },
  {
    name: 'search_clinical_guidelines',
    description: '检索权威临床实践指南原文片段以获得内联引用编号 [1]–[5]。',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description: '检索关键词，如 肾功能 利伐沙班 抗凝 CURB-65 肺栓塞 二甲双胍 造影剂',
        },
      },
      required: ['topic'],
    },
  },
];

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    const serverLlama = getServerLlamaConfig();
    res.json({
      status: 'ok',
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      hasServerLlamaCpp: serverLlama.configured,
      serverLlamaModel: serverLlama.modelName || undefined,
    });
  });

  app.get('/api/llama-cpp/server-status', async (_req, res) => {
    const serverLlama = getServerLlamaConfig();
    if (!serverLlama.configured) {
      return res.json({
        configured: false,
        reachable: false,
        statusText: '服务端未配置 LLAMA_CPP_BASE_URL',
        models: [],
      });
    }
    const probe = await probeLlamaServer(serverLlama.baseUrl);
    res.json({
      configured: true,
      defaultModel: serverLlama.modelName,
      ...probe,
    });
  });

  // 1. Multimodal Medical Image Analysis
  app.post('/api/medgemma/analyze-image', async (req, res) => {
    const startTime = Date.now();
    try {
      const {
        caseId,
        customImageBase64,
        customImageMimeType,
        clinicalHistory,
        question,
        modelVariant = '26B-MoE',
        inferenceEngine = 'cloud-api',
        llamaModelName,
      } = req.body as {
        caseId?: string;
        customImageBase64?: string;
        customImageMimeType?: string;
        clinicalHistory?: string;
        question?: string;
        modelVariant?: string;
        inferenceEngine?: string;
        llamaModelName?: string;
      };

      if (!question || !question.trim()) {
        return res.status(400).json({ error: '请输入临床读片问题或评估指令。' });
      }

      let base64Data = '';
      let mimeType = 'image/jpeg';
      let modalityContext = '用户上传医学影像';

      if (customImageBase64 && customImageMimeType) {
        const cleaned = customImageBase64.replace(/^data:[^;]+;base64,/, '');
        if (!cleaned) {
          return res.status(400).json({ error: '上传的图像数据无效，请重新选择图片。' });
        }
        base64Data = cleaned;
        mimeType = customImageMimeType;
      } else {
        const matchedCase = IMAGING_CASES.find((c) => c.id === caseId);
        if (!matchedCase) {
          return res.status(400).json({ error: '未找到对应的预设临床影像案例，请重新选择或上传影像。' });
        }
        const assetsDir = path.resolve(__dirname, 'src', 'assets', 'images');
        const safeFile = path.basename(matchedCase.serverAssetName);
        const assetPath = path.resolve(assetsDir, safeFile);
        if (!assetPath.startsWith(assetsDir + path.sep) || !fs.existsSync(assetPath)) {
          return res.status(404).json({ error: '服务端未找到该案例影像资源文件。' });
        }
        base64Data = fs.readFileSync(assetPath).toString('base64');
        mimeType = 'image/jpeg';
        modalityContext = `${matchedCase.modality} · ${matchedCase.title}`;
      }

      if (inferenceEngine === 'llama-server-env') {
        const serverLlama = getServerLlamaConfig();
        if (!serverLlama.configured) {
          return res.status(400).json({
            error: '服务端尚未配置 LLAMA_CPP_BASE_URL 环境变量；请改用「浏览器直连本机 llama-server」或在本机 .env 中配置 LLAMA_CPP_BASE_URL。',
          });
        }
        const llamaResult = await runLlamaImageAnalysis({
          baseUrl: serverLlama.baseUrl,
          modelName: (llamaModelName || serverLlama.modelName).trim(),
          customImageBase64: base64Data,
          customImageMimeType: mimeType,
          modalityContext,
          clinicalHistory: clinicalHistory || '',
          question,
          modelVariant,
        });
        return res.json(llamaResult);
      }

      const ai = createGeminiClient();
      const variantDirective =
        modelVariant === '4B-E4B'
          ? '当前模拟 MedGemma 2 4B (E4B) 端侧精简模式：保持输出紧凑、重点突出、便于急诊快速初筛阅读。'
          : '当前模拟 MedGemma 2 26B MoE 深度临床推理模式：提供详尽的系统解剖分区域描述、鉴别诊断依据和结构化 SOAP 病历记录。';

      const promptText = `你是一位严谨的临床多模态医学影像辅助分析专家（演示 MedGemma 2 临床工作流）。
${variantDirective}
影像模态：${modalityContext}
患者病史：${clinicalHistory?.trim() || '未提供额外病史'}
临床问题：${question.trim()}

请严格基于图像客观视觉特征与病史进行专业中文分析，严禁臆造图像中不存在的伪影；若属于需要病理活检或进一步影像确诊的情况，必须明确说明。请严格按 JSON Schema 返回。`;

      const response = await generateWithRetry(ai, {
        model: PRIMARY_MODEL,
        contents: {
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: promptText },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: getThinkingLevel(modelVariant) },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              findings: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    region: { type: Type.STRING, description: '解剖部位或影像视野区域' },
                    observation: { type: Type.STRING, description: '客观影像学表现描述' },
                    significance: {
                      type: Type.STRING,
                      description: '临床显著性：normal、attention 或 urgent',
                    },
                  },
                  required: ['region', 'observation', 'significance'],
                },
              },
              impression: { type: Type.STRING, description: '核心影像学综合印象' },
              differentials: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    condition: { type: Type.STRING, description: '鉴别诊断名称' },
                    probability: { type: Type.STRING, description: '可能性分级：高、中 或 低' },
                    rationale: { type: Type.STRING, description: '支持或排除该诊断的影像与病史依据' },
                  },
                  required: ['condition', 'probability', 'rationale'],
                },
              },
              recommendedWorkup: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '建议进一步检查或专科随访步骤',
              },
              soapSummary: {
                type: Type.OBJECT,
                properties: {
                  subjective: { type: Type.STRING },
                  objective: { type: Type.STRING },
                  assessment: { type: Type.STRING },
                  plan: { type: Type.STRING },
                },
                required: ['subjective', 'objective', 'assessment', 'plan'],
              },
              clinicalCaveat: {
                type: Type.STRING,
                description: '读片局限性提示及需临床医师复核的要点',
              },
            },
            required: [
              'findings',
              'impression',
              'differentials',
              'recommendedWorkup',
              'soapSummary',
              'clinicalCaveat',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        return res.status(502).json({ error: '模型未返回有效影像分析内容，请重试。' });
      }
      const parsed = JSON.parse(rawText);
      res.json({
        analysis: parsed,
        modelProfile: modelVariant === '4B-E4B' ? 'MedGemma 2 4B (E4B)' : 'MedGemma 2 26B MoE',
        latencyMs: Date.now() - startTime,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Agentic Clinical Reasoning with Native Tool Calling (FHIR + Med-Calc + Drug Interactions + Guidelines)
  app.post('/api/medgemma/agent', async (req, res) => {
    const startTime = Date.now();
    try {
      const {
        patientId,
        prompt,
        modelVariant = '26B-MoE',
        inferenceEngine = 'cloud-api',
        llamaModelName,
      } = req.body as {
        patientId?: string;
        prompt?: string;
        modelVariant?: string;
        inferenceEngine?: string;
        llamaModelName?: string;
      };

      if (!prompt || !prompt.trim()) {
        return res.status(400).json({ error: '请输入需要智能体执行的临床推理问题。' });
      }

      const targetPatientId = patientId || 'pt-ckd-af-01';

      if (inferenceEngine === 'llama-server-env') {
        const serverLlama = getServerLlamaConfig();
        if (!serverLlama.configured) {
          return res.status(400).json({
            error: '服务端尚未配置 LLAMA_CPP_BASE_URL 环境变量；请改用「浏览器直连本机 llama-server」或在本机 .env 中配置 LLAMA_CPP_BASE_URL。',
          });
        }
        const llamaAgentResult = await runLlamaAgentWorkflow({
          baseUrl: serverLlama.baseUrl,
          modelName: (llamaModelName || serverLlama.modelName).trim(),
          patientId: targetPatientId,
          prompt,
        });
        return res.json(llamaAgentResult);
      }

      const ai = createGeminiClient();

      const systemInstruction = `你是一个演示 MedGemma 2 智能体临床工作流的医疗辅助推理系统。
工作原则：
1. 严禁凭空猜测患者化验数值或心算公式结果——必须主动调用 query_fhir_patient 检索最新 HL7 FHIR 数据，调用 run_med_calc 执行确定性临床评分，调用 check_drug_interactions 核查用药与肾功能剂量安全，并调用 search_clinical_guidelines 获取权威指南依据。
2. 最终回复使用清晰、结构化的专业中文临床表达（包含：核心风险结论、量化评估结果、用药与处置建议）。
3. 凡引用检索到的临床指南，必须在对应句末使用方括号标注编号，如 [1]、[2]、[3]、[4]、[5]（严格对应 search_clinical_guidelines 返回的 citationNumber）。
4. 末尾附一句简明临床科研免责提示（仅用于辅助决策参考，需执业医师核准）。`;

      const contents: Content[] = [
        {
          role: 'user',
          parts: [
            {
              text: `当前选中患者 FHIR ID: ${targetPatientId}\n临床任务：${prompt.trim()}`,
            },
          ],
        },
      ];

      interface TraceEntry {
        step: number;
        toolName: string;
        args: Record<string, unknown>;
        summary: string;
        result: unknown;
        durationMs: number;
      }

      const toolTrace: TraceEntry[] = [];
      const retrievedGuidelines = new Map<number, ClinicalGuideline>();

      let finalAnswer = '';
      const maxRounds = 4;

      for (let round = 0; round < maxRounds; round++) {
        const response = await generateWithRetry(ai, {
          model: PRIMARY_MODEL,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: getThinkingLevel(modelVariant) },
            tools: [{ functionDeclarations: agentFunctionDeclarations }],
          },
        });

        const calls = response.functionCalls;
        const candidateContent = response.candidates?.[0]?.content;

        if (!calls || calls.length === 0) {
          finalAnswer = (response.text ?? '').trim();
          break;
        }

        if (candidateContent) {
          contents.push(candidateContent);
        }

        const responseParts = calls.map((call) => {
          const toolStart = Date.now();
          const args = (call.args ?? {}) as Record<string, unknown>;
          let result: unknown;
          let summary = '';

          try {
            if (call.name === 'query_fhir_patient') {
              const pid = typeof args.patientId === 'string' ? args.patientId : targetPatientId;
              const rType = (args.resourceType as 'all' | 'observations' | 'medications' | 'conditions') || 'all';
              result = executeFhirQuery(pid, rType);
              summary = `读取患者 ${pid} 的 FHIR ${rType} 资源`;
            } else if (call.name === 'run_med_calc') {
              const formula = String(args.formula || 'egfr_ckd_epi_2021');
              const calc = executeMedCalcTool(formula, args);
              result = calc;
              summary = `${calc.formulaName} = ${calc.value} ${calc.unit} (${calc.stageOrCategory})`;
            } else if (call.name === 'check_drug_interactions') {
              const meds = Array.isArray(args.medications) ? args.medications.map(String) : [];
              const egfrVal = typeof args.eGFR === 'number' ? args.eGFR : undefined;
              const check = executeDrugInteractionCheck(meds, egfrVal);
              result = check;
              summary = `核查 ${meds.length} 种药物，检出 ${check.alerts.length} 条临床警示`;
            } else if (call.name === 'search_clinical_guidelines') {
              const topic = String(args.topic || '');
              const guidelines = executeGuidelineSearch(topic);
              guidelines.forEach((g) => retrievedGuidelines.set(g.citationNumber, g));
              result = guidelines;
              summary = `命中 ${guidelines.length} 条权威指南引用 (${guidelines.map((g) => `[${g.citationNumber}]`).join(' ')})`;
            } else {
              result = { error: `未知工具: ${call.name}` };
              summary = `未知工具 ${call.name}`;
            }
          } catch (toolErr) {
            result = { error: toolErr instanceof Error ? toolErr.message : String(toolErr) };
            summary = `执行异常: ${result && typeof result === 'object' && 'error' in result ? String((result as { error: string }).error) : '未知错误'}`;
          }

          toolTrace.push({
            step: toolTrace.length + 1,
            toolName: call.name ?? 'unknown_tool',
            args,
            summary,
            result,
            durationMs: Math.max(1, Date.now() - toolStart),
          });

          return {
            functionResponse: {
              id: call.id,
              name: call.name ?? 'unknown_tool',
              response: { output: result },
            },
          };
        });

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (!finalAnswer) {
        const synth = await generateWithRetry(ai, {
          model: PRIMARY_MODEL,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: getThinkingLevel(modelVariant) },
          },
        });
        finalAnswer = (synth.text ?? '').trim();
      }

      // Include any guideline cited via [n] in final answer even if referenced from memory
      const citedNumbers = new Set<number>(Array.from(retrievedGuidelines.keys()));
      const bracketMatches = finalAnswer.matchAll(/\[(\d+)\]/g);
      for (const m of bracketMatches) {
        const num = Number(m[1]);
        const found = CLINICAL_GUIDELINES.find((g) => g.citationNumber === num);
        if (found) citedNumbers.add(num);
      }

      const citedGuidelines = CLINICAL_GUIDELINES.filter((g) => citedNumbers.has(g.citationNumber));

      res.json({
        answer: finalAnswer,
        toolTrace,
        citedGuidelines,
        modelProfile: modelVariant === '4B-E4B' ? 'MedGemma 2 4B (E4B)' : 'MedGemma 2 26B MoE',
        latencyMs: Date.now() - startTime,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Med-Calc Clinical Interpretation
  app.post('/api/medgemma/interpret-calc', async (req, res) => {
    const startTime = Date.now();
    try {
      const {
        calcResult,
        clinicalContext,
        modelVariant = '26B-MoE',
        inferenceEngine = 'cloud-api',
        llamaModelName,
      } = req.body as {
        calcResult?: MedCalcResult;
        clinicalContext?: string;
        modelVariant?: string;
        inferenceEngine?: string;
        llamaModelName?: string;
      };

      if (!calcResult || !calcResult.formulaName) {
        return res.status(400).json({ error: '缺少有效的临床计算结果数据。' });
      }

      if (inferenceEngine === 'llama-server-env') {
        const serverLlama = getServerLlamaConfig();
        if (!serverLlama.configured) {
          return res.status(400).json({
            error: '服务端尚未配置 LLAMA_CPP_BASE_URL 环境变量；请改用「浏览器直连本机 llama-server」或在本机 .env 中配置 LLAMA_CPP_BASE_URL。',
          });
        }
        const llamaCalcResult = await runLlamaCalcInterpretation({
          baseUrl: serverLlama.baseUrl,
          modelName: (llamaModelName || serverLlama.modelName).trim(),
          calcResult,
          clinicalContext,
        });
        return res.json(llamaCalcResult);
      }

      const ai = createGeminiClient();
      const response = await generateWithRetry(ai, {
        model: PRIMARY_MODEL,
        contents: `请以严谨临床医师辅助视角，针对以下 Med-Calc 确定性公式计算结果撰写一段简明临床解读（不超过 220 字，分 3 点列出：关键风险含义、优先核查指标、后续处置建议）：
公式：${calcResult.formulaName}
结果：${calcResult.value} ${calcResult.unit}（${calcResult.stageOrCategory}）
基础说明：${calcResult.interpretation}
补充临床背景：${clinicalContext?.trim() || '无额外补充背景'}`,
        config: {
          thinkingConfig: { thinkingLevel: getThinkingLevel(modelVariant) },
        },
      });

      res.json({
        interpretation: (response.text ?? '').trim(),
        modelProfile: modelVariant === '4B-E4B' ? 'MedGemma 2 4B (E4B)' : 'MedGemma 2 26B MoE',
        latencyMs: Date.now() - startTime,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Mount Vite middleware in dev, or serve static dist/ in prod
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedGemma 2 Clinical Workbench running at http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
