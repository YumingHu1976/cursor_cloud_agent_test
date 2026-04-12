/**
 * 内置评测基准集（代码真源）；用户自建写入 server/data/evaluationBenchmarkSets.json。
 */

const MIN_SMELT_A = JSON.stringify(
  {
    jobId: 'benchmark_demo_a',
    smeltMarkdown: '## 样本 A\n偏情绪代偿与关系推进的内容原矿摘要。',
    commonPatterns: ['关系张力', '情绪高点'],
    promptGapHints: ['入口动机仍薄'],
    nextMiningQuestions: ['留存钩子与入口是否同一？'],
    dimensionCoverageGaps: ['平台内容适配与内容本质边界仍混'],
    smeltPromptProfileKey: 'content_analysis_comic_drama_v1',
    smeltPromptProfileVersion: 1,
    contentDimensionSchemaKey: 'content_dimension_baseline_v1',
    contentDimensionSchemaVersion: 1,
  },
  null,
  0,
)

const MIN_SMELT_B = JSON.stringify(
  {
    jobId: 'benchmark_demo_b',
    smeltMarkdown: '## 样本 B\n偏设定壳与开篇结构。',
    commonPatterns: ['题材壳', '开篇信息顺序'],
    promptGapHints: ['主角反应机制仍标签化'],
    nextMiningQuestions: ['压制—反转节奏是否模板化？'],
    dimensionCoverageGaps: ['冲突升级方式证据不足'],
    smeltPromptProfileKey: 'content_analysis_comic_drama_v1',
    smeltPromptProfileVersion: 1,
    contentDimensionSchemaKey: 'content_dimension_baseline_v1',
    contentDimensionSchemaVersion: 1,
  },
  null,
  0,
)

const MIN_SMELT_C = JSON.stringify(
  {
    jobId: 'benchmark_demo_c',
    smeltMarkdown: '## 样本 C\n偏传播切片与评论区语境。',
    commonPatterns: ['切片单元', '梗位'],
    promptGapHints: ['长评与盘点类材料不足'],
    nextMiningQuestions: ['高赞讨论能否支撑人物动机？'],
    dimensionCoverageGaps: ['可切片传播单元未形成稳定模板'],
    smeltPromptProfileKey: 'content_analysis_comic_drama_v1',
    smeltPromptProfileVersion: 1,
    contentDimensionSchemaKey: 'content_dimension_baseline_v1',
    contentDimensionSchemaVersion: 1,
  },
  null,
  0,
)

const EVAL_PROMPT = `你是「内容向挖矿 Prompt」评测员。只评判候选 Prompt 是否更聚焦内容层、更少空泛话术、更能覆盖样本中的关键内容维度；禁止输出技术/产品/工程/接口/架构建议。

请基于给定的「单条 smelt 样本 JSON」与「候选挖矿 Prompt Markdown」，输出仅一个 JSON 对象（不要 markdown 围栏），键严格为：
{"verdict":"weak|mixed|strong","notes":"string","score":1-5 的整数}

verdict：weak=明显空泛或未覆盖样本重点；mixed=部分可用；strong=较聚焦且可指导下一轮内容挖矿。
score：1-5 整数，5 为最好。`

/** @type {Record<string, unknown>} */
const BUILTIN_BASELINE = {
  id: 'builtin_eval_benchmark_baseline_v1',
  key: 'content_mining_benchmark_baseline_v1',
  name: '内容挖矿 Prompt 评测基线（最小样本）',
  description: '3 条占位 smelt 样本 JSON，用于最小一致性评测；不含工程维度。',
  status: 'published',
  version: 1,
  samples: [
    {
      id: 'bench_s1',
      label: '情绪与关系样本',
      smeltExecutionJson: MIN_SMELT_A,
      notes: '占位',
      expectedFocus: ['关系引擎', '情绪代偿'],
    },
    {
      id: 'bench_s2',
      label: '设定与结构样本',
      smeltExecutionJson: MIN_SMELT_B,
      notes: '占位',
      expectedFocus: ['核心设定', '开篇钩子结构'],
    },
    {
      id: 'bench_s3',
      label: '传播语境样本',
      smeltExecutionJson: MIN_SMELT_C,
      notes: '占位',
      expectedFocus: ['切片传播', '平台适配'],
    },
  ],
  evaluationPrompt: EVAL_PROMPT,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  origin: 'builtin',
}

const BUILTIN_KEYS = new Set([BUILTIN_BASELINE.key])

export function getBuiltinEvaluationBenchmarkSets() {
  return [structuredClone(BUILTIN_BASELINE)]
}

export function isBuiltinEvaluationBenchmarkSetKey(key) {
  return BUILTIN_KEYS.has(String(key || '').trim())
}
