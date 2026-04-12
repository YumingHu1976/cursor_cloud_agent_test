/** 反推工艺面向的任务域；本轮固定 content_analysis */
export type RefinementTargetDomain = 'content_analysis'

export type MiningPromptRefinementProfileStatus = 'draft' | 'published'

/** 相对旧版挖矿 prompt 的变异说明（模型可选返回；非字符级 diff） */
export type PromptDeltaSummary = {
  addedDimensions: string[]
  strengthenedAngles: string[]
  removedQuestions: string[]
  keptCoreQuestions: string[]
  whyThisMutation: string
}

/** 反推执行 JSON 输出形态（与协议一致） */
export type MiningPromptRefinementOutputSchema = {
  refinementMarkdown: 'string'
  candidateMiningPromptMarkdown: 'string'
  dimensionsToAdd: 'string[]'
  anglesToStrengthen: 'string[]'
  questionsToRemove: 'string[]'
  retrievalHints: 'string[]'
  /** 可选：与 promptDeltaSummary 对象对应，仅作文档/工艺编辑提示 */
  promptDeltaSummary?: 'object'
}

import type { AssetRef, AssetType } from './assetIdentity'

/** 挖矿 Prompt 反推工艺资产（非 MiningPreset，不自动发布） */
export type MiningPromptRefinementProfile = {
  id: string
  assetType?: AssetType
  key: string
  name: string
  description?: string
  targetDomain: RefinementTargetDomain
  systemPrompt: string
  userPromptTemplate: string
  outputFormat: 'json'
  outputSchema: MiningPromptRefinementOutputSchema
  status: MiningPromptRefinementProfileStatus
  version: number
  createdAt: string
  updatedAt: string
  origin: 'builtin' | 'user'
}

export const MINING_REFINEMENT_DEFAULT_OUTPUT_SCHEMA: MiningPromptRefinementOutputSchema = {
  refinementMarkdown: 'string',
  candidateMiningPromptMarkdown: 'string',
  dimensionsToAdd: 'string[]',
  anglesToStrengthen: 'string[]',
  questionsToRemove: 'string[]',
  retrievalHints: 'string[]',
  promptDeltaSummary: 'object',
}

/** POST /api/research/mining-prompt-refinements 响应 */
export type MiningPromptRefinementResult = {
  refinementMarkdown: string
  candidateMiningPromptMarkdown: string
  dimensionsToAdd: string[]
  anglesToStrengthen: string[]
  questionsToRemove: string[]
  retrievalHints: string[]
  promptDeltaSummary?: PromptDeltaSummary
  refinementProfileKey: string
  refinementProfileName: string
  refinementProfileVersion: number
  /** 本次作为进化基线的 MiningPreset */
  sourceMiningPresetKey?: string
  /** 基线 MiningPreset 展示名（与 sourceMiningPresetKey 配对） */
  sourceMiningPresetName?: string
  /** 统一来源引用（与既有 source*Key 字段并存） */
  sourceRefs?: AssetRef[]
  sourceSmeltPromptProfileKey?: string
  sourceSmeltPromptProfileVersion?: number
  sourceContentDimensionSchemaKey?: string
  sourceContentDimensionSchemaVersion?: number
  message: string
}
