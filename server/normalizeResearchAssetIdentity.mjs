/**
 * 研究侧资产 / 运行实例 / 来源引用：读取路径上的轻量 enrich（不写回 JSON，兼容旧数据）。
 * 字段名与 src/domain/assetIdentity.ts 保持一致。
 */

const ASSET_TYPE_CORPUS_SOURCE = 'corpus_source'
const ASSET_TYPE_MINING_PRESET = 'mining_preset'
const ASSET_TYPE_SMELT_PROMPT_PROFILE = 'smelt_prompt_profile'
const ASSET_TYPE_CONTENT_DIMENSION_SCHEMA = 'content_dimension_schema'
const ASSET_TYPE_MINING_PROMPT_REFINEMENT_PROFILE = 'mining_prompt_refinement_profile'
const ASSET_TYPE_MINING_PROMPT_CANDIDATE = 'mining_prompt_candidate'
const ASSET_TYPE_EVALUATION_BENCHMARK_SET = 'evaluation_benchmark_set'

const RUN_TYPE_SMELT_EXECUTION = 'smelt_execution'
const RUN_TYPE_BENCHMARK_RUN = 'benchmark_run'

function optStr(v) {
  const s = typeof v === 'string' ? v.trim() : ''
  return s || undefined
}

/**
 * @param {object} profile
 * @param {object} baselinePreset
 * @param {object} smeltExecution
 * @param {string} currentMiningPresetKey
 */
export function buildRefinementResponseSourceRefs(profile, baselinePreset, smeltExecution, currentMiningPresetKey) {
  /** @type {Array<{ assetType: string, key: string, name?: string, version?: number }>} */
  const refs = []
  const mpk = String(currentMiningPresetKey || '').trim()
  if (mpk) {
    refs.push({
      assetType: ASSET_TYPE_MINING_PRESET,
      key: mpk,
      ...(baselinePreset?.name ? { name: String(baselinePreset.name).trim() } : {}),
    })
  }
  if (profile?.key) {
    refs.push({
      assetType: ASSET_TYPE_MINING_PROMPT_REFINEMENT_PROFILE,
      key: String(profile.key).trim(),
      ...(profile?.name ? { name: String(profile.name).trim() } : {}),
      ...(typeof profile.version === 'number' && Number.isFinite(profile.version) ? { version: profile.version } : {}),
    })
  }
  const se = smeltExecution && typeof smeltExecution === 'object' ? smeltExecution : {}
  const sk = optStr(se.smeltPromptProfileKey)
  if (sk) {
    refs.push({
      assetType: ASSET_TYPE_SMELT_PROMPT_PROFILE,
      key: sk,
      ...(se.smeltPromptProfileName ? { name: String(se.smeltPromptProfileName).trim() } : {}),
      ...(typeof se.smeltPromptProfileVersion === 'number' && Number.isFinite(se.smeltPromptProfileVersion)
        ? { version: se.smeltPromptProfileVersion }
        : {}),
    })
  }
  const ck = optStr(se.contentDimensionSchemaKey)
  if (ck) {
    refs.push({
      assetType: ASSET_TYPE_CONTENT_DIMENSION_SCHEMA,
      key: ck,
      ...(se.contentDimensionSchemaName ? { name: String(se.contentDimensionSchemaName).trim() } : {}),
      ...(typeof se.contentDimensionSchemaVersion === 'number' && Number.isFinite(se.contentDimensionSchemaVersion)
        ? { version: se.contentDimensionSchemaVersion }
        : {}),
    })
  }
  return refs
}

/** @param {object} row */
export function enrichCorpusSource(row) {
  if (!row || typeof row !== 'object') return row
  return { ...row, assetType: row.assetType || ASSET_TYPE_CORPUS_SOURCE }
}

/** @param {object} row */
export function enrichMiningPreset(row) {
  if (!row || typeof row !== 'object') return row
  const ck = optStr(row.sourceMiningPromptCandidateKey)
  const cn = optStr(row.sourceMiningPromptCandidateName)
  /** @type {AssetRef[]} */
  const fromCandidate = []
  if (ck) {
    fromCandidate.push({
      assetType: ASSET_TYPE_MINING_PROMPT_CANDIDATE,
      key: ck,
      ...(cn ? { name: cn } : {}),
    })
  }
  const existing = Array.isArray(row.sourceRefs)
    ? row.sourceRefs.filter(
        (x) => x && typeof x === 'object' && String(x.assetType || '').trim() && String(x.key || '').trim(),
      )
    : []
  const merged = [...existing, ...fromCandidate]
  const dedup = []
  const seen = new Set()
  for (const r of merged) {
    const k = `${r.assetType}:${r.key}`
    if (seen.has(k)) continue
    seen.add(k)
    dedup.push(r)
  }
  return {
    ...row,
    assetType: row.assetType || ASSET_TYPE_MINING_PRESET,
    ...(dedup.length ? { sourceRefs: dedup } : {}),
  }
}

/** @param {object} row */
export function enrichSmeltPromptProfile(row) {
  if (!row || typeof row !== 'object') return row
  return { ...row, assetType: row.assetType || ASSET_TYPE_SMELT_PROMPT_PROFILE }
}

/** @param {object} row */
export function enrichContentDimensionSchema(row) {
  if (!row || typeof row !== 'object') return row
  return { ...row, assetType: row.assetType || ASSET_TYPE_CONTENT_DIMENSION_SCHEMA }
}

/** @param {object} row */
export function enrichMiningPromptRefinementProfile(row) {
  if (!row || typeof row !== 'object') return row
  return { ...row, assetType: row.assetType || ASSET_TYPE_MINING_PROMPT_REFINEMENT_PROFILE }
}

/** @param {object} row */
export function enrichMiningPromptCandidate(row) {
  if (!row || typeof row !== 'object') return row
  /** @type {AssetRef[]} */
  const refs = []
  const rk = optStr(row.sourceRefinementProfileKey)
  if (rk) {
    refs.push({
      assetType: ASSET_TYPE_MINING_PROMPT_REFINEMENT_PROFILE,
      key: rk,
      ...(typeof row.sourceRefinementProfileVersion === 'number' &&
      Number.isFinite(row.sourceRefinementProfileVersion)
        ? { version: row.sourceRefinementProfileVersion }
        : {}),
    })
  }
  const sk = optStr(row.sourceSmeltPromptProfileKey)
  if (sk) {
    refs.push({
      assetType: ASSET_TYPE_SMELT_PROMPT_PROFILE,
      key: sk,
      ...(typeof row.sourceSmeltPromptProfileVersion === 'number' &&
      Number.isFinite(row.sourceSmeltPromptProfileVersion)
        ? { version: row.sourceSmeltPromptProfileVersion }
        : {}),
    })
  }
  const ck = optStr(row.sourceContentDimensionSchemaKey)
  if (ck) {
    refs.push({
      assetType: ASSET_TYPE_CONTENT_DIMENSION_SCHEMA,
      key: ck,
      ...(typeof row.sourceContentDimensionSchemaVersion === 'number' &&
      Number.isFinite(row.sourceContentDimensionSchemaVersion)
        ? { version: row.sourceContentDimensionSchemaVersion }
        : {}),
    })
  }
  return {
    ...row,
    assetType: row.assetType || ASSET_TYPE_MINING_PROMPT_CANDIDATE,
    ...(refs.length ? { sourceRefs: refs } : {}),
  }
}

/** @param {object} row */
export function enrichEvaluationBenchmarkSet(row) {
  if (!row || typeof row !== 'object') return row
  return { ...row, assetType: row.assetType || ASSET_TYPE_EVALUATION_BENCHMARK_SET }
}

/** @param {object} entry smelt history 单条 */
export function enrichSmeltExecutionHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return entry
  const id = String(entry.id || '').trim()
  const ex = entry.execution && typeof entry.execution === 'object' ? { ...entry.execution } : entry.execution
  const execution =
    ex && typeof ex === 'object'
      ? { ...ex, runType: ex.runType || RUN_TYPE_SMELT_EXECUTION }
      : ex
  return {
    ...entry,
    runType: entry.runType || RUN_TYPE_SMELT_EXECUTION,
    runId: optStr(entry.runId) || id || undefined,
    execution,
  }
}

/** @param {object} run */
export function enrichMiningPromptBenchmarkRun(run) {
  if (!run || typeof run !== 'object') return run
  const id = String(run.id || '').trim()
  return {
    ...run,
    runType: run.runType || RUN_TYPE_BENCHMARK_RUN,
    runId: optStr(run.runId) || id || undefined,
  }
}
