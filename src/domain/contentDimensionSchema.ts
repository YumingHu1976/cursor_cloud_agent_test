/** 内容分析维度 key（单套 schema 内须唯一） */
export type ContentDimensionKey =
  | 'core_premise'
  | 'entry_hook'
  | 'retention_hook'
  | 'emotional_payoff'
  | 'payoff_structure'
  | 'opening_structure'
  | 'protagonist_response'
  | 'relationship_engine'
  | 'conflict_escalation'
  | 'refresh_lever'
  | 'sliceability'
  | 'platform_fit'

export const CONTENT_DIMENSION_KEYS: readonly ContentDimensionKey[] = [
  'core_premise',
  'entry_hook',
  'retention_hook',
  'emotional_payoff',
  'payoff_structure',
  'opening_structure',
  'protagonist_response',
  'relationship_engine',
  'conflict_escalation',
  'refresh_lever',
  'sliceability',
  'platform_fit',
] as const

export function isContentDimensionKey(s: string): s is ContentDimensionKey {
  return (CONTENT_DIMENSION_KEYS as readonly string[]).includes(s)
}

export type ContentDimensionItem = {
  key: ContentDimensionKey
  label: string
  description: string
  guidingQuestions: string[]
  isRequired: boolean
  sortOrder: number
}

import type { AssetType } from './assetIdentity'

export type ContentDimensionSchemaStatus = 'draft' | 'published'

export type ContentDimensionSchema = {
  id: string
  assetType?: AssetType
  key: string
  name: string
  description?: string
  domain: 'content_analysis'
  status: ContentDimensionSchemaStatus
  version: number
  items: ContentDimensionItem[]
  createdAt: string
  updatedAt: string
  origin: 'builtin' | 'user'
}

/** 熔炼结果区展示的轻量快照 */
export type ContentDimensionSchemaSnapshot = {
  key: string
  name: string
  version: number
  items: Array<{
    key: ContentDimensionKey
    label: string
    isRequired: boolean
    sortOrder: number
  }>
}
