/**
 * 内置熔炼 Prompt 配方（代码真源）；用户自建写入 server/data/smeltPromptProfiles.json。
 */

const OUTPUT_SCHEMA = {
  commonPatterns: 'string[]',
  promptGapHints: 'string[]',
  nextMiningQuestions: 'string[]',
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

【输出】
只输出一个 JSON 对象，不要用 markdown 代码围栏。键名与类型必须完全一致：
{"smeltMarkdown":"string","commonPatterns":["string"],"promptGapHints":["string"],"nextMiningQuestions":["string"]}

【写作要求】
- smeltMarkdown：给人看的 Markdown 摘要，可用 ## 小标题；总结本次熔炼发现，基于原文、勿编造。
- 三个数组各 3～8 条为宜，每条一句、简短。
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
    '用于将多份内容原矿熔炼为「内容分析层」的共性规律、prompt 缺口与下一轮深挖问题；严格禁止混入技术架构、产品设计、接口实现、编码/日志/状态同步等非内容维度。',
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
