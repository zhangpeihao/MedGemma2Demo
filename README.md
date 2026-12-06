# MedGemma 2 临床智能工作台

基于 MedGemma 2 多模态与智能体医疗工作流理念构建的交互式临床演示平台，涵盖**多模态医学影像读片**、**HL7 FHIR 纵览病历智能体工具调用**、**确定性 Med-Calc 临床公式计算**以及**云端 API / 本机 `llama.cpp` 双引擎推理切换**。

> **免责声明**：本项目仅供医疗 AI 研究、教学与原型评估使用，不构成临床诊断或治疗依据。所有实际医疗决策均须由具备资质的执业医师复核。

---

## 核心功能

### 1. 多模态医学影像读片工作台
- 内置 4 类临床典型影像案例：**放射科 DR 胸片**、**皮肤科偏振皮肤镜**、**眼科免散瞳眼底彩照**、**病理科 H&E 高倍镜切片**，并支持上传本地医学影像。
- 提供交互式 PACS 风格读片器：支持缩放、窗宽/窗位（亮度/对比度）调节、反色显示与教学关注区（ROI）叠加开关。
- 结合患者病史与读片指令，输出分区域影像学所见、鉴别诊断概率排序、后续检查路径及标准 **SOAP 病历摘要**。

### 2. 智能体临床推理与 HL7 FHIR 工具调用
- 内置多维度纵览电子病历（支持**临床视图**与原始 **HL7 FHIR JSON** 视图切换）及检验指标趋势微图。
- 支持多轮自主工具调用（Function Calling）链路可视化，实时展示每一步工具入参、返回结果与推理结论：
  - `query_fhir_patient`：按需检索患者诊断、检验、用药与生命体征。
  - `run_med_calc`：调用确定性临床公式避免大模型算术幻觉。
  - `check_drug_interactions`：核查药物相互作用、出血风险与肾功能剂量调整。
  - `search_clinical_guidelines`：检索并附带权威临床实践指南原文引用。

### 3. 确定性临床计算器（Med-Calc）
- 纯 TypeScript 确定性实现，前端本地即时计算并展示公式明细与危险分级：
  - **CKD-EPI 2021 eGFR**（无种族修正肾小球滤过率估算与 CKD 分期）
  - **CHA₂DS₂-VASc**（房颤卒中风险评分与抗凝指征）
  - **CURB-65**（社区获得性肺炎严重度与住院/ICU 分诊）
  - **Wells PE**（肺栓塞临床可能性评分）
  - **白蛋白校正阴离子间隙（Corrected Anion Gap）**
- 可选一键调用模型生成个体化临床结果解读。

### 4. 模型规格、部署选型与本地推理配置
- 对比 **MedGemma 2 26B MoE** 与 **MedGemma 2 4B (E4B)** 的架构、显存需求与应用场景，并提供交互式部署选型建议器。
- 支持 **云端 API** 与 **本机 `llama.cpp`（`llama-server`）** 无缝切换，内置连接探测与启动命令一键复制。
- 顶栏支持将当前工作台的影像报告、智能体工具链路与临床计算结果一键导出为 **Markdown 临床演示报告**。

---

## 推理模式说明

本项目支持三种推理后端，可在各工作台顶部或「模型规格」页随时切换：

| 模式 | 说明 | 适用场景 |
| --- | --- | --- |
| **云端 API（默认）** | 通过 Express 服务端调用云端多模态模型接口 | 无需本机 GPU，开箱即用 |
| **llama.cpp 浏览器直连本机** | 浏览器直接请求本机 `http://127.0.0.1:8080/v1/chat/completions` | 运行本机 GGUF 权重，影像与病历数据不出本机 |
| **llama.cpp 服务端环境变量** | 由 Express 服务端读取 `.env` 中的 `LLAMA_CPP_BASE_URL` 转发 | 院内局域网或自托管服务器统一部署 |

### 本机启动 `llama-server` 示例

加载 MedGemma 2 GGUF 权重时，请确保开启 `--mmproj`（多模态影像编码）与 `--jinja`（原生智能体工具调用）。

推荐使用仓库内置脚本 `scripts/start-medgemma-server.sh`，它会从权重文件名自动识别变体
（26B-A4B MoE / E4B），并推导出模型、mmproj 与别名：

```bash
export MEDGEMMA_MODEL_DIR=/path/to/models/MedGemma2-26B-A4B   # 权重所在目录
export LLAMA_SERVER_BIN=/path/to/llama.cpp/build/bin/llama-server
scripts/start-medgemma-server.sh                              # 默认 127.0.0.1:8081
```

直接调用 `llama-server` 的等价写法（文件名对应官方 `ggml-org` GGUF 发布）：

```bash
# MedGemma 2 26B-A4B MoE（Q4_K_M 约 17.5 GB）
llama-server \
  -m ./models/medgemma-2-26B-A4B-it-Q4_K_M.gguf \
  --mmproj ./models/mmproj-medgemma-2-26B-A4B-it-Q8_0.gguf \
  --host 127.0.0.1 --port 8081 \
  --ctx-size 32768 \
  --jinja -ngl 99
```

```bash
# MedGemma 2 E4B 端侧轻量（Q4_K_M 约 5.3 GB）
llama-server \
  -m ./models/medgemma-2-E4B-it-Q4_K_M.gguf \
  --mmproj ./models/mmproj-medgemma-2-E4B-it-Q8_0.gguf \
  --host 127.0.0.1 --port 8081 \
  --ctx-size 16384 \
  --jinja -ngl 99
```

启动后在应用「模型规格」页点击 **检测 llama-server 连接** 即可启用本地推理。

> **硬件约束**：26B-A4B 常驻约 18.6 GB，E4B 约 7.6 GB。64 GB 统一内存机器上**两者不能同时常驻**，
> 否则 llama.cpp 报 `Compute error. (Insufficient Memory)`。同一时刻只启动一个变体。
>
> **上下文约束**：`n_ctx_slot = ctx-size / np`。agent 端点的多轮工具调用历史远超 4096 token，
> 若 `ctx-size 16384` 配 `np 4`，每槽仅 4096 token 会被截断。推荐 `ctx-size 32768` 配 `np 2`。

---

## 快速开始

### 环境要求
- Node.js 20+
- npm（或兼容包管理器）

### 1. 安装依赖

```bash
npm install
```

### 2. 配置环境变量

复制 `.env.example` 为 `.env`，并按需填写：

```bash
cp .env.example .env
```

```env
# 云端 API 模式所需密钥（仅在服务端读取，不暴露到前端）
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"

# 可选：应用访问地址
APP_URL="http://localhost:3000"

# 可选：服务端自托管 llama.cpp 模式地址与模型别名
# 别名需与 llama-server 启动时 --alias 一致（脚本默认 medgemma-2-26b-a4b 或 medgemma-2-e4b）
LLAMA_CPP_BASE_URL="http://127.0.0.1:8081"
LLAMA_CPP_MODEL="medgemma-2-26b-a4b"
```

### 3. 本地开发运行

启动 Express 后端与 Vite 开发中间件（默认监听 `3000` 端口）：

```bash
npm run dev
```

浏览器访问 `http://localhost:3000`。

### 4. 生产构建与启动

```bash
npm run build
npm start
```

---

## 测试与类型检查

项目核心临床计算公式、FHIR 工具执行逻辑与 `llama.cpp` 协议适配均配有单元测试：

```bash
# 运行全部单元测试
npx tsx --test src/lib/medCalc.test.ts src/lib/clinicalTools.test.ts src/lib/llamaCpp.test.ts

# TypeScript 类型检查
npm run lint
```

---

## 项目结构

```text
├── server.ts                        # Express 服务入口（API 代理、llama.cpp 服务端转发与 Vite 挂载）
├── index.html                       # 页面入口与字体/元数据配置
├── .env.example                     # 环境变量模板
└── src/
    ├── App.tsx                      # 主应用壳层、引擎状态管理与 Markdown 报告导出
    ├── components/
    │   ├── TopNav.tsx               # 顶部三区导航栏与移动端标签栏
    │   ├── ImagingWorkbench.tsx     # 多模态医学影像 PACS 读片与结构化报告工作台
    │   ├── AgentWorkbench.tsx       # HL7 FHIR 纵览病历与多轮智能体工具调用工作台
    │   ├── MedCalcWorkbench.tsx     # 确定性临床公式计算器与 AI 解读工作台
    │   ├── ModelSpecsView.tsx       # 双规格参数对比与部署选型建议器
    │   └── LlamaCppSettingsCard.tsx # llama.cpp 推理模式切换、地址校验与连通性检测卡片
    ├── lib/
    │   ├── medCalc.ts               # CKD-EPI / CHA2DS2-VASc / CURB-65 / Wells PE / 阴离子间隙计算引擎
    │   ├── clinicalData.ts          # 预设临床影像案例、HL7 FHIR 模拟病历与指南库
    │   ├── clinicalTools.ts         # 智能体工具执行器（FHIR 查询、用药核查、公式与指南检索）
    │   ├── llamaCpp.ts              # OpenAI 兼容 llama-server 客户端、URL 校验与多模态/工具适配
    │   └── *.test.ts                # 单元测试套件
    └── assets/images/               # 内置临床演示影像资源
```

### 后端接口概览
- `GET /api/health`：返回服务状态及是否配置云端密钥 / 服务端 `llama.cpp`。
- `GET /api/llama-cpp/server-status`：检测环境变量配置的 `LLAMA_CPP_BASE_URL` 连通性。
- `POST /api/medgemma/analyze-image`：多模态医学影像结构化读片接口。
- `POST /api/medgemma/agent`：多轮临床智能体 Function Calling 推理接口。
- `POST /api/medgemma/interpret-calc`：Med-Calc 计算结果临床解读接口。

---

## 安全与数据边界

- **密钥隔离**：云端 API 密钥仅保存在服务端环境变量中，前端不提供密钥输入框，也不下发任何敏感凭证。
- **地址校验**：本地 `llama.cpp` 连接地址强制校验协议与主机名，拦截非 `http/https` 协议、含内嵌凭证的 URL 以及云平台元数据地址；服务端模式仅读取 `LLAMA_CPP_BASE_URL` 环境变量，不接受前端指定任意代理目标。
- **本地数据闭环**：在「llama.cpp 浏览器直连本机」模式下，医学影像与病历上下文仅在浏览器与本机 `llama-server` 间传输。
