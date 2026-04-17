import type {
  AgentProfile,
  PromptTemplate,
  PromptBlockType,
  ForgeRule,
  ForgeRuleTargetPosition,
  ForgeRuleType,
  PromotedFromCandidateType,
  DecompositionResult,
  PromptArchive,
  PromptArchiveDecomposition,
  PromptDimensionRecord,
  PromptDimensionRelation,
  PromptDimensionTerm,
  PromptDimensionTermSource,
  TextToImagePromptDimension,
  RenderSnapshot,
  RenderConfig,
  JimengParams,
  TextToImageSettings,
  DimensionRefinement,
  RefinementDimension,
  RuleCandidateDraft,
  ResearchTopicCandidateDraft,
  TemplateCandidateDraft,
  DraftStatus,
} from '../domain/models'
import { normalizeRenderConfig } from '../services/textToImage/renderEngine'
import { normalizeJimengParams } from '../services/textToImage/engineAdapters/jimengAdapter'
import { STYLE_PRESETS } from '../services/textToImage/stylePresets'

function nowIso() {
  return new Date().toISOString()
}

function newId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return (crypto as any).randomUUID()
  }
  return `id_${Math.random().toString(16).slice(2)}_${Date.now()}`
}

export const TEXT_TO_IMAGE_DIMENSIONS: TextToImagePromptDimension[] = [
  'style',
  'perspective',
  'subject',
  'background',
  'details',
  'lighting',
  'quality',
]

export function normalizePromptTermName(raw: unknown) {
  const s = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^["']|["']$/g, '')
  // 允许用户写入权重语法/短语；这里只做最小清洗
  return s.replace(/^[,\s]+|[,\s]+$/g, '').trim()
}

export function promptTermKey(dimension: TextToImagePromptDimension, name: string) {
  return `${dimension}::${normalizePromptTermName(name).toLowerCase()}`
}

/**
 * score = weight * log(usage_count + 1)
 * - 用于展示排序与推荐排序
 */
export function promptTermScore(weight: number, usage_count: number) {
  const w = Number(weight)
  const u = Number(usage_count)
  const ww = Number.isFinite(w) ? w : 1
  const uu = Number.isFinite(u) ? Math.max(0, u) : 0
  return ww * Math.log(uu + 1)
}

function normalizePromptDimension(v: any): TextToImagePromptDimension {
  const s = String(v ?? '').trim()
  return (TEXT_TO_IMAGE_DIMENSIONS.includes(s as any) ? s : 'subject') as TextToImagePromptDimension
}

function normalizePromptTermSource(v: any): PromptDimensionTermSource {
  return v === 'ai_split' || v === 'ai_generate' || v === 'ai_enhance' || v === 'manual' ? v : 'manual'
}

export const agentProfileRepo = {
  storageKey: 'storyforge.agentProfiles.v1',
  createEmpty(): AgentProfile {
    const t = nowIso()
    return {
      id: newId(),
      name: '',
      category: '',
      description: '',
      role_definition: '',
      authority_source: '',
      core_skills: [],
      style_features: [],
      boundaries: '',
      forbidden_items: '',
      output_requirements: '',
      retrieval_requirements: '',
      is_active: true,
      source_prompt_text: '',
      created_at: t,
      updated_at: t,
    }
  },
  normalize(x: any): AgentProfile {
    const t = nowIso()
    return {
      id: typeof x?.id === 'string' ? x.id : newId(),
      name: typeof x?.name === 'string' ? x.name : '',
      category: typeof x?.category === 'string' ? x.category : '',
      description: typeof x?.description === 'string' ? x.description : '',
      role_definition: typeof x?.role_definition === 'string' ? x.role_definition : '',
      authority_source: typeof x?.authority_source === 'string' ? x.authority_source : '',
      core_skills: Array.isArray(x?.core_skills) ? x.core_skills.filter((s: any) => typeof s === 'string') : [],
      style_features: Array.isArray(x?.style_features) ? x.style_features.filter((s: any) => typeof s === 'string') : [],
      boundaries: typeof x?.boundaries === 'string' ? x.boundaries : '',
      forbidden_items: typeof x?.forbidden_items === 'string' ? x.forbidden_items : '',
      output_requirements: typeof x?.output_requirements === 'string' ? x.output_requirements : '',
      retrieval_requirements: typeof x?.retrieval_requirements === 'string' ? x.retrieval_requirements : '',
      is_active: typeof x?.is_active === 'boolean' ? x.is_active : true,
      source_prompt_text: typeof x?.source_prompt_text === 'string' ? x.source_prompt_text : '',
      created_at: typeof x?.created_at === 'string' ? x.created_at : t,
      updated_at: typeof x?.updated_at === 'string' ? x.updated_at : t,
    }
  },
  normalizeList(list: any): AgentProfile[] {
    if (!Array.isArray(list)) return []
    return list.map((x) => this.normalize(x))
  },
}

export const promptTemplateRepo = {
  storageKey: 'storyforge.promptTemplates.v1',
  createEmpty(): PromptTemplate {
    const t = nowIso()
    return {
      id: newId(),
      name: '',
      stage: '',
      agent_profile_id: undefined,
      default_rule_ids: [],
      structure_blocks: [],
      created_at: t,
      updated_at: t,
    }
  },
  normalize(x: any): PromptTemplate {
    const t = nowIso()
    const agent_profile_id =
      typeof x?.agent_profile_id === 'string' && x.agent_profile_id.trim()
        ? x.agent_profile_id.trim()
        : undefined
    const default_rule_ids = Array.isArray(x?.default_rule_ids)
      ? x.default_rule_ids.filter((id: any) => typeof id === 'string' && id.trim()).map((id: string) => id.trim())
      : []
    const pid =
      typeof x?.promoted_from_candidate_draft_id === 'string' && x.promoted_from_candidate_draft_id.trim()
        ? x.promoted_from_candidate_draft_id.trim()
        : undefined
    const ptypeRaw = x?.promoted_from_candidate_type
    const promoted_from_candidate_type: PromotedFromCandidateType | undefined =
      ptypeRaw === 'template_candidate_draft' ? 'template_candidate_draft' : undefined
    const pat =
      typeof x?.promoted_at === 'string' && x.promoted_at.trim() ? x.promoted_at.trim() : undefined
    const srj =
      typeof x?.source_research_job_id === 'string' && x.source_research_job_id.trim()
        ? x.source_research_job_id.trim()
        : undefined
    const srr =
      typeof x?.source_research_run_id === 'string' && x.source_research_run_id.trim()
        ? x.source_research_run_id.trim()
        : undefined
    return {
      id: typeof x?.id === 'string' ? x.id : newId(),
      name: typeof x?.name === 'string' ? x.name : '',
      stage: typeof x?.stage === 'string' ? x.stage : '',
      agent_profile_id,
      default_rule_ids,
      structure_blocks: Array.isArray(x?.structure_blocks) ? x.structure_blocks : [],
      promoted_from_candidate_draft_id: pid,
      promoted_from_candidate_type: promoted_from_candidate_type,
      promoted_at: pat,
      source_research_job_id: srj,
      source_research_run_id: srr,
      created_at: typeof x?.created_at === 'string' ? x.created_at : t,
      updated_at: typeof x?.updated_at === 'string' ? x.updated_at : t,
    }
  },
  normalizeList(list: any): PromptTemplate[] {
    if (!Array.isArray(list)) return []
    return list.map((x) => this.normalize(x))
  },
  defaultBlockTitle(blockType: PromptBlockType) {
    switch (blockType) {
      case 'role':
        return '角色（role）'
      case 'skills':
        return '技能（skills）'
      case 'style':
        return '风格（style）'
      case 'constraints':
        return '约束（constraints）'
      case 'output':
        return '输出（output）'
      case 'retrieval':
        return '检索（retrieval）'
    }
  },
  createBlock(block_type: PromptBlockType) {
    return {
      id: newId(),
      block_type,
      title: this.defaultBlockTitle(block_type),
      content: '',
    }
  },
}

export const selectedIdsRepo = {
  storageKey: 'storyforge.selectedIds.v1',
}

export const promptDimensionTermRepo = {
  storageKey: 'storyforge.promptDimensionTerms.v1',
  createEmpty(dimension: TextToImagePromptDimension = 'subject'): PromptDimensionTerm {
    const t = nowIso()
    return {
      id: newId(),
      name: '',
      dimension,
      weight: 1,
      usage_count: 0,
      source: 'manual',
      active: true,
      created_at: t,
      updated_at: t,
    }
  },
  normalize(raw: any): PromptDimensionTerm {
    const t = nowIso()
    const created = typeof raw?.created_at === 'string' ? raw.created_at : t
    const updated = typeof raw?.updated_at === 'string' ? raw.updated_at : created
    const weightNum = Number(raw?.weight)
    const usageNum = Number(raw?.usage_count)
    return {
      id: typeof raw?.id === 'string' ? raw.id : newId(),
      name: normalizePromptTermName(raw?.name),
      dimension: normalizePromptDimension(raw?.dimension),
      weight: Number.isFinite(weightNum) ? weightNum : 1,
      usage_count: Number.isFinite(usageNum) ? Math.max(0, Math.floor(usageNum)) : 0,
      source: normalizePromptTermSource(raw?.source),
      active: typeof raw?.active === 'boolean' ? raw.active : true,
      is_ai_generated: typeof raw?.is_ai_generated === 'boolean' ? raw.is_ai_generated : undefined,
      is_style_locked: typeof raw?.is_style_locked === 'boolean' ? raw.is_style_locked : undefined,
      created_at: created,
      updated_at: updated,
    }
  },
  normalizeList(list: any): PromptDimensionTerm[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
}

/**
 * 在内存列表中更新单条提示词维度（人工纠偏）。
 * - 仅当 dimension 实际变化时更新 updated_at
 * - 不改动 id / weight / usage_count / source 等字段
 */
export function updatePromptDimensionTerm(
  list: unknown,
  id: string,
  patch: Partial<Pick<PromptDimensionTerm, 'dimension'>>,
): PromptDimensionTerm[] {
  const terms = promptDimensionTermRepo.normalizeList(list)
  const tid = String(id || '').trim()
  const dim = patch.dimension
  if (!tid || !dim || !TEXT_TO_IMAGE_DIMENSIONS.includes(dim)) return terms
  const now = nowIso()
  return terms.map((t) => {
    if (t.id !== tid) return t
    if (t.dimension === dim) return t
    return { ...t, dimension: dim, updated_at: now }
  })
}

/**
 * 批量将选中 id 的词条移动到目标维度（人工纠偏）。
 * - 仅当 dimension 实际变化时更新 updated_at
 */
export function batchMovePromptDimensionTerms(
  list: unknown,
  ids: string[],
  targetDimension: TextToImagePromptDimension,
): PromptDimensionTerm[] {
  const terms = promptDimensionTermRepo.normalizeList(list)
  if (!TEXT_TO_IMAGE_DIMENSIONS.includes(targetDimension)) return terms
  const idSet = new Set((Array.isArray(ids) ? ids : []).map((x) => String(x || '').trim()).filter(Boolean))
  if (!idSet.size) return terms
  const now = nowIso()
  return terms.map((t) => {
    if (!idSet.has(t.id)) return t
    if (t.dimension === targetDimension) return t
    return { ...t, dimension: targetDimension, updated_at: now }
  })
}

// =============================================================================
// text_to_image 迁移：subject 语义净化（v2）
// - 将错误 subject（外观/表情/穿搭等）迁移到 details
// - 补齐基础 subject 词
// - 只执行一次（localStorage 标记）
// =============================================================================

const TEXT_TO_IMAGE_MIGRATION_V2_KEY = 'text_to_image_migration_v2_subject_split_done'

function subjectLooksLikeDetails(name: string) {
  const s = String(name || '').trim()
  if (!s) return false
  // 轻量关键词命中：只要混入这些外观/表情/穿搭/身材描述，就判定应属于 details
  const needles = [
    '发',
    '长发',
    '短发',
    '表情',
    '眼神',
    '身材',
    '腿',
    '身高',
    '肤',
    '皮肤',
    '穿',
    '衣',
    '裙',
    '鞋',
    '曲线',
    '比例',
  ]
  return needles.some((k) => k && s.includes(k))
}

export function migrateSubjectTermsToDetails() {
  try {
    if (localStorage.getItem(TEXT_TO_IMAGE_MIGRATION_V2_KEY) === 'true') return { ok: true, moved: 0, addedBase: 0 }

    let raw: unknown = []
    try {
      raw = JSON.parse(localStorage.getItem(promptDimensionTermRepo.storageKey) || '[]')
    } catch {
      raw = []
    }

    const now = nowIso()
    const terms = promptDimensionTermRepo.normalizeList(raw)
    let moved = 0

    const next = terms.map((t) => {
      if (t.dimension !== 'subject') return t
      if (!subjectLooksLikeDetails(t.name)) return t
      moved += 1
      return { ...t, dimension: 'details' as const, updated_at: now }
    })

    // 补齐基础主体词（若不存在则新增）
    const baseSubjects = ['美女', '少女', '男生', '儿童', '猫', '狗', '仓鼠', '机器人', '机甲', '产品']
    const has = new Set(next.filter((t) => t.dimension === 'subject').map((t) => normalizePromptTermName(t.name)))
    let addedBase = 0
    let final = next
    for (const name of baseSubjects) {
      const nm = normalizePromptTermName(name)
      if (!nm || has.has(nm)) continue
      const shell = promptDimensionTermRepo.createEmpty('subject')
      const term: PromptDimensionTerm = {
        ...shell,
        name: nm,
        dimension: 'subject',
        source: 'manual',
        weight: 1,
        usage_count: 0,
        active: true,
        created_at: now,
        updated_at: now,
      }
      final = [term, ...final]
      has.add(nm)
      addedBase += 1
    }

    try {
      localStorage.setItem(promptDimensionTermRepo.storageKey, JSON.stringify(final))
      localStorage.setItem(TEXT_TO_IMAGE_MIGRATION_V2_KEY, 'true')
      localStorage.setItem('text_to_image_migration_v2_subject_split_stats', JSON.stringify({ moved, addedBase, at: now }))
    } catch {
      /* ignore */
    }

    // eslint-disable-next-line no-console
    console.info('[text_to_image][migration] subject→details done', { moved, addedBase })
    return { ok: true, moved, addedBase }
  } catch {
    return { ok: false, moved: 0, addedBase: 0 }
  }
}

// 在前端首次加载 repos 模块时触发一次迁移（幂等 + 标记）
try {
  // localStorage 仅在浏览器环境存在
  if (typeof localStorage !== 'undefined') migrateSubjectTermsToDetails()
} catch {
  // ignore
}

export const promptDimensionRecordRepo = {
  storageKey: 'storyforge.promptDimensionRecords.v1',
  createEmpty(original_prompt: string): PromptDimensionRecord {
    const t = nowIso()
    return {
      id: newId(),
      original_prompt: String(original_prompt || '').trim(),
      style_text: '',
      perspective_text: '',
      subject_text: '',
      background_text: '',
      details_text: '',
      lighting_text: '',
      quality_text: '',
      created_at: t,
      updated_at: t,
    }
  },
  normalize(raw: any): PromptDimensionRecord {
    const t = nowIso()
    const created = typeof raw?.created_at === 'string' ? raw.created_at : t
    const updated = typeof raw?.updated_at === 'string' ? raw.updated_at : created
    const str = (k: string) => String(raw?.[k] ?? '').trim()
    return {
      id: typeof raw?.id === 'string' ? raw.id : newId(),
      original_prompt: str('original_prompt'),
      style_text: str('style_text'),
      perspective_text: str('perspective_text'),
      subject_text: str('subject_text'),
      background_text: str('background_text'),
      details_text: str('details_text'),
      lighting_text: str('lighting_text'),
      quality_text: str('quality_text'),
      created_at: created,
      updated_at: updated,
    }
  },
  normalizeList(list: any): PromptDimensionRecord[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
}

function relationKey(a: string, b: string) {
  const aa = String(a || '').trim()
  const bb = String(b || '').trim()
  if (!aa || !bb || aa === bb) return ''
  return aa < bb ? `${aa}::${bb}` : `${bb}::${aa}`
}

export const promptDimensionRelationRepo = {
  storageKey: 'storyforge.promptDimensionRelations.v1',
  normalize(raw: any): PromptDimensionRelation {
    const t = nowIso()
    const a = typeof raw?.term_a_id === 'string' ? raw.term_a_id.trim() : ''
    const b = typeof raw?.term_b_id === 'string' ? raw.term_b_id.trim() : ''
    const k = relationKey(a, b)
    const [aa, bb] = k ? k.split('::') : [a, b]
    const c = Number(raw?.co_occurrence)
    return {
      id: typeof raw?.id === 'string' ? raw.id : newId(),
      term_a_id: aa || '',
      term_b_id: bb || '',
      co_occurrence: Number.isFinite(c) ? Math.max(0, Math.floor(c)) : 0,
      updated_at: typeof raw?.updated_at === 'string' ? raw.updated_at : t,
    }
  },
  normalizeList(list: any): PromptDimensionRelation[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x)).filter((r) => r.term_a_id && r.term_b_id && r.term_a_id !== r.term_b_id)
  },
  /**
   * 同一次出现的 termIds，两两共现 +1（无向边）
   */
  learnCooccurrence(prev: PromptDimensionRelation[], termIds: string[]) {
    const ids = Array.from(new Set((Array.isArray(termIds) ? termIds : []).map((x) => String(x || '').trim()).filter(Boolean)))
    if (ids.length < 2) return prev
    const now = nowIso()
    const next = this.normalizeList(prev)
    const idxByKey = new Map<string, number>()
    for (let i = 0; i < next.length; i++) {
      idxByKey.set(relationKey(next[i].term_a_id, next[i].term_b_id), i)
    }
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const k = relationKey(ids[i], ids[j])
        if (!k) continue
        const idx = idxByKey.get(k)
        if (idx === undefined) {
          const [a, b] = k.split('::')
          next.push({ id: newId(), term_a_id: a, term_b_id: b, co_occurrence: 1, updated_at: now })
          idxByKey.set(k, next.length - 1)
        } else {
          const cur = next[idx]
          next[idx] = { ...cur, co_occurrence: cur.co_occurrence + 1, updated_at: now }
        }
      }
    }
    return next
  },
}

export const renderSnapshotRepo = {
  storageKey: 'text_to_image_render_snapshots',
  normalize(raw: any): RenderSnapshot {
    const t = nowIso()
    const created = typeof raw?.created_at === 'string' ? raw.created_at : t
    const updated = typeof raw?.updated_at === 'string' ? raw.updated_at : created
    const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : newId()
    const prompt = typeof raw?.prompt === 'string' ? raw.prompt : String(raw?.prompt ?? '')
    const note = typeof raw?.note === 'string' ? raw.note : ''
    const selected_term_ids = Array.isArray(raw?.selected_term_ids)
      ? raw.selected_term_ids.filter((x: any) => typeof x === 'string' && x.trim()).map((x: string) => x.trim())
      : []
    const style_preset_id =
      typeof raw?.style_preset_id === 'string'
        ? raw.style_preset_id.trim() || null
        : raw?.style_preset_id === null
          ? null
          : null
    const scene_type =
      raw?.scene_type === 'portrait' ||
      raw?.scene_type === 'landscape' ||
      raw?.scene_type === 'product' ||
      raw?.scene_type === 'general'
        ? raw.scene_type
        : undefined

    const config: RenderConfig = normalizeRenderConfig(raw?.config)
    const engine_params: JimengParams = normalizeJimengParams(raw?.engine_params, config)
    const inferredScene = scene_type || config.scenario || 'general'

    const is_favorite = typeof raw?.is_favorite === 'boolean' ? raw.is_favorite : false
    const tagsRaw = Array.isArray(raw?.tags) ? raw.tags : []
    const tagsClean: string[] = tagsRaw
      .filter((x: any) => typeof x === 'string')
      .map((x: string) => x.trim())
      .filter(Boolean)
    const tags: string[] = Array.from(new Set(tagsClean))

    const last_edited_at =
      typeof raw?.last_edited_at === 'string' && raw.last_edited_at.trim()
        ? raw.last_edited_at
        : raw?.last_edited_at === null
          ? null
          : null
    const parent_snapshot_id =
      typeof raw?.parent_snapshot_id === 'string'
        ? raw.parent_snapshot_id.trim() || null
        : raw?.parent_snapshot_id === null
          ? null
          : null

    const is_template = typeof raw?.is_template === 'boolean' ? raw.is_template : false

    return {
      id,
      created_at: created,
      updated_at: updated,
      prompt: String(prompt || '').trim(),
      config,
      engine_params,
      selected_term_ids,
      style_preset_id,
      scene_type: inferredScene,
      note,
      is_favorite,
      tags,
      last_edited_at,
      parent_snapshot_id,
      is_template,
    }
  },
  normalizeList(list: any): RenderSnapshot[] {
    const arr = Array.isArray(list) ? list : []
    const normalized = arr.map((x) => this.normalize(x))
    normalized.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    return normalized
  },
  list(): RenderSnapshot[] {
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) || '[]')
      return this.normalizeList(raw)
    } catch {
      return []
    }
  },
  get(id: string): RenderSnapshot | null {
    const k = String(id || '').trim()
    if (!k) return null
    return this.list().find((x) => x.id === k) ?? null
  },
  upsert(item: RenderSnapshot): RenderSnapshot {
    const next = this.normalize(item)
    const list = this.list()
    const exists = list.some((x) => x.id === next.id)
    const merged = exists
      ? list.map((x) => (x.id === next.id ? { ...x, ...next, updated_at: nowIso() } : x))
      : [{ ...next, created_at: next.created_at || nowIso(), updated_at: nowIso() }, ...list]
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(merged))
    } catch {
      /* ignore */
    }
    return next
  },
  remove(id: string) {
    const k = String(id || '').trim()
    if (!k) return
    const list = this.list().filter((x) => x.id !== k)
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(list))
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify([]))
    } catch {
      /* ignore */
    }
  },
}

export const textToImageComposeRestoreRepo = {
  storageKey: 'text_to_image_compose_restore_payload',
  read(): { selected_term_ids: string[]; style_preset_id: string | null } | null {
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) || 'null')
      if (!raw || typeof raw !== 'object') return null
      const ids = Array.isArray((raw as any).selected_term_ids)
        ? (raw as any).selected_term_ids.filter((x: any) => typeof x === 'string' && x.trim()).map((x: string) => x.trim())
        : []
      const style =
        typeof (raw as any).style_preset_id === 'string'
          ? (raw as any).style_preset_id.trim() || null
          : (raw as any).style_preset_id === null
            ? null
            : null
      return { selected_term_ids: ids, style_preset_id: style }
    } catch {
      return null
    }
  },
  write(payload: { selected_term_ids: string[]; style_preset_id: string | null }) {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(payload))
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      localStorage.removeItem(this.storageKey)
    } catch {
      /* ignore */
    }
  },
}

export const textToImageHistoryFilterRepo = {
  storageKey: 'text_to_image_history_filter_payload',
  read(): { tag?: string } | null {
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) || 'null')
      if (!raw || typeof raw !== 'object') return null
      const tag = typeof (raw as any).tag === 'string' ? (raw as any).tag.trim() : ''
      return tag ? { tag } : null
    } catch {
      return null
    }
  },
  write(payload: { tag: string }) {
    const tag = String(payload?.tag || '').trim()
    if (!tag) return
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({ tag }))
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      localStorage.removeItem(this.storageKey)
    } catch {
      /* ignore */
    }
  },
}

export const textToImageTemplateRepo = {
  storageKey: 'text_to_image_template_payload',
  read(): { prompt: string; config: RenderConfig } | null {
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) || 'null')
      if (!raw || typeof raw !== 'object') return null
      const prompt = typeof (raw as any).prompt === 'string' ? (raw as any).prompt : String((raw as any).prompt ?? '')
      const config = normalizeRenderConfig((raw as any).config)
      return { prompt: String(prompt || ''), config }
    } catch {
      return null
    }
  },
  write(payload: { prompt: string; config: RenderConfig }) {
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({
          prompt: String(payload?.prompt || ''),
          config: payload?.config ?? {},
        }),
      )
    } catch {
      /* ignore */
    }
  },
  clear() {
    try {
      localStorage.removeItem(this.storageKey)
    } catch {
      /* ignore */
    }
  },
}

function defaultTextToImageSettings(): TextToImageSettings {
  return {
    recommendTopN: 5,
    templateRecommendTopN: 5,
    defaultStylePresetId: null,
    templateImportStrategy: 'skip',
    defaultRenderConfig: {
      scenario: 'general',
      aspectRatio: '3:4',
      styleStrength: 60,
      detailStrength: 70,
      constraintStrength: 50,
    },
  }
}

function normalizeTextToImageSettings(input: unknown): TextToImageSettings {
  const d = defaultTextToImageSettings()
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const n1 = Number((obj as any).recommendTopN)
  const n2 = Number((obj as any).templateRecommendTopN)
  const recommendTopN = Number.isFinite(n1) ? Math.max(1, Math.min(20, Math.floor(n1))) : d.recommendTopN
  const templateRecommendTopN = Number.isFinite(n2) ? Math.max(1, Math.min(10, Math.floor(n2))) : d.templateRecommendTopN

  const presetRaw = typeof (obj as any).defaultStylePresetId === 'string' ? String((obj as any).defaultStylePresetId).trim() : ''
  const knownIds = new Set(STYLE_PRESETS.map((p) => p.id))
  const defaultStylePresetId = presetRaw && knownIds.has(presetRaw) ? presetRaw : null

  const strat = (obj as any).templateImportStrategy
  const templateImportStrategy: TextToImageSettings['templateImportStrategy'] =
    strat === 'keep_newer' || strat === 'overwrite' || strat === 'skip' ? strat : d.templateImportStrategy

  const rcObj = (obj as any).defaultRenderConfig
  const rc = normalizeRenderConfig(rcObj)
  const scenario = rc.scenario
  const aspectRatio = rc.aspectRatio
  const styleStrength = Math.max(0, Math.min(100, rc.styleStrength))
  const detailStrength = Math.max(0, Math.min(100, rc.detailStrength))
  const constraintStrength = Math.max(0, Math.min(100, rc.constraintStrength))

  return {
    recommendTopN,
    templateRecommendTopN,
    defaultStylePresetId,
    templateImportStrategy,
    defaultRenderConfig: { scenario, aspectRatio, styleStrength, detailStrength, constraintStrength },
  }
}

export const textToImageSettingsRepo = {
  storageKey: 'text_to_image_settings',
  read(): TextToImageSettings {
    try {
      const raw = JSON.parse(localStorage.getItem(this.storageKey) || 'null')
      return normalizeTextToImageSettings(raw)
    } catch {
      return defaultTextToImageSettings()
    }
  },
  write(settings: TextToImageSettings) {
    const next = normalizeTextToImageSettings(settings)
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  },
  reset() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(defaultTextToImageSettings()))
    } catch {
      /* ignore */
    }
  },
}

export const forgeRuleRepo = {
  storageKey: 'storyforge.forgeRules.v1',
  createEmpty(): ForgeRule {
    const t = nowIso()
    return {
      id: newId(),
      name: '',
      rule_type: 'injection_rule',
      target_stage: '',
      target_position: 'append_prompt',
      trigger_conditions: '',
      rule_content: '',
      rationale: '',
      risks: '',
      default_enabled: false,
      created_at: t,
      updated_at: t,
    }
  },
  ruleTypes(): Array<{ id: ForgeRuleType; label: string }> {
    return [
      { id: 'role_rule', label: 'role_rule' },
      { id: 'skill_rule', label: 'skill_rule' },
      { id: 'style_rule', label: 'style_rule' },
      { id: 'constraint_rule', label: 'constraint_rule' },
      { id: 'output_rule', label: 'output_rule' },
      { id: 'retrieval_rule', label: 'retrieval_rule' },
      { id: 'injection_rule', label: 'injection_rule' },
    ]
  },
  targetPositions(): Array<{ id: ForgeRuleTargetPosition; label: string }> {
    const blockTypes: PromptBlockType[] = [
      'role',
      'skills',
      'style',
      'constraints',
      'output',
      'retrieval',
    ]
    const list: Array<{ id: ForgeRuleTargetPosition; label: string }> = [
      { id: 'prepend_prompt', label: 'prepend_prompt' },
      { id: 'append_prompt', label: 'append_prompt' },
    ]
    for (const bt of blockTypes) {
      list.push({ id: `before_block:${bt}`, label: `before_block:${bt}` })
      list.push({ id: `after_block:${bt}`, label: `after_block:${bt}` })
    }
    return list
  },
  normalize(raw: any): ForgeRule {
    const t = nowIso()
    const pid =
      typeof raw?.promoted_from_candidate_draft_id === 'string' && raw.promoted_from_candidate_draft_id.trim()
        ? raw.promoted_from_candidate_draft_id.trim()
        : undefined
    const ptypeRaw = raw?.promoted_from_candidate_type
    const promoted_from_candidate_type: PromotedFromCandidateType | undefined =
      ptypeRaw === 'rule_candidate_draft' ? 'rule_candidate_draft' : undefined
    const pat =
      typeof raw?.promoted_at === 'string' && raw.promoted_at.trim() ? raw.promoted_at.trim() : undefined
    const srj =
      typeof raw?.source_research_job_id === 'string' && raw.source_research_job_id.trim()
        ? raw.source_research_job_id.trim()
        : undefined
    const srr =
      typeof raw?.source_research_run_id === 'string' && raw.source_research_run_id.trim()
        ? raw.source_research_run_id.trim()
        : undefined
    return {
      id: typeof raw?.id === 'string' ? raw.id : newId(),
      name: typeof raw?.name === 'string' ? raw.name : '',
      rule_type: (raw?.rule_type || 'injection_rule') as ForgeRuleType,
      target_stage: typeof raw?.target_stage === 'string' ? raw.target_stage : '',
      target_position: (raw?.target_position || 'append_prompt') as ForgeRuleTargetPosition,
      trigger_conditions: typeof raw?.trigger_conditions === 'string' ? raw.trigger_conditions : '',
      rule_content: typeof raw?.rule_content === 'string' ? raw.rule_content : '',
      rationale: typeof raw?.rationale === 'string' ? raw.rationale : '',
      risks: typeof raw?.risks === 'string' ? raw.risks : '',
      default_enabled: typeof raw?.default_enabled === 'boolean' ? raw.default_enabled : false,
      promoted_from_candidate_draft_id: pid,
      promoted_from_candidate_type: promoted_from_candidate_type,
      promoted_at: pat,
      source_research_job_id: srj,
      source_research_run_id: srr,
      created_at: typeof raw?.created_at === 'string' ? raw.created_at : t,
      updated_at: typeof raw?.updated_at === 'string' ? raw.updated_at : t,
    }
  },
  normalizeList(list: any): ForgeRule[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
}

export const promptArchiveRepo = {
  storageKey: 'storyforge.promptArchives.v1',
  createEmpty(): PromptArchive {
    const t = nowIso()
    return {
      id: newId(),
      title: '',
      source: '',
      category: '',
      tags: [],
      raw_text: '',
      notes: '',
      created_at: t,
      updated_at: t,
    }
  },
}

export const promptArchiveDecompositionRepo = {
  storageKey: 'storyforge.promptArchiveDecompositions.v1',
  createEmpty(archive_id: string): PromptArchiveDecomposition {
    return {
      archive_id,
      role_part: '',
      skill_part: '',
      style_part: '',
      constraints_part: '',
      output_part: '',
      retrieval_part: '',
      example_part: '',
      decomposition_notes: '',
      updated_at: nowIso(),
    }
  },
}

export const dimensionRefinementRepo = {
  storageKey: 'storyforge.dimensionRefinements.v1',
  normalize(raw: any): DimensionRefinement {
    const t = typeof raw?.created_at === 'string' ? raw.created_at : nowIso()
    const u = typeof raw?.updated_at === 'string' ? raw.updated_at : t
    const dimension = (raw?.dimension || 'role') as RefinementDimension

    // 兼容旧字段：common_patterns/differences/... → *_text；model_notes → model_notes_text
    const common_patterns_text =
      String(raw?.common_patterns_text ?? raw?.common_patterns ?? '').trim()
    const differences_text =
      String(raw?.differences_text ?? raw?.differences ?? '').trim()
    const candidate_rules_text =
      String(raw?.candidate_rules_text ?? raw?.candidate_rules ?? '').trim()
    const candidate_templates_text = String(
      raw?.candidate_templates_text ?? raw?.candidate_templates ?? '',
    ).trim()
    const risks_text = String(raw?.risks_text ?? raw?.risks ?? '').trim()
    const model_notes_text = String(
      raw?.model_notes_text ?? raw?.model_notes ?? '',
    ).trim()

    const title = String(raw?.title ?? '').trim()
    const summary = String(raw?.summary ?? '').trim()

    const normalized: DimensionRefinement = {
      id: String(raw?.id || newId()),
      dimension,
      archive_ids: Array.isArray(raw?.archive_ids) ? raw.archive_ids : [],
      title: title || `${dimension} 提炼（${t.slice(0, 10)}）`,
      summary: summary || '',
      keywords: Array.isArray(raw?.keywords)
        ? raw.keywords.filter((x: any) => typeof x === 'string')
        : undefined,
      suggested_next_actions:
        typeof raw?.suggested_next_actions === 'string'
          ? raw.suggested_next_actions
          : undefined,
      confidence_note:
        typeof raw?.confidence_note === 'string' ? raw.confidence_note : undefined,
      model_name: typeof raw?.model_name === 'string' ? raw.model_name : '',
      status: raw?.status === 'draft' || raw?.status === 'saved' ? raw.status : 'saved',

      common_patterns_text,
      differences_text,
      candidate_rules_text,
      candidate_templates_text,
      risks_text,
      model_notes_text,
      raw_llm_output: String(raw?.raw_llm_output ?? '').trim(),

      created_at: t,
      updated_at: u,
    }

    // 对旧数据做最小兜底：如果没有 raw_llm_output，就尽量保留可追溯信息
    if (!normalized.raw_llm_output) {
      const legacyNotes = model_notes_text
      if (legacyNotes) normalized.raw_llm_output = legacyNotes
    }

    return normalized
  },
  normalizeList(list: any): DimensionRefinement[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
  createShell(
    dimension: RefinementDimension,
    archive_ids: string[],
    body: Omit<
      DimensionRefinement,
      'id' | 'dimension' | 'archive_ids' | 'created_at' | 'updated_at'
    >,
  ): DimensionRefinement {
    const t = nowIso()
    return {
      id: newId(),
      dimension,
      archive_ids: [...archive_ids],
      ...body,
      created_at: t,
      updated_at: t,
    }
  },
}

function normalizeDraftStatus(v: any): DraftStatus {
  if (v === 'draft' || v === 'curated' || v === 'rejected' || v === 'promoted') return v
  return 'draft'
}

export const ruleCandidateDraftRepo = {
  storageKey: 'storyforge.ruleCandidateDrafts.v1',
  createEmpty(from: {
    source_refinement_id: string
    dimension: RefinementDimension
    evidence_archive_ids: string[]
  }): RuleCandidateDraft {
    const t = nowIso()
    return {
      id: newId(),
      source_refinement_id: from.source_refinement_id,
      dimension: from.dimension,
      title: '',
      rule_text: '',
      rationale_text: '',
      applicability_text: '',
      risks_text: '',
      evidence_archive_ids: [...from.evidence_archive_ids],
      raw_extraction_output: '',
      status: 'draft',
      created_at: t,
      updated_at: t,
    }
  },
  normalize(raw: any): RuleCandidateDraft {
    const t = typeof raw?.created_at === 'string' ? raw.created_at : nowIso()
    const u = typeof raw?.updated_at === 'string' ? raw.updated_at : t
    return {
      id: String(raw?.id || newId()),
      source_refinement_id: String(raw?.source_refinement_id || ''),
      dimension: (raw?.dimension || 'role') as RefinementDimension,
      title: String(raw?.title || '').trim(),
      rule_text: String(raw?.rule_text || '').trim(),
      rationale_text:
        typeof raw?.rationale_text === 'string' ? raw.rationale_text : undefined,
      applicability_text:
        typeof raw?.applicability_text === 'string'
          ? raw.applicability_text
          : undefined,
      risks_text: typeof raw?.risks_text === 'string' ? raw.risks_text : undefined,
      evidence_archive_ids: Array.isArray(raw?.evidence_archive_ids)
        ? raw.evidence_archive_ids.filter((x: any) => typeof x === 'string')
        : [],
      raw_extraction_output: String(raw?.raw_extraction_output || '').trim(),
      status: normalizeDraftStatus(raw?.status),
      promoted_to_formal_id:
        typeof raw?.promoted_to_formal_id === 'string' && raw.promoted_to_formal_id.trim()
          ? raw.promoted_to_formal_id.trim()
          : undefined,
      created_at: t,
      updated_at: u,
    }
  },
  normalizeList(list: any): RuleCandidateDraft[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
}

export const templateCandidateDraftRepo = {
  storageKey: 'storyforge.templateCandidateDrafts.v1',
  createEmpty(from: {
    source_refinement_id: string
    dimension: RefinementDimension
    evidence_archive_ids: string[]
  }): TemplateCandidateDraft {
    const t = nowIso()
    return {
      id: newId(),
      source_refinement_id: from.source_refinement_id,
      dimension: from.dimension,
      title: '',
      template_text: '',
      suggested_blocks_text: '',
      output_format_text: '',
      risks_text: '',
      evidence_archive_ids: [...from.evidence_archive_ids],
      raw_extraction_output: '',
      status: 'draft',
      created_at: t,
      updated_at: t,
    }
  },
  normalize(raw: any): TemplateCandidateDraft {
    const t = typeof raw?.created_at === 'string' ? raw.created_at : nowIso()
    const u = typeof raw?.updated_at === 'string' ? raw.updated_at : t
    return {
      id: String(raw?.id || newId()),
      source_refinement_id: String(raw?.source_refinement_id || ''),
      dimension: (raw?.dimension || 'role') as RefinementDimension,
      title: String(raw?.title || '').trim(),
      template_text: String(raw?.template_text || '').trim(),
      suggested_blocks_text:
        typeof raw?.suggested_blocks_text === 'string'
          ? raw.suggested_blocks_text
          : undefined,
      output_format_text:
        typeof raw?.output_format_text === 'string'
          ? raw.output_format_text
          : undefined,
      risks_text: typeof raw?.risks_text === 'string' ? raw.risks_text : undefined,
      evidence_archive_ids: Array.isArray(raw?.evidence_archive_ids)
        ? raw.evidence_archive_ids.filter((x: any) => typeof x === 'string')
        : [],
      raw_extraction_output: String(raw?.raw_extraction_output || '').trim(),
      status: normalizeDraftStatus(raw?.status),
      promoted_to_formal_id:
        typeof raw?.promoted_to_formal_id === 'string' && raw.promoted_to_formal_id.trim()
          ? raw.promoted_to_formal_id.trim()
          : undefined,
      created_at: t,
      updated_at: u,
    }
  },
  normalizeList(list: any): TemplateCandidateDraft[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
}

export const researchTopicCandidateDraftRepo = {
  storageKey: 'storyforge.researchTopicCandidateDrafts.v1',
  createEmpty(): ResearchTopicCandidateDraft {
    const t = nowIso()
    return {
      id: newId(),
      title: '',
      summary: '',
      keywords: undefined,
      source_job_id: '',
      source_job_name: '',
      source_run_id: '',
      source_run_at: null,
      source_excerpt: '',
      raw_research_text: '',
      status: 'draft',
      created_at: t,
      updated_at: t,
    }
  },
  normalize(raw: any): ResearchTopicCandidateDraft {
    const t = typeof raw?.created_at === 'string' ? raw.created_at : nowIso()
    const u = typeof raw?.updated_at === 'string' ? raw.updated_at : t
    const keywords = Array.isArray(raw?.keywords)
      ? raw.keywords.filter((x: any) => typeof x === 'string').slice(0, 16)
      : undefined
    return {
      id: String(raw?.id || newId()),
      title: String(raw?.title || '').trim(),
      summary: String(raw?.summary || '').trim(),
      keywords: keywords && keywords.length ? keywords : undefined,
      source_job_id: String(raw?.source_job_id || '').trim(),
      source_job_name: String(raw?.source_job_name || '').trim(),
      source_run_id: String(raw?.source_run_id || '').trim(),
      source_run_at:
        typeof raw?.source_run_at === 'string' && raw.source_run_at.trim()
          ? raw.source_run_at.trim()
          : null,
      source_excerpt: String(raw?.source_excerpt || '').trim(),
      raw_research_text: String(raw?.raw_research_text || '').trim(),
      raw_mine_archive_id:
        typeof raw?.raw_mine_archive_id === 'string' && raw.raw_mine_archive_id.trim()
          ? raw.raw_mine_archive_id.trim()
          : undefined,
      status: normalizeDraftStatus(raw?.status),
      created_at: t,
      updated_at: u,
    }
  },
  normalizeList(list: any): ResearchTopicCandidateDraft[] {
    const arr = Array.isArray(list) ? list : []
    return arr.map((x) => this.normalize(x))
  },
}

/** 单维提炼台：当前选中的档案 id（跨页传递） */
export const refinementDraftRepo = {
  storageKey: 'storyforge.refinementDraft.v1',
}

export type RefinementDraftV1 = {
  selectedArchiveIds: string[]
}

export const decompositionRepo = {
  storageKey: 'storyforge.decompositionResults.v1',
  draftStorageKey: 'storyforge.decomposerDraft.v1',
  createEmpty(source_text: string): DecompositionResult {
    const t = nowIso()
    return {
      id: newId(),
      source_text,
      title: { value: '', source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      premise: { value: '', source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      scenes: { value: [], source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      characters: { value: [], source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      core_conflict: { value: '', source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      style_features: { value: [], source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      key_imagery: { value: [], source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      ending: { value: '', source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      editable_units: { value: [], source: 'mock', notes: '未提取：需要规则/模型或人工补全' },
      created_at: t,
      updated_at: t,
    }
  },
}

