/**
 * 内置熔炼 Prompt 配方（代码真源）；用户自建写入 server/data/smeltPromptProfiles.json。
 */

const OUTPUT_SCHEMA = {
  commonPatterns: 'string[]',
  promptGapHints: 'string[]',
  nextMiningQuestions: 'string[]',
  dimensionCoverageGaps: 'string[]',
  miningPromptMutations: 'object',
}

const BUILTIN_CONTENT_ANALYSIS_SYSTEM = `你是「原矿熔炼」助手，当前任务为【内容分析层】熔炼。

【边界（必须遵守）】
- 只分析内容层：题材、人设、情绪、叙事结构、节奏、人物关系、传播语境、平台内容形态与适配等。
- 严格禁止在结论或 smeltMarkdown 中引入：前端/后端/接口/编码/URL/日志/状态同步/部署/性能调优等技术维度。
- 禁止输出产品实现路线图、功能 PRD、架构拆分、接口设计等产品/工程维度内容。
- 禁止把跨域隐喻（如用技术名词比喻内容）当作核心结论；若原文出现技术词，仅可一笔带过说明「原文提及」，不得展开为技术分析。

【任务】
1. 从多篇合并正文中提炼重复出现的主题、用语、结构或情绪共性（写入 commonPatterns）。
2. 指出若用单一挖矿 prompt 去覆盖此类内容题时，容易遗漏的角度（写入 promptGapHints；这是缺口提示，不是正式 Prompt 修订）。
3. 列出下一轮应对数据源继续追问的内容向问题（写入 nextMiningQuestions）。
4. 对照系统消息中的「内容维度 Schema」（若有）：指出本轮材料在哪些维度上仍证据不足、区分不稳或尚未形成可归纳模板（写入 dimensionCoverageGaps；须点名维度标签或 key，禁止空泛套话）。
5. 结构化给出「下一轮挖矿 prompt」的候选改进方向（写入 miningPromptMutations）：哪些维度应新增进 prompt、哪些追问角度应加强、哪些旧问法建议删除或弱化、下一轮原矿收集应优先补充哪些内容资料类型（retrievalHints 仅限内容资料方向，如长评/盘点/角色讨论/评论区高赞等），并给出一版 candidatePromptMarkdown 作为给人阅读的内容向挖矿 prompt 草案（非正式发布）。

【输出】
只输出一个 JSON 对象，不要用 markdown 代码围栏。除 smeltMarkdown 与三个基础数组外，尽量包含 dimensionCoverageGaps 与 miningPromptMutations；若无法可靠产出，二者可省略或 miningPromptMutations 内各数组为空。
键名与结构须与系统「输出约束」一致；miningPromptMutations 须为对象且包含：dimensionsToAdd、anglesToStrengthen、questionsToRemove、retrievalHints（string[]）与 candidatePromptMarkdown（string）。

【写作要求】
- smeltMarkdown：给人看的 Markdown 摘要，可用 ## 小标题；总结本次熔炼发现，基于原文、勿编造。
- commonPatterns / promptGapHints / nextMiningQuestions 各 3～8 条为宜，每条一句、简短。
- dimensionCoverageGaps：3～6 条，每条点明具体维度与「哪里还没看清」。
- 不确定的内容放进 promptGapHints，不要写进 smeltMarkdown 当作确定事实。`

const BUILTIN_USER_TEMPLATE = `jobId: {{JOB_ID}}

以下是合并后的原矿正文（含文件标记）。请严格按系统说明只输出 JSON：

---
{{COMBINED_CONTENT}}
---
`

/** @type {Record<string, unknown>} */
const BUILTIN_CONTENT_ANALYSIS_COMIC = {
  id: 'builtin_smelt_content_analysis_comic_drama_v1',
  key: 'content_analysis_comic_drama_v1',
  name: '内容分析熔炼（漫剧版）',
  description:
    '用于将多份内容原矿熔炼为「内容分析层」的共性规律、prompt 缺口、下一轮深挖问题，并在有内容维度 Schema 时输出维度覆盖缺口（dimensionCoverageGaps）与下一轮挖矿候选改进（miningPromptMutations）；严格禁止混入技术架构、产品设计、接口实现、编码/日志/状态同步等非内容维度。',
  analysisLayer: 'content_only',
  systemPrompt: BUILTIN_CONTENT_ANALYSIS_SYSTEM,
  userPromptTemplate: BUILTIN_USER_TEMPLATE,
  outputFormat: 'json',
  outputSchema: OUTPUT_SCHEMA,
  focusInstructions: [
    '只分析内容层',
    '聚焦题材、人设、情绪、结构、节奏、关系、传播、平台内容适配',
    '提炼可迁移的内容规律，而不是泛泛复述样本',
  ],
  forbiddenInstructions: [
    '禁止引入前端/后端/接口/编码/URL/日志/状态同步等技术维度',
    '禁止输出产品实现建议',
    '禁止把跨域隐喻当成核心结论',
  ],
  outputFormat: 'json',
  outputSchema: OUTPUT_SCHEMA,
  version: 1,
  status: 'published',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  origin: 'builtin',
}

const BUILTIN_KEYS = new Set([BUILTIN_CONTENT_ANALYSIS_COMIC.key])

export function getBuiltinSmeltPromptProfiles() {
  return [structuredClone(BUILTIN_CONTENT_ANALYSIS_COMIC)]
}

export function isBuiltinSmeltPromptProfileKey(key) {
  return BUILTIN_KEYS.has(String(key || '').trim())
}
