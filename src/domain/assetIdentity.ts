/**
 * Phase I：统一资产 / 运行实例 / 来源引用的最小标识体系（与 server/normalizeResearchAssetIdentity.mjs 语义对齐）。
 *
 * 业务 key 仍须满足各 store 既有校验（如 ^[a-z][a-z0-9_]+$）；推荐用下划线前缀段表达语义，与概念前缀对应关系示例：
 * cs_ → corpus_source，mp_ → mining_preset，sp_ → smelt_prompt_profile，cds_ → content_dimension_schema，
 * mpr_ → mining_prompt_refinement_profile，mpc_ → mining_prompt_candidate，ebs_ → evaluation_benchmark_set。
 * 运行实例：mbr_（benchmark）、熔炼历史条目使用 UUID（runType 区分语义）。勿把 status/version 拼进 key。
 */

export type AssetType =
  | 'corpus_source'
  | 'mining_preset'
  | 'smelt_prompt_profile'
  | 'content_dimension_schema'
  | 'mining_prompt_refinement_profile'
  | 'mining_prompt_candidate'
  | 'evaluation_benchmark_set'

export type RunType = 'smelt_execution' | 'benchmark_run' | 'refinement_run' | 'corpus_query_run'

export type AssetRef = {
  assetType: AssetType
  key: string
  name?: string
  version?: number
}

/** 中文短标签（列表 / badge） */
export const ASSET_TYPE_LABEL_CN: Record<AssetType, string> = {
  corpus_source: '语料来源',
  mining_preset: '挖矿工艺',
  smelt_prompt_profile: '熔炼工艺',
  content_dimension_schema: '内容维度',
  mining_prompt_refinement_profile: '反推工艺',
  mining_prompt_candidate: '候选 Prompt',
  evaluation_benchmark_set: '评测基准',
}

export const RUN_TYPE_LABEL_CN: Record<RunType, string> = {
  smelt_execution: '熔炼运行',
  benchmark_run: 'Benchmark',
  refinement_run: '反推运行',
  corpus_query_run: '语料检索',
}

export function assetTypeLabel(assetType: AssetType): string {
  return ASSET_TYPE_LABEL_CN[assetType] || assetType
}

export function runTypeLabel(runType: RunType): string {
  return RUN_TYPE_LABEL_CN[runType] || runType
}

/** 列表角标：类型中文 + 可读 key 片段 */
export function buildAssetBadgeLabel(assetType: AssetType, key: string, name?: string): string {
  const k = String(key || '').trim() || '—'
  const base = `${assetTypeLabel(assetType)} · ${k}`
  const n = String(name || '').trim()
  return n ? `${base}（${n}）` : base
}

export function withDefaultAssetType<T extends { assetType?: AssetType }>(
  row: T,
  fallback: AssetType,
): T & { assetType: AssetType } {
  return { ...row, assetType: row.assetType ?? fallback }
}

export function toAssetRef(
  assetType: AssetType,
  key: string,
  meta?: { name?: string; version?: number },
): AssetRef | null {
  const k = String(key || '').trim()
  if (!k) return null
  return {
    assetType,
    key: k,
    ...(meta?.name ? { name: String(meta.name).trim() } : {}),
    ...(typeof meta?.version === 'number' && Number.isFinite(meta.version) ? { version: meta.version } : {}),
  }
}

/** 从 MiningPromptCandidate 已有来源字段推导 AssetRef[]（不落库也可用于展示） */
export function candidateFieldSourceRefs(c: {
  sourceRefinementProfileKey?: string
  sourceRefinementProfileVersion?: number
  sourceSmeltPromptProfileKey?: string
  sourceSmeltPromptProfileVersion?: number
  sourceContentDimensionSchemaKey?: string
  sourceContentDimensionSchemaVersion?: number
}): AssetRef[] {
  const refs: AssetRef[] = []
  const r1 = toAssetRef('mining_prompt_refinement_profile', String(c.sourceRefinementProfileKey || ''), {
    version: c.sourceRefinementProfileVersion,
  })
  if (r1) refs.push(r1)
  const r2 = toAssetRef('smelt_prompt_profile', String(c.sourceSmeltPromptProfileKey || ''), {
    version: c.sourceSmeltPromptProfileVersion,
  })
  if (r2) refs.push(r2)
  const r3 = toAssetRef('content_dimension_schema', String(c.sourceContentDimensionSchemaKey || ''), {
    version: c.sourceContentDimensionSchemaVersion,
  })
  if (r3) refs.push(r3)
  return refs
}
