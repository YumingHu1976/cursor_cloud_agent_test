# Story Forge 当前自进化研究工作流说明

本文描述 **story-forge-lab 仓库当前已落地** 的研究侧能力，用于与代码、页面、API 语义对账。  
**不是**全自动自进化平台说明；**不承诺**未实现的编排、外部知识库或 Coze 接入。

---

## 1. 系统当前定位

- 系统在 Prompt 锻造台之外，已形成一条 **受控自进化研究工作流**：把「数据来源」「挖矿工艺」「熔炼工艺」「内容扫描坐标」「反推工艺」「候选与评测」「可选回流到 MiningPreset 草案」拆成可版本化、可治理的资产与显式步骤。
- 当前阶段关键词：**工艺资产化**、**数据来源资产化（CorpusSource）**、**候选治理**、**受控回流**（回流产物为草案或新 key，**不**自动覆盖线上正在使用的 MiningPreset）。
- 定时研究任务与 runs 的 **真源** 仍在 OpenClaw Admin 侧；本仓库通过 `researchApi` 代理拉取与控制面操作（Cron、runs、远端原矿列表等）。

---

## 2. 正式资产与各自职责

以下术语在文档与 UI 中应保持一致。

| 资产 | 中文称呼 | 职责摘要 | 典型存储 / 入口 |
|------|----------|----------|-----------------|
| **CorpusSource** | 语料来源 | 声明原矿从哪个 **服务端本地目录**、按哪些 glob 读取；**不等于** prompt、**不等于**熔炼结果。仅 **published** 可用于检索与熔矿读盘。 | `server/data/corpusSources.json`；顶栏 **语料来源** |
| **MiningPreset** | 挖矿工艺 | 定时研究用的挖矿 prompt 真源（含默认 Cron/时区等）；可选绑定 **defaultCorpusSourceKey** 指向已发布语料来源。`enabled` 控制是否在新建任务等场景中出现。 | `server/data/miningPresets.json` + 内置；**挖矿模板库** |
| **SmeltPromptProfile** | 熔炼工艺 | 规定「原矿 → 熔炼草案」的分析层级、输出结构、聚焦/禁区；定时研究中 **仅可选用已发布（published）** 配方。 | `server/data/smeltPromptProfiles.json` + 内置；**熔炼 Prompt** |
| **ContentDimensionSchema** | 内容维度 | 规定熔炼时优先扫描的内容角度、必看维度与引导问题；与熔炼配方配合，结果中记录 key/name/version 及轻量快照。 | `server/data/contentDimensionSchemas.json` + 内置；**内容维度 Schema** |
| **MiningPromptRefinementProfile** | 反推工艺 | 根据一次熔炼结果（含缺口与 mutations）**显式**生成「候选」下一轮挖矿 Prompt 与改进方向；**不**自动写回 MiningPreset。 | `server/data/miningPromptRefinementProfiles.json` + 内置；**挖矿 Prompt 反推** |
| **MiningPromptCandidate** | 候选挖矿 Prompt | 反推结果保存后的候选资产；可经历状态流转与评测；**已发布（published）候选**可一键生成 **MiningPreset 草案（新 key）**，需人工审阅启用。 | `server/data/miningPromptCandidates.json`；**挖矿 Prompt 候选** |
| **EvaluationBenchmarkSet** | 评测基准 | 用于对候选挖矿 Prompt 做 **固定样本集** 的最小评测；支持在定时研究页对链接的候选跑 benchmark、查看摘要。 | `server/data/evaluationBenchmarkSets.json` + 内置；**评测基准** |

其它与研究相邻但不在上述「主闭环」核心的：例如 **RawMineArchive**（run Markdown 归档）、**ResearchTopicCandidateDraft**（选题候选，本地）等，仍按各页说明使用。

---

## 3. 当前主链路（写实）

用「数据与工艺」串起来，一跳一跳对应到已实现页面 / 接口（顺序为逻辑顺序，实际操作可在定时研究页汇聚多步）：

**CorpusSource（可选） → MiningPreset → 原矿（远端原矿 ± CorpusSource 检索勾选） → SmeltPromptProfile + ContentDimensionSchema → 熔矿 / 熔炼 → MiningPromptRefinementProfile → MiningPromptCandidate → EvaluationBenchmarkSet →（人工）published → MiningPreset 草案**

| 环节 | 解决什么问题 |
|------|----------------|
| **CorpusSource** | 把「参考资料从哪来」从 prompt 里剥离；显式配置目录与 glob；检索为 **手动** 触发。 |
| **MiningPreset** | 定义「怎么挖」；任务只挂 `presetKey`；可选默认语料来源便于定时研究页预选。 |
| **远端原矿 / 语料勾选** | 原矿输入：Admin 磁盘 md **与/或** 语料目录文件；**合计最多 20 条**（前后端一致校验）。 |
| **SmeltPromptProfile + ContentDimensionSchema** | 定义「怎么熔」与「按哪套坐标系扫内容」；均为 **人工选择** 已发布项后再执行。 |
| **熔矿 / 熔炼** | 组装输入包并调用模型生成熔炼草案；响应中带配方与 schema 回溯及 **语料回溯摘要**（若有）。 |
| **MiningPromptRefinementProfile** | 基于当次熔炼结果做反推；用户显式触发。 |
| **MiningPromptCandidate** | 保存、治理、评测；状态推进与发布均为 **人工**。 |
| **EvaluationBenchmarkSet** | 固定基准跑分；**不**自动决定发布。 |
| **MiningPreset 草案** | 仅从 **已发布候选** 生成 **新 key** 草案；**不**自动替换现有 preset，**不**自动 `enabled`。 |

---

## 4. 人工门控点与边界

下列行为 **当前实现下不会自动发生**，需用户在对应页面 **显式操作**：

1. **选择原矿**：勾选远端文件、和/或在定时研究页对 CorpusSource 检索并勾选语料文件（检索非进入页面即自动跑）。
2. **选择熔炼工艺与内容维度**：下拉选择已发布的 SmeltPromptProfile 与 ContentDimensionSchema。
3. **执行熔矿 / 生成熔炼草案**：按钮触发。
4. **是否接受反推结果**：阅读输出后决定是否保存为候选等。
5. **保存为 MiningPromptCandidate**、**运行 benchmark**、**draft → candidate → published** 等状态推进：均为人工。
6. **从 published 候选生成 MiningPreset 草案**：显式按钮；生成的是 **新 MiningPreset 记录（草案/新 key）**，不覆盖原候选关联的线上 preset。
7. **是否在调度中启用某条 MiningPreset**：仍由任务配置与 **MiningPreset.enabled** 等真实字段管理；文档不承诺「发布候选即自动切换生产挖矿 prompt」。

**边界（明确未承诺）**

- 不自动替换现有 MiningPreset；不自动启用新 preset；不自动发布候选。
- 无向量知识库、无完整外部 connector、无 Coze 编排、无全自动闭环替换。
- CorpusSource 为 **本地目录 + 朴素检索**，非企业级知识库平台。

---

## 5. 当前如何跑一轮完整闭环（操作说明）

以下按「准备 → 原矿 → 熔炼 → 反推 → 候选治理 → 工艺回流」组织，与 **定时研究**、各管理页一致。

### 5.1 准备阶段

1. **语料来源（CorpusSource）**（可选）：在 **语料来源** 页创建条目，`rootPath` 为服务端可读目录；配置 include/exclude glob、`maxFiles`；需要用于检索/熔矿时设为 **published**。
2. **挖矿工艺（MiningPreset）**：在 **挖矿模板库** 维护 prompt、默认 Cron、时区、`enabled`；可按需绑定 **默认语料来源**（须为已发布 CorpusSource 的 key）。
3. **熔炼工艺 / 内容维度 / 反推工艺 / 评测基准**：分别在对应管理页维护；用于定时研究的步骤要求 **published** 的 SmeltPromptProfile、ContentDimensionSchema（熔炼侧有缺省兜底逻辑，仍以页面可选为准）、反推与 benchmark 按页面提示选用已发布项。

### 5.2 原矿阶段（定时研究页）

1. 选择或新建 **研究任务**（关联 `presetKey` → MiningPreset）。
2. **远端原矿**：展开远端列表，勾选 Admin 侧 md 文件。
3. **语料（CorpusSource）**：选择已发布来源 → 输入关键词（可空）→ **从语料来源检索原矿** → 勾选结果中的文件。
4. **混合与上限**：远端勾选数 + 语料勾选数 **合计 ≤ 20**；超额时前端阻止勾选或截断「全选」，服务端 `smelt_input_combined_limit_exceeded` 兜底。

### 5.3 熔炼阶段（定时研究页）

1. 选择已发布的 **SmeltPromptProfile** 与 **ContentDimensionSchema**（若列表为空需先到管理页发布）。
2. **开始熔矿**：组装输入包（仅内存/API 响应，不替代持久化归档逻辑）。
3. **生成熔炼草案**：基于同一批输入与所选配方/schema 调用熔炼；查看输出中的配方/schema **回溯**及若有语料时的 **语料回溯**（key、显示名、文件数、路径预览等）。

### 5.4 反推阶段（定时研究页）

1. 选择已发布的 **MiningPromptRefinementProfile**。
2. 对当次熔炼结果执行反推，查看候选挖矿方向与 `candidateMiningPromptMarkdown` 等（以页面展示为准）。

### 5.5 候选治理阶段

1. 将反推结果 **保存为 MiningPromptCandidate**（若页面提供）。
2. 链接评测基准 **EvaluationBenchmarkSet**，按需 **运行 benchmark**，阅读摘要。
3. 在 **挖矿 Prompt 候选** 管理页按流程推进 **draft → candidate → published**（具体按钮与状态以页面为准）；**published 仅代表候选资产状态，不等价于「已上线挖矿工艺」**。

### 5.6 工艺回流阶段

1. 对 **已发布（published）** 的 MiningPromptCandidate，在定时研究页（或候选页联动入口）使用 **生成 MiningPreset 草案**。
2. 得到的是 **新的 MiningPreset 草案（新 key）**；需在 **挖矿模板库** 中审阅、调整 **`enabled`** 与调度等后，才可能被新建任务选用。
3. **不会**自动覆盖你当前正在使用的 MiningPreset。

---

## 6. 当前故意没做的事（与代码一致）

1. **不**自动替换或启用 MiningPreset；**不**因 benchmark 或 published 自动切换生产配置。  
2. **不**实现向量检索、全文索引平台、多源混合召回编排台。  
3. **不**接入 Coze / 外部 SaaS 知识库作为正式原矿源（CorpusSource 本轮为 **local_folder**）。  
4. **不**自动写入研究侧本地候选（规则/模板/选题等）以外的隐藏链路；各步仍以页面按钮为准。  
5. **不**提供「一键全自动从 run 到 preset 上线」的单按钮闭环。

---

## 7. 当前阶段判断

- **已具备**：资产化工艺与数据来源、定时研究上的显式原矿（远端 + 语料）与熔炼、反推、候选保存与评测、published → MiningPreset 草案、结果与语料回溯字段、联合 20 条上限与朴素语料检索排序。  
- **未具备**：全自动编排、自动发布与自动替换、企业级知识库与外部工作流引擎。

---

## 8. 文档维护约定

- 功能以 **仓库代码与页面文案** 为准；若实现变更，应同步更新本节与 `docs/STORYFORGE_LAB_HANDOFF.md` 中与本链路相关的交叉引用。  
- UI 内仅保留 **短口径**；完整步骤与边界以 **本文** 为单一详细源（Phase G-A 落位）。

---

## 9. 相关文件索引（便于对账）

| 主题 | 代码 / 页面参考 |
|------|-----------------|
| 资产总览与注册表 | `src/pages/AssetsOverviewPage.tsx`，`src/lib/assetRegistry.ts` |
| 定时研究主流程 | `src/pages/ResearchJobsPage.tsx` |
| 语料 CRUD / 查询 | `server/corpusSourcesStore.mjs`，`server/corpusSourceQuery.mjs`，`server/researchApi.mjs`（`/api/research/corpus-sources*`） |
| 熔矿输入与语料摘要 | `server/smeltInputPackage.mjs`，`normalizeSmeltDraftInputs` / `assertSmeltCombinedSelectionLimit`（`server/researchApi.mjs`） |
| 前端研究 API 类型 | `src/services/research/client.ts` |
| 锻造台 / 单维提炼 / 规则模板升格 | 仍以 `docs/STORYFORGE_LAB_HANDOFF.md` 为主 |
