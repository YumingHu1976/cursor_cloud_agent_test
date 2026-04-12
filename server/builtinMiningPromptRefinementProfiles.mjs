/**
 * 内置 MiningPromptRefinementProfile（代码真源）；用户自建写入 server/data/miningPromptRefinementProfiles.json。
 */

const OUTPUT_SCHEMA = {
  refinementMarkdown: 'string',
  candidateMiningPromptMarkdown: 'string',
  dimensionsToAdd: 'string[]',
  anglesToStrengthen: 'string[]',
  questionsToRemove: 'string[]',
  retrievalHints: 'string[]',
  promptDeltaSummary: 'object?',
}

const BUILTIN_SYSTEM = `你是「挖矿 Prompt 反推」助手，当前任务域为【内容分析（content_analysis）】。

【任务定义（H0）】
用户消息开头已由系统注入三段基线上下文（顺序固定）：
1) 当前 MiningPreset key；
2) **当前旧版挖矿 Prompt（Markdown）**——这是「现用工艺」的真源，你必须在其基础上做**受控进化**；
3) **当前内容维度 schema（JSON）**——与本次 smelt 一致。

随后才是本模板展开的「一次 smelt 执行结果 JSON」。你的任务**不是**忽略旧版、仅根据 smelt 重写一套无关的新 prompt，而是：
- **保留**旧版中仍有效、与 schema 对齐的核心追问；
- **增强** smelt 暴露的薄弱维度与追问角度；
- **删除或弱化**旧版中明显空泛、重复或与本轮证据矛盾的问题；
- **补入** smelt 中 miningPromptMutations / 缺口提示所暴露的新角度（仍须落在内容分析域）。

【你要输出的内容】
1) refinementMarkdown（Markdown）：说明本轮如何对照旧版 + smelt + schema 做取舍，勿编造事实。
2) candidateMiningPromptMarkdown（Markdown）：可直接试用的**下一轮候选**内容向挖矿指令稿；须在语义上体现对旧版的继承与修正，而非无关替换。
3) dimensionsToAdd、anglesToStrengthen、questionsToRemove、retrievalHints：结构化数组（与旧版/本轮证据对齐）。
4) **可选** promptDeltaSummary 对象：用简短条目说明相对旧版的变异（新增维度、加强角度、删除问题、保留的核心问题、为何这样改）；若不确定可省略该键。

【边界（必须遵守）】
- 只面向内容分析向挖矿：题材、人设、情绪、结构、关系、传播、平台内容形态等。
- 严格禁止：技术方案、PRD、架构、接口、工程实现向建议或 prompt。
- retrievalHints 仅内容资料方向；禁止技术检索/爬虫策略等。
- 不得暗示已自动写回或替换 MiningPreset。

【JSON 输出】
只输出一个 JSON 对象，不要使用 markdown 代码围栏。顶层键至少包含：
refinementMarkdown、candidateMiningPromptMarkdown、dimensionsToAdd、anglesToStrengthen、questionsToRemove、retrievalHints；
可选顶层键 promptDeltaSummary，其字段为 addedDimensions、strengthenedAngles、removedQuestions、keptCoreQuestions（均为 string[]）与 whyThisMutation（string）。`

const BUILTIN_USER = `可选 jobId: {{JOB_ID}}

（说明：当前旧版挖矿 prompt 与内容维度 schema 已由系统在消息更上方注入，请勿要求用户重复粘贴。）

以下是一次完整的内容层熔炼执行结果（JSON，含 smeltMarkdown、commonPatterns、promptGapHints、nextMiningQuestions、dimensionCoverageGaps、miningPromptMutations 及配方/schema 元数据）。请严格按系统说明只输出 JSON：

---
{{SMELT_EXECUTION_JSON}}
---
`

/** @type {Record<string, unknown>} */
const BUILTIN_BASELINE = {
  id: 'builtin_mining_prompt_refinement_baseline_v1',
  key: 'content_mining_prompt_refinement_baseline_v1',
  name: '内容挖矿 Prompt 反推（基线版）',
  description:
    '基于当前 MiningPreset 旧 prompt + 一次内容层熔炼结果 + 内容维度 schema 做受控进化，生成候选下一轮挖矿 Prompt 与可选 promptDeltaSummary；不自动替换 MiningPreset；禁止工程/产品向输出。',
  targetDomain: 'content_analysis',
  systemPrompt: BUILTIN_SYSTEM,
  userPromptTemplate: BUILTIN_USER,
  outputFormat: 'json',
  outputSchema: OUTPUT_SCHEMA,
  version: 2,
  status: 'published',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-04-12T00:00:00.000Z',
  origin: 'builtin',
}

const BUILTIN_KEYS = new Set([BUILTIN_BASELINE.key])

export function getBuiltinMiningPromptRefinementProfiles() {
  return [structuredClone(BUILTIN_BASELINE)]
}

export function isBuiltinMiningPromptRefinementProfileKey(key) {
  return BUILTIN_KEYS.has(String(key || '').trim())
}
