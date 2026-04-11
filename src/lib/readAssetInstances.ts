/**
 * 资产总览页「实例级明细」：仅从 localStorage 读取，字段以 domain 模型为准。
 */
import type {
  AgentProfile,
  DecompositionResult,
  DimensionRefinement,
  PromptArchive,
  PromptArchiveDecomposition,
  ResearchTopicCandidateDraft,
} from '../domain/models'
import { RESEARCH_MANUAL_SOURCE_REFINEMENT_ID } from './researchManualConstants'
import {
  parseRawMineArchiveEnvelope,
  readResearchTopicCandidateDraftsFromStorage,
  readRuleCandidateDraftsFromStorage,
  readTemplateCandidateDraftsFromStorage,
} from './researchCandidateDedupe'
import {
  agentProfileRepo,
  decompositionRepo,
  dimensionRefinementRepo,
  forgeRuleRepo,
  promptArchiveDecompositionRepo,
  promptArchiveRepo,
  promptTemplateRepo,
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  selectedIdsRepo,
  templateCandidateDraftRepo,
} from '../storage/repos'

export type InstanceWireHint = 'ok' | 'orphan' | 'half-wired' | 'page-state-only'

export type AssetInstanceRow = {
  id: string
  label: string
  created_at: string
  updated_at: string
  storageKey: string
  relations: string
  wire: InstanceWireHint
  notes?: string
}

export const INSTANCE_CATALOG_IDS = [
  'agent_profile',
  'prompt_template',
  'forge_rule',
  'prompt_archive',
  'prompt_archive_decomposition',
  'dimension_refinement',
  'rule_candidate_draft',
  'template_candidate_draft',
  'research_topic_candidate_draft',
  'decomposition_result',
  'mining_preset',
  'raw_mine_archive',
] as const

export type InstanceCatalogId = (typeof INSTANCE_CATALOG_IDS)[number]

export type RawMineArchiveLinkCounts = { topic: number; rule: number; template: number }

/** 统计各 RawMineArchive id 在本地候选中的关联条数（选题看 raw_mine_archive_id；规则/模板看 envelope）。 */
export function buildRawMineArchiveCandidateCounts(): Record<string, RawMineArchiveLinkCounts> {
  const acc: Record<string, RawMineArchiveLinkCounts> = {}
  const bump = (id: string, k: keyof RawMineArchiveLinkCounts) => {
    if (!id) return
    if (!acc[id]) acc[id] = { topic: 0, rule: 0, template: 0 }
    acc[id][k] += 1
  }
  for (const t of readResearchTopicCandidateDraftsFromStorage()) {
    const id = t.raw_mine_archive_id?.trim()
    if (id) bump(id, 'topic')
  }
  for (const d of readRuleCandidateDraftsFromStorage()) {
    const p = parseRawMineArchiveEnvelope(d.raw_extraction_output)
    if (p) bump(p.archiveId, 'rule')
  }
  for (const d of readTemplateCandidateDraftsFromStorage()) {
    const p = parseRawMineArchiveEnvelope(d.raw_extraction_output)
    if (p) bump(p.archiveId, 'template')
  }
  return acc
}

/** 服务端 RawMineArchive 列表 → 资产总览「实例明细」行 */
export function mapRawMineArchivesToInstanceRows(
  archives: Array<{
    id: string
    title: string
    presetKey: string
    jobId: string
    runId: string
    status: string
    createdAt: string
    updatedAt: string
  }>,
  linkCounts?: Record<string, RawMineArchiveLinkCounts>,
): AssetInstanceRow[] {
  return archives.map((a) => {
    const c = linkCounts?.[a.id]
    const linkHint = c
      ? `本地候选：选题 ${c.topic} · 规则 ${c.rule} · 模板 ${c.template}`
      : '本地候选：0（可在原矿档案库一键生成）'
    return {
      id: a.id,
      label: a.title || '(无标题)',
      created_at: a.createdAt || '—',
      updated_at: a.updatedAt || '—',
      storageKey: 'server/data/rawMineArchives.json',
      relations:
        'MiningPreset → ResearchJob/run → RawMineArchive → 选题/规则/模板候选（手动）→ 提炼升格',
      wire: 'ok',
      notes: `preset=${a.presetKey} · job=${a.jobId} · run=${a.runId} · status=${a.status} · ${linkHint}`,
    }
  })
}

/** 服务端 MiningPreset 列表 → 资产总览「实例明细」行（无 localStorage 键） */
export function mapMiningPresetsToInstanceRows(
  presets: Array<{
    key: string
    name: string
    description?: string
    enabled?: boolean
    origin?: string
    createdAt?: string
    updatedAt?: string
  }>,
): AssetInstanceRow[] {
  return presets.map((p) => ({
    id: p.key,
    label: `${p.enabled === false ? '[停用] ' : ''}${p.name || p.key}`,
    created_at: p.createdAt || '—',
    updated_at: p.updatedAt || '—',
    storageKey: 'server/data/miningPresets.json（自建）+ researchPresets.mjs（内置）',
    relations: '挖矿模板 → 定时研究任务（presetKey）→ runs → RawMineArchive（原矿归档）/ 手动写入候选',
    wire: (p.origin === 'builtin' ? 'ok' : 'ok') as InstanceWireHint,
    notes: [p.origin ? `origin=${p.origin}` : null, p.description ? p.description.slice(0, 80) : null]
      .filter(Boolean)
      .join(' · ') || '—',
  }))
}

function tryParseResearchEnvelope(
  raw: string,
): { job?: { id?: string; name?: string }; run?: { runId?: string } } | null {
  if (!raw || !raw.trim().startsWith('{')) return null
  try {
    const j = JSON.parse(raw) as { source?: string; job?: { id?: string; name?: string }; run?: { runId?: string } }
    if (j?.source === 'research_manual') return j
  } catch {
    /* ignore */
  }
  return null
}

function safeJsonArray(key: string): unknown[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function readSelectedIds(): {
  agentProfileId: string | null
  promptTemplateId: string | null
  enabledForgeRuleIds: string[]
} {
  try {
    const raw = localStorage.getItem(selectedIdsRepo.storageKey)
    if (!raw) return { agentProfileId: null, promptTemplateId: null, enabledForgeRuleIds: [] }
    const v = JSON.parse(raw) as Record<string, unknown>
    const agentProfileId =
      typeof v?.agentProfileId === 'string' && v.agentProfileId.trim() ? v.agentProfileId.trim() : null
    const promptTemplateId =
      typeof v?.promptTemplateId === 'string' && v.promptTemplateId.trim() ? v.promptTemplateId.trim() : null
    const enabledForgeRuleIds = Array.isArray(v?.enabledForgeRuleIds)
      ? v.enabledForgeRuleIds.filter((x): x is string => typeof x === 'string')
      : []
    return { agentProfileId, promptTemplateId, enabledForgeRuleIds }
  } catch {
    return { agentProfileId: null, promptTemplateId: null, enabledForgeRuleIds: [] }
  }
}

export function readAssetInstanceRows(catalogId: InstanceCatalogId): AssetInstanceRow[] {
  if (catalogId === 'mining_preset' || catalogId === 'raw_mine_archive') return []

  const sel = readSelectedIds()
  const archiveIdSet = new Set(
    safeJsonArray(promptArchiveRepo.storageKey).map((x: any) => String(x?.id || '').trim()).filter(Boolean),
  )
  const refinementIdSet = new Set(
    safeJsonArray(dimensionRefinementRepo.storageKey)
      .map((x: any) => String(x?.id || '').trim())
      .filter(Boolean),
  )
  const profileIdSet = new Set(
    safeJsonArray(agentProfileRepo.storageKey).map((x: any) => String(x?.id || '').trim()).filter(Boolean),
  )
  const forgeIdSet = new Set(
    safeJsonArray(forgeRuleRepo.storageKey).map((x: any) => String(x?.id || '').trim()).filter(Boolean),
  )

  if (catalogId === 'agent_profile') {
    const key = agentProfileRepo.storageKey
    const list = safeJsonArray(key) as AgentProfile[]
    return list.map((p) => {
      const rel: string[] = []
      if (sel.agentProfileId === p.id) rel.push('锻造台 selectedIds.agentProfileId')
      if (safeJsonArray(promptTemplateRepo.storageKey).some((t: any) => t?.agent_profile_id === p.id)) {
        rel.push('被 PromptTemplate.agent_profile_id 引用')
      }
      const wire: InstanceWireHint =
        rel.length === 0 && list.length > 1 ? 'page-state-only' : rel.length > 0 ? 'ok' : 'page-state-only'
      return {
        id: p.id,
        label: p.name || '(未命名)',
        created_at: p.created_at || '—',
        updated_at: p.updated_at || '—',
        storageKey: key,
        relations: rel.join('；') || '（无已知下游引用）',
        wire,
        notes: p.category ? `category: ${p.category}` : undefined,
      }
    })
  }

  if (catalogId === 'prompt_template') {
    const key = promptTemplateRepo.storageKey
    const list = promptTemplateRepo.normalizeList(safeJsonArray(key))
    return list.map((t) => {
      const rel: string[] = []
      if (sel.promptTemplateId === t.id) rel.push('锻造台 selectedIds.promptTemplateId')
      const ap = t.agent_profile_id?.trim()
      if (ap) {
        if (profileIdSet.has(ap)) rel.push(`agent_profile_id → ${ap}`)
        else rel.push(`agent_profile_id → ${ap}（缺失）`)
      }
      const dr = Array.isArray(t.default_rule_ids) ? t.default_rule_ids : []
      const missing = dr.filter((id) => !forgeIdSet.has(id))
      if (dr.length) rel.push(`default_rule_ids: ${dr.length} 条${missing.length ? `（${missing.length} 条 id 不在规则库）` : ''}`)
      const lineage: string[] = []
      if (t.promoted_from_candidate_draft_id) {
        lineage.push(
          `升格自 ${t.promoted_from_candidate_type ?? '候选'} id=${t.promoted_from_candidate_draft_id}`,
        )
      }
      if (t.source_research_job_id || t.source_research_run_id) {
        lineage.push(
          `research job=${t.source_research_job_id ?? '—'} · run=${t.source_research_run_id ?? '—'}`,
        )
      }
      let wire: InstanceWireHint = 'ok'
      if (missing.length) wire = 'half-wired'
      else if (ap && !profileIdSet.has(ap)) wire = 'half-wired'
      const fromCandidate = Boolean(t.promoted_from_candidate_draft_id)
      return {
        id: t.id,
        label: `${fromCandidate ? '[升格] ' : ''}${t.name || '(未命名)'}`,
        created_at: t.created_at || '—',
        updated_at: t.updated_at || '—',
        storageKey: key,
        relations: [...rel, ...lineage].join('；') || 'structure_blocks 条数：' + String((t.structure_blocks || []).length),
        wire,
        notes: [
          `stage: ${t.stage || '—'} · blocks: ${(t.structure_blocks || []).length}`,
          t.promoted_at ? `promoted_at: ${t.promoted_at}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    })
  }

  if (catalogId === 'forge_rule') {
    const key = forgeRuleRepo.storageKey
    const list = forgeRuleRepo.normalizeList(safeJsonArray(key))
    return list.map((r) => {
      const rel: string[] = []
      if (sel.enabledForgeRuleIds.includes(r.id)) rel.push('锻造台 enabledForgeRuleIds')
      const refByTpl = safeJsonArray(promptTemplateRepo.storageKey).filter((t: any) =>
        Array.isArray(t?.default_rule_ids) ? t.default_rule_ids.includes(r.id) : false,
      ).length
      if (refByTpl) rel.push(`被 ${refByTpl} 个 PromptTemplate.default_rule_ids 引用`)
      if (r.promoted_from_candidate_draft_id) {
        rel.push(
          `升格自 ${r.promoted_from_candidate_type ?? '候选'} id=${r.promoted_from_candidate_draft_id}`,
        )
      }
      if (r.source_research_job_id || r.source_research_run_id) {
        rel.push(
          `research job=${r.source_research_job_id ?? '—'} · run=${r.source_research_run_id ?? '—'}`,
        )
      }
      const wire: InstanceWireHint = rel.length ? 'ok' : 'page-state-only'
      const fromCandidate = Boolean(r.promoted_from_candidate_draft_id)
      return {
        id: r.id,
        label: `${fromCandidate ? '[升格] ' : ''}${r.name || '(未命名规则)'}`,
        created_at: r.created_at || '—',
        updated_at: r.updated_at || '—',
        storageKey: key,
        relations: rel.join('；') || '（未勾选、未被模板默认引用）',
        wire,
        notes: [
          `${r.rule_type} · ${r.target_position}`,
          r.promoted_at ? `promoted_at: ${r.promoted_at}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    })
  }

  if (catalogId === 'prompt_archive') {
    const key = promptArchiveRepo.storageKey
    const list = safeJsonArray(key) as PromptArchive[]
    return list.map((a) => {
      const hasDec = safeJsonArray(promptArchiveDecompositionRepo.storageKey).some(
        (d: any) => d?.archive_id === a.id,
      )
      const rel: string[] = []
      if (hasDec) rel.push('存在 PromptArchiveDecomposition')
      const inRefine = safeJsonArray(dimensionRefinementRepo.storageKey).some((dr: any) =>
        Array.isArray(dr?.archive_ids) ? dr.archive_ids.includes(a.id) : false,
      )
      if (inRefine) rel.push('被 DimensionRefinement.archive_ids 引用')
      return {
        id: a.id,
        label: a.title || '(无标题)',
        created_at: a.created_at || '—',
        updated_at: a.updated_at || '—',
        storageKey: key,
        relations: rel.join('；') || '（尚无拆解/提炼引用）',
        wire: rel.length ? 'ok' : 'page-state-only',
        notes: `category: ${a.category || '—'}`,
      }
    })
  }

  if (catalogId === 'prompt_archive_decomposition') {
    const key = promptArchiveDecompositionRepo.storageKey
    const list = safeJsonArray(key) as PromptArchiveDecomposition[]
    return list.map((d) => {
      const okArc = archiveIdSet.has(d.archive_id)
      return {
        id: d.archive_id,
        label: `拆解 → 档案 ${d.archive_id.slice(0, 8)}…`,
        created_at: '—',
        updated_at: d.updated_at || '—',
        storageKey: key,
        relations: okArc ? `archive_id 存在于档案库` : `archive_id 在档案库中不存在`,
        wire: okArc ? 'ok' : 'orphan',
        notes: d.decomposition_notes ? `notes: ${d.decomposition_notes.slice(0, 80)}…` : undefined,
      }
    })
  }

  if (catalogId === 'dimension_refinement') {
    const key = dimensionRefinementRepo.storageKey
    const list = safeJsonArray(key) as DimensionRefinement[]
    return list.map((r) => {
      const ids = Array.isArray(r.archive_ids) ? r.archive_ids : []
      const missing = ids.filter((id) => !archiveIdSet.has(id))
      return {
        id: r.id,
        label: r.title || '(无标题)',
        created_at: r.created_at || '—',
        updated_at: r.updated_at || '—',
        storageKey: key,
        relations: `dimension=${r.dimension} · archive_ids=${ids.length} 条`,
        wire: missing.length ? 'half-wired' : 'ok',
        notes:
          missing.length > 0
            ? `缺失档案 id: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}`
            : `summary: ${(r.summary || '').slice(0, 60)}${(r.summary || '').length > 60 ? '…' : ''}`,
      }
    })
  }

  if (catalogId === 'rule_candidate_draft') {
    const key = ruleCandidateDraftRepo.storageKey
    const list = ruleCandidateDraftRepo.normalizeList(safeJsonArray(key))
    return list.map((d) => {
      const env = tryParseResearchEnvelope(d.raw_extraction_output)
      const rawMine = parseRawMineArchiveEnvelope(d.raw_extraction_output)
      const fromResearch =
        Boolean(env) || d.source_refinement_id === RESEARCH_MANUAL_SOURCE_REFINEMENT_ID
      const okRef = refinementIdSet.has(d.source_refinement_id)
      const ev = Array.isArray(d.evidence_archive_ids) ? d.evidence_archive_ids : []
      const evMiss = ev.filter((id) => !archiveIdSet.has(id))
      let wire: InstanceWireHint = 'ok'
      if (fromResearch) wire = 'half-wired'
      else if (!okRef) wire = 'orphan'
      else if (evMiss.length) wire = 'half-wired'
      const relRawMine = rawMine
        ? `原矿档案 → 候选 · archiveId=${rawMine.archiveId} · preset=${rawMine.presetKey ?? '—'}`
        : ''
      const relResearch = env
        ? `定时研究 run 直写候选 · job=${env.job?.id ?? '—'} · run=${env.run?.runId ?? '—'}`
        : fromResearch && !rawMine
          ? '研究路径候选（无 envelope）'
          : ''
      const promote =
        d.status === 'promoted' && d.promoted_to_formal_id
          ? `→ 正式 ForgeRule id=${d.promoted_to_formal_id}`
          : d.status === 'promoted'
            ? 'status=promoted（未记录 promoted_to_formal_id，可能为旧数据）'
            : ''
      return {
        id: d.id,
        label: `[${d.status}] ${d.title || '(无标题)'}`,
        created_at: d.created_at || '—',
        updated_at: d.updated_at || '—',
        storageKey: key,
        relations: [
          relRawMine,
          relResearch,
          `source_refinement_id=${(d.source_refinement_id || '').slice(0, 12)}… · status=${d.status}`,
          promote,
        ]
          .filter(Boolean)
          .join(' · '),
        wire,
        notes: evMiss.length
          ? `evidence 缺失档案: ${evMiss.length} 条`
          : fromResearch
            ? (d.raw_extraction_output || '').slice(0, 120) + ((d.raw_extraction_output || '').length > 120 ? '…' : '')
            : `evidence_archives: ${ev.length} 条`,
      }
    })
  }

  if (catalogId === 'template_candidate_draft') {
    const key = templateCandidateDraftRepo.storageKey
    const list = templateCandidateDraftRepo.normalizeList(safeJsonArray(key))
    return list.map((d) => {
      const env = tryParseResearchEnvelope(d.raw_extraction_output)
      const rawMine = parseRawMineArchiveEnvelope(d.raw_extraction_output)
      const fromResearch =
        Boolean(env) || d.source_refinement_id === RESEARCH_MANUAL_SOURCE_REFINEMENT_ID
      const okRef = refinementIdSet.has(d.source_refinement_id)
      const ev = Array.isArray(d.evidence_archive_ids) ? d.evidence_archive_ids : []
      const evMiss = ev.filter((id) => !archiveIdSet.has(id))
      let wire: InstanceWireHint = 'ok'
      if (fromResearch) wire = 'half-wired'
      else if (!okRef) wire = 'orphan'
      else if (evMiss.length) wire = 'half-wired'
      const relRawMine = rawMine
        ? `原矿档案 → 候选 · archiveId=${rawMine.archiveId} · preset=${rawMine.presetKey ?? '—'}`
        : ''
      const relResearch = env
        ? `定时研究 run 直写候选 · job=${env.job?.id ?? '—'} · run=${env.run?.runId ?? '—'}`
        : fromResearch && !rawMine
          ? '研究路径候选（无 envelope）'
          : ''
      const promote =
        d.status === 'promoted' && d.promoted_to_formal_id
          ? `→ 正式 PromptTemplate id=${d.promoted_to_formal_id}`
          : d.status === 'promoted'
            ? 'status=promoted（未记录 promoted_to_formal_id）'
            : ''
      return {
        id: d.id,
        label: `[${d.status}] ${d.title || '(无标题)'}`,
        created_at: d.created_at || '—',
        updated_at: d.updated_at || '—',
        storageKey: key,
        relations: [
          relRawMine,
          relResearch,
          `source_refinement_id=${(d.source_refinement_id || '').slice(0, 12)}… · status=${d.status}`,
          promote,
        ]
          .filter(Boolean)
          .join(' · '),
        wire,
        notes: evMiss.length
          ? `evidence 缺失档案: ${evMiss.length} 条`
          : fromResearch
            ? (d.raw_extraction_output || '').slice(0, 120) + ((d.raw_extraction_output || '').length > 120 ? '…' : '')
            : undefined,
      }
    })
  }

  if (catalogId === 'research_topic_candidate_draft') {
    const key = researchTopicCandidateDraftRepo.storageKey
    const list = safeJsonArray(key) as ResearchTopicCandidateDraft[]
    return list.map((t) => {
      const rawMineId = t.raw_mine_archive_id?.trim()
      const relRaw = rawMineId
        ? `原矿档案 → 选题候选 · rawMineArchiveId=${rawMineId}`
        : '定时研究 run 直写（无 raw_mine_archive_id）'
      return {
        id: t.id,
        label: `[${t.status}] ${t.title || '(无标题)'}`,
        created_at: t.created_at || '—',
        updated_at: t.updated_at || '—',
        storageKey: key,
        relations: `${relRaw} · job=${t.source_job_id} · run=${t.source_run_id} · at=${t.source_run_at || '—'} · status=${t.status}`,
        wire: 'half-wired' as InstanceWireHint,
        notes: [
          t.summary ? `summary: ${t.summary.slice(0, 80)}${t.summary.length > 80 ? '…' : ''}` : null,
          t.source_excerpt
            ? `excerpt: ${t.source_excerpt.slice(0, 60)}${t.source_excerpt.length > 60 ? '…' : ''}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ') || '—',
      }
    })
  }

  if (catalogId === 'decomposition_result') {
    const key = decompositionRepo.storageKey
    const list = safeJsonArray(key) as DecompositionResult[]
    return list.map((r) => {
      const title = r.title?.value || ''
      const src = r.title?.source || ''
      return {
        id: r.id,
        label: title || '(无 title.value)',
        created_at: r.created_at || '—',
        updated_at: r.updated_at || '—',
        storageKey: key,
        relations: `source_text 长度 ${(r.source_text || '').length} · title.source=${src}`,
        wire: 'half-wired',
        notes: '与 PromptArchive 链无自动关联；字段多为启发式/占位',
      }
    })
  }

  return []
}

export function wireHintLabel(w: InstanceWireHint) {
  switch (w) {
    case 'ok':
      return 'ok'
    case 'orphan':
      return 'orphan'
    case 'half-wired':
      return 'half-wired'
    case 'page-state-only':
      return 'page-state-only'
    default:
      return w
  }
}
