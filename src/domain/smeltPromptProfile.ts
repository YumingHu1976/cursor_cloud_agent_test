/** 熔炼分析层级：约束「原矿 → 熔炼草案」的口径边界 */
export type SmeltAnalysisLayer = 'content_only' | 'technical_only' | 'cross_domain' | 'strategy_only'

export type SmeltPromptProfileStatus = 'draft' | 'published'

/** 熔炼结果中「下一轮挖矿 prompt」候选改进（非正式发布） */
export type MiningPromptMutation = {
  dimensionsToAdd: string[]
  anglesToStrengthen: string[]
  questionsToRemove: string[]
  retrievalHints: string[]
  candidatePromptMarkdown: string
}

export type SmeltPromptOutputSchema = {
  commonPatterns: 'string[]'
  promptGapHints: 'string[]'
  nextMiningQuestions: 'string[]'
  /** Phase B：与协议扩展对齐的文档化字段 */
  dimensionCoverageGaps?: 'string[]'
  miningPromptMutations?: 'object'
}

/** 单次熔炼执行时写入结果的轻量口径快照（便于复盘） */
export type SmeltPromptProfileSnapshot = {
  analysisLayer: SmeltAnalysisLayer
  focusInstructions?: string[]
  forbiddenInstructions?: string[]
}

import type { AssetType } from './assetIdentity'

/** 熔炼 Prompt 配方（非挖矿 MiningPreset） */
export type SmeltPromptProfile = {
  id: string
  assetType?: AssetType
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
  dimensionCoverageGaps: 'string[]',
  miningPromptMutations: 'object',
}

export const SMELT_ANALYSIS_LAYER_LABELS: Record<SmeltAnalysisLayer, string> = {
  content_only: '内容分析层',
  technical_only: '技术分析层',
  cross_domain: '跨域综合',
  strategy_only: '策略层',
}
