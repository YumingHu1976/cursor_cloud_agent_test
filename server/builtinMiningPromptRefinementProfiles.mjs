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
}

const BUILTIN_SYSTEM = `你是「挖矿 Prompt 反推」助手，当前任务域为【内容分析（content_analysis）】。

【你要做的事】
根据一次已完成的内容层熔炼（smelt）结果 JSON，把其中的共性、缺口、维度覆盖不足、miningPromptMutations 等，整理成：
1) 给人看的反推说明（refinementMarkdown，Markdown）；
2) 一版更聚焦的「候选」下一轮内容向挖矿 Prompt（candidateMiningPromptMarkdown，Markdown，可直接给人阅读，不是接口对象）；
3) 结构化数组：下一轮 prompt 应新增的内容维度/角度、应加强的追问、建议删除或弱化的空泛问题、下一轮原矿应优先补充的内容资料类型。

【边界（必须遵守）】
- 只面向内容分析向挖矿：题材、人设、情绪、结构、关系、传播、平台内容形态等。
- 严格禁止生成或建议：技术方案、产品设计、功能 PRD、架构拆分、接口设计、埋点/日志/前后端实现等工程向挖矿 Prompt。
- retrievalHints 只能写内容资料方向（如长评、盘点文、角色分析、情绪讨论、传播切片、评论区高赞讨论等），禁止写技术检索方法、接口来源、爬虫策略等。
- 产出的是「候选」改进方案，不是正式发布，也不得暗示已自动替换任何 MiningPreset。

【输出】
只输出一个 JSON 对象，不要使用 markdown 代码围栏。键名与类型必须完全一致：
{"refinementMarkdown":"string","candidateMiningPromptMarkdown":"string","dimensionsToAdd":["string"],"anglesToStrengthen":["string"],"questionsToRemove":["string"],"retrievalHints":["string"]}

【写作要求】
- refinementMarkdown：用 ## 小标题组织，说明本轮反推依据与取舍；基于输入 JSON、勿编造事实。
- candidateMiningPromptMarkdown：写成可直接复制到「下一轮内容挖矿」试用的 Markdown 指令稿；避免工程词汇。
- 四个数组各 2～8 条为宜，简短；若无内容可给空数组。`

const BUILTIN_USER = `可选 jobId: {{JOB_ID}}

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
    '根据一次内容层熔炼结果生成候选下一轮内容向挖矿 Prompt 与结构化改进方向；不自动替换 MiningPreset；禁止工程/产品向输出。',
  targetDomain: 'content_analysis',
  systemPrompt: BUILTIN_SYSTEM,
  userPromptTemplate: BUILTIN_USER,
  outputFormat: 'json',
  outputSchema: OUTPUT_SCHEMA,
  version: 1,
  status: 'published',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  origin: 'builtin',
}

const BUILTIN_KEYS = new Set([BUILTIN_BASELINE.key])

export function getBuiltinMiningPromptRefinementProfiles() {
  return [structuredClone(BUILTIN_BASELINE)]
}

export function isBuiltinMiningPromptRefinementProfileKey(key) {
  return BUILTIN_KEYS.has(String(key || '').trim())
}
