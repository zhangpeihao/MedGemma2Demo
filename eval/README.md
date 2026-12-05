# MedGemma 2 Demo · 公开医学数据集评测

本目录提供针对本项目 **本地 llama.cpp 推理链路** 的可复现评测。

## 评测目标

1. 用**公开、可引用**的医学数据集量化本地 MedGemma 2 的实际能力，而非依赖预设案例的定性印象。
2. 覆盖项目三条核心链路：多模态影像判读、工具调用智能体、临床计算解读。
3. 暴露真实的能力边界，避免把演示效果当作模型能力。

## 数据集

| 数据集 | 类型 | 模态 / 任务 | 规模 | 来源 |
|---|---|---|---|---|
| `pneumoniamnist_128` | 影像 | 儿童胸部 X 光，二分类（正常 / 肺炎） | test 624 | MedMNIST v2 (Zenodo 10519652) |
| `retinamnist_224` | 影像 | 眼底照相，5 分类（DR / 青光眼 / 健康 / AMD / RVO） | test 400 | MedMNIST v2 (Zenodo 10519652) |
| `medqa` (test) | 文本 | MedQA-USMLE 4 选 1 | test 1273 | `GBaker/MedQA-USMLE-4-options-hf` |
| `pubmedqa` (pqa_labeled) | 文本 | PubMedQA yes / no / maybe | 1000 | `qiaojin/PubMedQA` |

MedMNIST 采用 Zenodo 直下的 `.npz` 原始分片（避免 `datasets` 库对 numpy 2.x 的依赖冲突）。
MedMNIST 采用 CC BY 4.0 许可，仅供教育与研究用途，**不可用于临床**。

## 运行方式

前置条件：

```bash
# 1. 推理服务
#    MEDGEMMA_MODEL_DIR  指向 MedGemma 2 GGUF 与 mmproj 文件所在目录
#    LLAMA_SERVER_BIN    指向支持 gemma4 架构的 llama-server 可执行文件
#    注意 n_ctx_slot = CTX / SLOTS。agent 端点的多轮工具调用历史远超 4096
#    token，因此 SLOTS=4 时必须同时把 CTX 提到 65536，否则长请求会被截断。
#    交互使用推荐默认值（CTX=32768 SLOTS=2，即每槽 16384）。
export MEDGEMMA_MODEL_DIR=/path/to/models/MedGemma2-E4B
export LLAMA_SERVER_BIN=/path/to/llama.cpp/build/bin/llama-server
LLAMA_CTX=65536 LLAMA_SLOTS=4 scripts/start-medgemma-server.sh

# 2. 应用
bun run dev

# 3. 评测依赖（一次性）
python3 -m venv eval/.venv
eval/.venv/bin/pip install "numpy>=2" "pyarrow>=15" pillow
```

下载数据集：

```bash
mkdir -p eval/data && cd eval/data
for f in pneumoniamnist_128 retinamnist_224; do
  curl -fLO "https://zenodo.org/records/10519652/files/${f}.npz"
done
hf download qiaojin/PubMedQA --repo-type dataset --local-dir pubmedqa
hf download GBaker/MedQA-USMLE-4-options-hf --repo-type dataset --local-dir medqa
```

执行评测：

```bash
# 全部赛道，每数据集 50 例
eval/.venv/bin/python -u eval/run_eval.py --track all --n 50 --workers 4

# 仅影像
eval/.venv/bin/python -u eval/run_eval.py --track vision --n 50 --workers 4

# 仅文本
eval/.venv/bin/python -u eval/run_eval.py --track text --n 50 --workers 4
```

结果写入 `eval/results/eval-<timestamp>.json`，含逐例明细与汇总统计。

### 评分规则与重评分

结果文件保存模型的**完整**输出（模型的最终结论行在末尾，截断会导致无法重新提取标签）。若要调整标签抽取规则，可用 `rescore.py` 直接对已有输出重新评分，无需重跑推理：

```bash
eval/.venv/bin/python eval/rescore.py eval/results/eval-final-n50.json \
  --out eval/results/eval-rescored.json
```

评分规则的单元测试（验证否定优先、回退路径、中英文语义判断）：

```bash
npx tsx --test eval/score_rules.test.ts
```

`eval/.venv` 不存在时上述测试会自动跳过。

## 评测链路

评测请求走**应用自身的 API**，而非直连 llama.cpp，因此测量的是完整生产路径：

| 赛道 | 应用端点 | 覆盖的代码路径 |
|---|---|---|
| 影像 | `POST /api/medgemma/analyze-image` | `server.ts` → `runLlamaImageAnalysis` → JSON Schema 解析 → `extractJsonFromModelText` |
| 文本 | `POST /api/medgemma/agent` | `server.ts` → `runLlamaAgentWorkflow` → 4 个工具循环 → 指南引用解析 |

### 标签抽取规则

模型输出是自由文本，需要规则映射到标签：

- **肺炎二分类**：先匹配否定模式（`未见…肺炎`、`无…肺炎`、`no evidence of pneumonia`），命中即判正常；再匹配阳性模式（`肺炎`、`实变`、`渗出`、`浸润`、`consolidat`、`opacit`）。否定优先，避免 `无肺炎征象` 被误判为阳性。
- **眼底 5 分类**：按青光眼 → RVO → AMD → DR 的优先级匹配特征词，最后回退到 `健康|正常|healthy|normal`。
- **MedQA**：优先提取 `答案: X` / `Answer: X` 标记，否则取首个独立选项字母。
- **PubMedQA**：优先提取 `答案: yes|no|maybe` 标记，否则按 `maybe → no → yes` 顺序匹配。

抽取规则以 `eval/run_eval.py` 中的 `score_*` / `extract_*` 函数为准，可用单元测试单独验证。

## 结果

完整结果见 [`RESULTS.md`](./RESULTS.md)（含混淆矩阵、能力边界分析与排查记录）。

原始逐例数据：`eval/results/eval-final-n50.json`（`eval/results/` 不入库）。

## 结论

见 [`RESULTS.md`](./RESULTS.md)。
