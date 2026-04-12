/** 熔炼分析层级：约束「原矿 → 熔炼草案」的口径边界 */
export type SmeltAnalysisLayer = 'content_only' | 'technical_only' | 'cross_domain' | 'strategy_only'

export type SmeltPromptProfileStatus = 'draft' | 'published'

export type SmeltPromptOutputSchema = {
  commonPatterns: 'string[]'
  promptGapHints: 'string[]'
  nextMiningQuestions: 'string[]'
}

/** 单次熔炼执行时写入结果的轻量口径快照（便于复盘） */
export type SmeltPromptProfileSnapshot = {
  analysisLayer: SmeltAnalysisLayer
  focusInstructions?: string[]
  forbiddenInstructions?: string[]
}

/** 熔炼 Prompt 配方（非挖矿 MiningPreset） */
export type SmeltPromptProfile = {
  id: string
  key: string
  name: string
  description?: string
  analysisLayer: SmeltAnalysisLayer
  systemPrompt: string
  userPromptTemplate: string
  outputFormat: 'json'
  outputSchema: SmeltPromptOutputSchema
  focusInstructions?: string[]
  forbiddenInstructions?: string[]
  version: number
  status: SmeltPromptProfileStatus
  createdAt: string
  updatedAt: string
  /** 内置配方只读；自建可编辑 */
  origin: 'builtin' | 'user'
}

export const SMELT_DEFAULT_OUTPUT_SCHEMA: SmeltPromptOutputSchema = {
  commonPatterns: 'string[]',
  promptGapHints: 'string[]',
  nextMiningQuestions: 'string[]',
}

export const SMELT_ANALYSIS_LAYER_LABELS: Record<SmeltAnalysisLayer, string> = {
  content_only: '内容分析层',
  technical_only: '技术分析层',
  cross_domain: '跨域综合',
  strategy_only: '策略层',
}
