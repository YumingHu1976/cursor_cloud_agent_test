import type { AssetRegistryEntry } from './assetRegistry'

export type CountDisplay = string

function safeParse(raw: string | null): unknown {
  if (raw == null || raw === '') return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function readArrayLength(key: string | undefined): number {
  if (!key) return 0
  const v = safeParse(localStorage.getItem(key))
  return Array.isArray(v) ? v.length : 0
}

function readStringNonempty(key: string | undefined): boolean {
  if (!key) return false
  const s = localStorage.getItem(key)
  return typeof s === 'string' && s.trim().length > 0
}

function readSelectedIdsActive(key: string | undefined): boolean {
  if (!key) return false
  const v = safeParse(localStorage.getItem(key)) as Record<string, unknown> | null
  if (!v || typeof v !== 'object') return false
  const agent = v.agentProfileId
  const tpl = v.promptTemplateId
  const rules = v.enabledForgeRuleIds
  const hasAgent = typeof agent === 'string' && agent.trim().length > 0
  const hasTpl = typeof tpl === 'string' && tpl.trim().length > 0
  const n = Array.isArray(rules) ? rules.length : 0
  return hasAgent || hasTpl || n > 0
}

function readRefinementDraftActive(key: string | undefined): boolean {
  if (!key) return false
  const v = safeParse(localStorage.getItem(key)) as { selectedArchiveIds?: unknown } | null
  if (!v || typeof v !== 'object') return false
  const ids = v.selectedArchiveIds
  return Array.isArray(ids) && ids.length > 0
}

function readObjectKeyExists(key: string | undefined): boolean {
  if (!key) return false
  return localStorage.getItem(key) != null
}

/** 单行「数量」列展示文案 */
export function formatCountForEntry(entry: AssetRegistryEntry): CountDisplay {
  const k = entry.storageKey
  switch (entry.countKind) {
    case 'array':
      return String(readArrayLength(k))
    case 'selected-ids-object':
      return readSelectedIdsActive(k) ? '已设置' : '未设置'
    case 'refinement-draft-object':
      return readRefinementDraftActive(k) ? '已选档案' : '未选'
    case 'string-exists':
      return readStringNonempty(k) ? '已存在' : '空'
    case 'playground-draft-object':
      return readObjectKeyExists(k) ? '已存在' : '未设置'
    case 'external-research':
      return '—'
    case 'mining-presets-api':
    case 'smelt-prompt-profiles-api':
    case 'content-dimension-schemas-api':
    case 'mining-prompt-refinement-profiles-api':
    case 'mining-prompt-candidates-api':
    case 'evaluation-benchmark-sets-api':
    case 'corpus-sources-api':
    case 'raw-mine-archives-api':
      return '—'
    default:
      return '—'
  }
}

export type ResearchJobsCountResult = { ok: true; n: number } | { ok: false }

export async function fetchResearchJobsCount(): Promise<ResearchJobsCountResult> {
  try {
    const resp = await fetch('/api/research/jobs')
    const json = (await resp.json()) as { ok?: boolean; data?: { items?: unknown[] } }
    if (!json?.ok || !Array.isArray(json.data?.items)) return { ok: false }
    return { ok: true, n: json.data!.items!.length }
  } catch {
    return { ok: false }
  }
}

function arrayCountForEntry(e: AssetRegistryEntry): number {
  if (e.countKind !== 'array' || !e.storageKey) return 0
  return readArrayLength(e.storageKey)
}

export function summarizeRegistryCounts(entries: AssetRegistryEntry[]) {
  let formalTypes = 0
  let draftTypes = 0
  let ephemeralTypes = 0
  let externalTypes = 0
  let closureFull = 0
  let formalRecords = 0
  let draftRecords = 0

  for (const e of entries) {
    if (e.tier === 'formal') {
      formalTypes += 1
      // 仅数组型 localStorage 正式资产计入「条数合计」；服务端 MiningPreset 等由页面单独拉取展示。
      if (e.countKind === 'array') formalRecords += arrayCountForEntry(e)
    } else if (e.tier === 'draft') {
      draftTypes += 1
      draftRecords += arrayCountForEntry(e)
    } else if (e.tier === 'ephemeral') ephemeralTypes += 1
    else if (e.tier === 'external') externalTypes += 1
    if (e.closure === '是') closureFull += 1
  }

  /** 有内容的页面态条数（粗粒度） */
  let ephemeralActive = 0
  for (const e of entries) {
    if (e.tier !== 'ephemeral') continue
    const d = formatCountForEntry(e)
    if (d !== '未设置' && d !== '未选' && d !== '空') ephemeralActive += 1
  }

  return {
    formalTypes,
    draftTypes,
    ephemeralTypes,
    externalTypes,
    closureFull,
    ephemeralActive,
    formalRecords,
    draftRecords,
  }
}
