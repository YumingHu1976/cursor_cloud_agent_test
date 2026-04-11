import { useEffect, useMemo, useState } from 'react'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import type {
  DimensionRefinement,
  ForgeRule,
  PromptArchive,
  PromptArchiveDecomposition,
  PromptBlockType,
  PromptTemplate,
  RefinementDimension,
  RuleCandidateDraft,
  TemplateCandidateDraft,
} from '../domain/models'
import {
  dimensionRefinementRepo,
  forgeRuleRepo,
  promptTemplateRepo,
  ruleCandidateDraftRepo,
  templateCandidateDraftRepo,
  promptArchiveDecompositionRepo,
  promptArchiveRepo,
  refinementDraftRepo,
  type RefinementDraftV1,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { buildDimensionRefinementMessages } from '../services/promptArchive/dimensionRefinementLlm'
import {
  mapProtocolToRefinementPayload,
  refinementDimensionLabel,
} from '../services/promptArchive/refinementJson'
import {
  buildRuleDraftExtractionMessages,
  buildTemplateDraftExtractionMessages,
  parseRuleDraftExtractionPayload,
  parseTemplateDraftExtractionPayload,
} from '../services/promptArchive/draftExtractionLlm'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'
import { parseStoryforgeExtractionOutput } from '../services/promptArchive/extractionProtocol/parser'
import { appendResearchEvidenceBlock } from '../lib/candidateResearchProvenance'
import {
  DRAFT_STATUSES_CANDIDATE_FULL,
  draftStatusLabelZh,
  draftStatusSelectLabel,
} from '../lib/draftStatusLabels'
import {
  extractResearchSourceFromCandidateRaw,
  findForgeRulePromotedFromCandidate,
  findPromptTemplatePromotedFromCandidate,
  readForgeRulesFromStorage,
  readPromptTemplatesFromStorage,
} from '../lib/promotionLineage'

const DIMENSIONS: RefinementDimension[] = [
  'role',
  'skills',
  'style',
  'constraints',
  'output',
  'retrieval',
]

const PROMPT_BLOCK_TYPES: PromptBlockType[] = [
  'role',
  'skills',
  'style',
  'constraints',
  'output',
  'retrieval',
]

function nowIso() {
  return new Date().toISOString()
}

function formatSourceDraftProvenance(args: {
  draft_id: string
  source: 'RuleCandidateDraft' | 'TemplateCandidateDraft'
  dimension_refinement_id: string
  curated_at: string
}) {
  return [
    '',
    '',
    '[候选谱系]',
    `draft_id: ${args.draft_id}`,
    `source: ${args.source}`,
    `dimension_refinement_id: ${args.dimension_refinement_id}`,
    `curated_at: ${args.curated_at}`,
    '',
  ].join('\n')
}

export function DimensionRefinementPage(props: {
  onBackToForge: () => void
  onOpenArchives?: () => void
  onOpenForgeRules?: () => void
  onOpenPromptTemplates?: () => void
  onOpenAssets?: () => void
}) {
  const [archives] = useLocalStorageJsonState<PromptArchive[]>(
    promptArchiveRepo.storageKey,
    [],
  )
  const [decompositions] = useLocalStorageJsonState<PromptArchiveDecomposition[]>(
    promptArchiveDecompositionRepo.storageKey,
    [],
  )
  const [draft, setDraft] = useLocalStorageJsonState<RefinementDraftV1>(
    refinementDraftRepo.storageKey,
    { selectedArchiveIds: [] },
  )
  const [saved, setSaved] = useLocalStorageJsonState<DimensionRefinement[]>(
    dimensionRefinementRepo.storageKey,
    [],
  )
  const normalizedSaved = useMemo(
    () => dimensionRefinementRepo.normalizeList(saved),
    [saved],
  )
  // 最小兼容：若本地存在旧结构，写回标准化后的新结构（避免页面展示分支逻辑散落）
  useEffect(() => {
    try {
      const same =
        Array.isArray(saved) &&
        saved.length === normalizedSaved.length &&
        saved.every((x: any, i: number) => x?.id === normalizedSaved[i]?.id && x?.title === normalizedSaved[i]?.title && x?.raw_llm_output === normalizedSaved[i]?.raw_llm_output)
      if (!same) setSaved(normalizedSaved)
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedSaved])

  const [dimension, setDimension] = useState<RefinementDimension>('role')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [rawLlm, setRawLlm] = useState<string | null>(null)
  const [preview, setPreview] = useState<Omit<
    DimensionRefinement,
    'id' | 'dimension' | 'archive_ids' | 'created_at' | 'updated_at'
  > | null>(null)

  const decMap = useMemo(() => {
    const m = new Map<string, PromptArchiveDecomposition>()
    for (const d of decompositions) m.set(d.archive_id, d)
    return m
  }, [decompositions])

  const selectedSet = useMemo(() => new Set(draft.selectedArchiveIds), [draft.selectedArchiveIds])

  const selectedArchives = useMemo(
    () => archives.filter((a) => selectedSet.has(a.id)),
    [archives, selectedSet],
  )

  const toggle = (id: string) => {
    setDraft((prev) => {
      const s = new Set(prev.selectedArchiveIds)
      if (s.has(id)) s.delete(id)
      else s.add(id)
      return { selectedArchiveIds: Array.from(s) }
    })
  }

  const runRefinement = async () => {
    if (selectedArchives.length < 1) {
      setErr('请至少选择一条档案。')
      return
    }
    setErr(null)
    setRawLlm(null)
    setPreview(null)
    setLoading(true)
    try {
      const cfg = defaultBailianConfig()
      const messages = buildDimensionRefinementMessages(dimension, selectedArchives, decMap)
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: 0.4,
        max_tokens: 8192,
        messages,
      })
      if (!r.ok) {
        setErr(r.error.message || 'LLM 调用失败')
        return
      }
      const text = r.data.text
      setRawLlm(text)
      const parsed = parseStoryforgeExtractionOutput(text)
      if (!parsed.ok) {
        setErr(parsed.error.message)
        return
      }
      const body = mapProtocolToRefinementPayload(dimension, parsed.data)
      setPreview({
        title: body.title || `${refinementDimensionLabel(dimension)} 提炼`,
        summary: body.summary,
        model_name: cfg.model.trim(),
        status: 'saved',
        common_patterns_text: body.common_patterns_text,
        differences_text: body.differences_text,
        candidate_rules_text: body.candidate_rules_text,
        candidate_templates_text: body.candidate_templates_text,
        risks_text: body.risks_text,
        model_notes_text: body.model_notes_text,
        raw_llm_output: text,
        // 协议化 MVP：暂不从协议落 keyword/next_actions/confidence_note，避免 schema 扩散
      })
    } finally {
      setLoading(false)
    }
  }

  const persistResult = () => {
    if (!preview) return
    const row = dimensionRefinementRepo.createShell(
      dimension,
      draft.selectedArchiveIds,
      preview,
    )
    setSaved((prev) => [row, ...dimensionRefinementRepo.normalizeList(prev)])
  }

  const [expandedId, setExpandedId] = useState<string | null>(null)

  const [ruleDrafts, setRuleDrafts] = useLocalStorageJsonState<RuleCandidateDraft[]>(
    ruleCandidateDraftRepo.storageKey,
    [],
  )
  const [templateDrafts, setTemplateDrafts] =
    useLocalStorageJsonState<TemplateCandidateDraft[]>(
      templateCandidateDraftRepo.storageKey,
      [],
    )

  const normalizedRuleDrafts = useMemo(
    () => ruleCandidateDraftRepo.normalizeList(ruleDrafts),
    [ruleDrafts],
  )
  const normalizedTemplateDrafts = useMemo(
    () => templateCandidateDraftRepo.normalizeList(templateDrafts),
    [templateDrafts],
  )

  // 最小兼容：若本地草案存在非规范结构，写回 normalize 后结构
  useEffect(() => {
    try {
      if (ruleDrafts.length !== normalizedRuleDrafts.length) setRuleDrafts(normalizedRuleDrafts)
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedRuleDrafts])
  useEffect(() => {
    try {
      if (templateDrafts.length !== normalizedTemplateDrafts.length)
        setTemplateDrafts(normalizedTemplateDrafts)
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedTemplateDrafts])

  const [draftBusyByRefinementId, setDraftBusyByRefinementId] = useState<
    Record<string, { rule?: boolean; template?: boolean }>
  >({})
  const [draftErrByRefinementId, setDraftErrByRefinementId] = useState<
    Record<string, { rule?: string; template?: string }>
  >({})
  const [draftRawByRefinementId, setDraftRawByRefinementId] = useState<
    Record<string, { rule?: string; template?: string }>
  >({})
  const [ruleDraftPreviewByRefinementId, setRuleDraftPreviewByRefinementId] =
    useState<Record<string, RuleCandidateDraft | null>>({})
  const [templateDraftPreviewByRefinementId, setTemplateDraftPreviewByRefinementId] =
    useState<Record<string, TemplateCandidateDraft | null>>({})

  const generateRuleDraft = async (refinement: DimensionRefinement) => {
    const rid = refinement.id
    setDraftErrByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], rule: undefined } }))
    setDraftBusyByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], rule: true } }))
    try {
      const cfg = defaultBailianConfig()
      const messages = buildRuleDraftExtractionMessages(refinement)
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: 0.3,
        max_tokens: 4096,
        messages,
      })
      if (!r.ok) {
        setDraftErrByRefinementId((p) => ({
          ...p,
          [rid]: { ...p[rid], rule: r.error.message || 'LLM 调用失败' },
        }))
        return
      }
      const text = r.data.text
      setDraftRawByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], rule: text } }))
      const parsed = parseRuleDraftExtractionPayload(text)
      const base = ruleCandidateDraftRepo.createEmpty({
        source_refinement_id: refinement.id,
        dimension: refinement.dimension,
        evidence_archive_ids: refinement.archive_ids,
      })
      const next: RuleCandidateDraft = {
        ...base,
        title:
          (parsed.ok ? parsed.data.title : '') ||
          `规则草案：${refinement.title || refinementDimensionLabel(refinement.dimension)}`,
        rule_text: parsed.ok ? parsed.data.rule_text : '',
        rationale_text: parsed.ok ? parsed.data.rationale_text : undefined,
        applicability_text: parsed.ok ? parsed.data.applicability_text : undefined,
        risks_text: parsed.ok ? parsed.data.risks_text : undefined,
        raw_extraction_output: text,
        status: 'draft',
        updated_at: new Date().toISOString(),
      }
      if (!parsed.ok) {
        setDraftErrByRefinementId((p) => ({
          ...p,
          [rid]: { ...p[rid], rule: `解析失败：${parsed.message}（已保留 raw_extraction_output）` },
        }))
        // 硬约束：解析失败不生成可保存草案预览
        setRuleDraftPreviewByRefinementId((p) => ({ ...p, [rid]: null }))
        return
      }
      setRuleDraftPreviewByRefinementId((p) => ({ ...p, [rid]: next }))
    } finally {
      setDraftBusyByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], rule: false } }))
    }
  }

  const generateTemplateDraft = async (refinement: DimensionRefinement) => {
    const rid = refinement.id
    setDraftErrByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], template: undefined } }))
    setDraftBusyByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], template: true } }))
    try {
      const cfg = defaultBailianConfig()
      const messages = buildTemplateDraftExtractionMessages(refinement)
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: 0.3,
        max_tokens: 4096,
        messages,
      })
      if (!r.ok) {
        setDraftErrByRefinementId((p) => ({
          ...p,
          [rid]: { ...p[rid], template: r.error.message || 'LLM 调用失败' },
        }))
        return
      }
      const text = r.data.text
      setDraftRawByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], template: text } }))
      const parsed = parseTemplateDraftExtractionPayload(text)
      const base = templateCandidateDraftRepo.createEmpty({
        source_refinement_id: refinement.id,
        dimension: refinement.dimension,
        evidence_archive_ids: refinement.archive_ids,
      })
      const next: TemplateCandidateDraft = {
        ...base,
        title:
          (parsed.ok ? parsed.data.title : '') ||
          `模板草案：${refinement.title || refinementDimensionLabel(refinement.dimension)}`,
        template_text: parsed.ok ? parsed.data.template_text : '',
        suggested_blocks_text: parsed.ok ? parsed.data.suggested_blocks_text : undefined,
        output_format_text: parsed.ok ? parsed.data.output_format_text : undefined,
        risks_text: parsed.ok ? parsed.data.risks_text : undefined,
        raw_extraction_output: text,
        status: 'draft',
        updated_at: new Date().toISOString(),
      }
      if (!parsed.ok) {
        setDraftErrByRefinementId((p) => ({
          ...p,
          [rid]: { ...p[rid], template: `解析失败：${parsed.message}（已保留 raw_extraction_output）` },
        }))
        // 硬约束：解析失败不生成可保存草案预览
        setTemplateDraftPreviewByRefinementId((p) => ({ ...p, [rid]: null }))
        return
      }
      setTemplateDraftPreviewByRefinementId((p) => ({ ...p, [rid]: next }))
    } finally {
      setDraftBusyByRefinementId((p) => ({ ...p, [rid]: { ...p[rid], template: false } }))
    }
  }

  const saveRuleDraftPreview = (rid: string) => {
    const d = ruleDraftPreviewByRefinementId[rid]
    if (!d) return
    setRuleDrafts((prev) => [d, ...ruleCandidateDraftRepo.normalizeList(prev)])
  }

  const saveTemplateDraftPreview = (rid: string) => {
    const d = templateDraftPreviewByRefinementId[rid]
    if (!d) return
    setTemplateDrafts((prev) => [d, ...templateCandidateDraftRepo.normalizeList(prev)])
  }

  const updateRuleDraftStatus = (
    id: string,
    status: RuleCandidateDraft['status'],
  ) => {
    setRuleDrafts((prev) => {
      const list = ruleCandidateDraftRepo.normalizeList(prev)
      return list.map((x) =>
        x.id === id ? { ...x, status, updated_at: new Date().toISOString() } : x,
      )
    })
  }

  const updateTemplateDraftStatus = (
    id: string,
    status: TemplateCandidateDraft['status'],
  ) => {
    setTemplateDrafts((prev) => {
      const list = templateCandidateDraftRepo.normalizeList(prev)
      return list.map((x) =>
        x.id === id ? { ...x, status, updated_at: new Date().toISOString() } : x,
      )
    })
  }

  const markRuleDraftPromotedToFormal = (id: string, formalId: string) => {
    setRuleDrafts((prev) => {
      const list = ruleCandidateDraftRepo.normalizeList(prev)
      return list.map((x) =>
        x.id === id
          ? {
              ...x,
              status: 'promoted' as const,
              promoted_to_formal_id: formalId,
              updated_at: new Date().toISOString(),
            }
          : x,
      )
    })
  }

  const markTemplateDraftPromotedToFormal = (id: string, formalId: string) => {
    setTemplateDrafts((prev) => {
      const list = templateCandidateDraftRepo.normalizeList(prev)
      return list.map((x) =>
        x.id === id
          ? {
              ...x,
              status: 'promoted' as const,
              promoted_to_formal_id: formalId,
              updated_at: new Date().toISOString(),
            }
          : x,
      )
    })
  }

  const [draftPanelTab, setDraftPanelTab] = useState<'rule' | 'template'>('rule')
  const [expandedRuleDraftId, setExpandedRuleDraftId] = useState<string | null>(null)
  const [expandedTemplateDraftId, setExpandedTemplateDraftId] = useState<string | null>(null)

  const [, setForgeRules] = useLocalStorageJsonState<ForgeRule[]>(
    forgeRuleRepo.storageKey,
    [],
  )
  const [, setPromptTemplates] = useLocalStorageJsonState<PromptTemplate[]>(
    promptTemplateRepo.storageKey,
    [],
  )

  type RuleRollbackForm = {
    open: boolean
    name: string
    rule_content: string
    trigger_conditions: string
    rationale: string
    risks: string
    rule_type: ForgeRule['rule_type'] | ''
    target_stage: string
    target_position: ForgeRule['target_position'] | ''
    default_enabled: boolean | null
    submit_error?: string
    submit_ok?: string
    postPromote?: { kind: 'forge_rule'; id: string }
  }

  type TemplateRollbackForm = {
    open: boolean
    name: string
    stage: string
    block_type: PromptBlockType | ''
    block_title: string
    block_content: string
    submit_error?: string
    submit_ok?: string
    postPromote?: { kind: 'prompt_template'; id: string }
  }

  const [ruleRollbackByDraftId, setRuleRollbackByDraftId] = useState<
    Record<string, RuleRollbackForm>
  >({})
  const [templateRollbackByDraftId, setTemplateRollbackByDraftId] = useState<
    Record<string, TemplateRollbackForm>
  >({})

  const openRuleRollback = (d: RuleCandidateDraft) => {
    if (d.status !== 'curated') return
    const curatedAt = nowIso()
    const provenance = formatSourceDraftProvenance({
      draft_id: d.id,
      source: 'RuleCandidateDraft',
      dimension_refinement_id: d.source_refinement_id,
      curated_at: curatedAt,
    })
    const researchBlock = appendResearchEvidenceBlock(d.raw_extraction_output)
    setRuleRollbackByDraftId((prev) => {
      const existing = prev[d.id]
      return {
        ...prev,
        [d.id]: {
          open: true,
          name: existing?.name ?? d.title ?? '',
          rule_content: existing?.rule_content ?? d.rule_text ?? '',
          trigger_conditions: existing?.trigger_conditions ?? d.applicability_text ?? '',
          rationale:
            existing?.rationale ??
            `${(d.rationale_text ?? '').trim()}${provenance}${researchBlock}`,
          risks: existing?.risks ?? d.risks_text ?? '',
          rule_type: existing?.rule_type ?? '',
          target_stage: existing?.target_stage ?? '',
          target_position: existing?.target_position ?? '',
          default_enabled:
            typeof existing?.default_enabled === 'boolean' ? existing.default_enabled : null,
          submit_error: undefined,
          submit_ok: undefined,
          postPromote: undefined,
        },
      }
    })
  }

  const openTemplateRollback = (d: TemplateCandidateDraft) => {
    if (d.status !== 'curated') return
    const curatedAt = nowIso()
    const provenance = formatSourceDraftProvenance({
      draft_id: d.id,
      source: 'TemplateCandidateDraft',
      dimension_refinement_id: d.source_refinement_id,
      curated_at: curatedAt,
    })
    const baseContent = (d.template_text ?? '').trim()
    const extra = (d.output_format_text ?? '').trim()
    const researchBlock = appendResearchEvidenceBlock(d.raw_extraction_output)
    const content = [baseContent, extra ? `\n\n---\n\n${extra}` : '', researchBlock, provenance]
      .join('')
      .trim()
    setTemplateRollbackByDraftId((prev) => {
      const existing = prev[d.id]
      return {
        ...prev,
        [d.id]: {
          open: true,
          name: existing?.name ?? d.title ?? '',
          stage: existing?.stage ?? '',
          block_type: existing?.block_type ?? '',
          block_title: existing?.block_title ?? '',
          block_content: existing?.block_content ?? content,
          submit_error: undefined,
          submit_ok: undefined,
          postPromote: undefined,
        },
      }
    })
  }

  const closeRuleRollback = (draftId: string) => {
    setRuleRollbackByDraftId((prev) => ({
      ...prev,
      [draftId]: { ...prev[draftId], open: false },
    }))
  }

  const closeTemplateRollback = (draftId: string) => {
    setTemplateRollbackByDraftId((prev) => ({
      ...prev,
      [draftId]: { ...prev[draftId], open: false },
    }))
  }

  const submitRuleRollback = (draft: RuleCandidateDraft) => {
    const form = ruleRollbackByDraftId[draft.id]
    const fail = (msg: string) => {
      setRuleRollbackByDraftId((prev) => ({
        ...prev,
        [draft.id]: { ...(prev[draft.id] as RuleRollbackForm), submit_error: msg, submit_ok: undefined },
      }))
    }

    // 二次校验：门禁
    if (draft.status === 'promoted') return fail('该候选已为已升格状态，不可重复写入正式库。')
    if (draft.status !== 'curated') return fail('仅 curated（已采纳）草案允许升格到正式规则库。')
    if (!form) return fail('升格表单未初始化。')

    const name = form.name.trim()
    const rule_content = form.rule_content.trim()
    const target_stage = form.target_stage.trim()
    if (!name) return fail('name 不能为空。')
    if (!rule_content) return fail('rule_content 不能为空。')
    if (!form.rule_type) return fail('rule_type 不能为空。')
    if (!target_stage) return fail('target_stage 不能为空。')
    if (!form.target_position) return fail('target_position 不能为空。')
    if (form.default_enabled == null) return fail('default_enabled 必须显式选择 true/false。')

    const dupFormal = findForgeRulePromotedFromCandidate(readForgeRulesFromStorage(), draft.id)
    if (dupFormal) {
      return fail(`该候选已升格到正式规则（ForgeRule id=${dupFormal.id}）。`)
    }

    const created = forgeRuleRepo.createEmpty()
    const promotedAt = nowIso()
    const rs = extractResearchSourceFromCandidateRaw(draft.raw_extraction_output)
    const next: ForgeRule = {
      ...created,
      name,
      rule_type: form.rule_type,
      target_stage,
      target_position: form.target_position,
      trigger_conditions: (form.trigger_conditions || '').trim(),
      rule_content,
      rationale: (form.rationale || '').trim(),
      risks: (form.risks || '').trim(),
      default_enabled: Boolean(form.default_enabled),
      promoted_from_candidate_draft_id: draft.id,
      promoted_from_candidate_type: 'rule_candidate_draft',
      promoted_at: promotedAt,
      source_research_job_id: rs.jobId,
      source_research_run_id: rs.runId,
      updated_at: nowIso(),
    }

    try {
      setForgeRules((prev) => [next, ...(Array.isArray(prev) ? prev : [])])
      markRuleDraftPromotedToFormal(draft.id, next.id)
      setRuleRollbackByDraftId((prev) => ({
        ...prev,
        [draft.id]: {
          ...(prev[draft.id] as RuleRollbackForm),
          submit_error: undefined,
          submit_ok: `已写入 ForgeRule（id: ${next.id}），候选状态已设为已升格。`,
          open: false,
          postPromote: { kind: 'forge_rule', id: next.id },
        },
      }))
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    }
  }

  const submitTemplateRollback = (draft: TemplateCandidateDraft) => {
    const form = templateRollbackByDraftId[draft.id]
    const fail = (msg: string) => {
      setTemplateRollbackByDraftId((prev) => ({
        ...prev,
        [draft.id]: {
          ...(prev[draft.id] as TemplateRollbackForm),
          submit_error: msg,
          submit_ok: undefined,
        },
      }))
    }

    if (draft.status === 'promoted') return fail('该候选已为已升格状态，不可重复写入正式库。')
    if (draft.status !== 'curated') return fail('仅 curated（已采纳）草案允许升格到正式模板库。')
    if (!form) return fail('升格表单未初始化。')

    const name = form.name.trim()
    const stage = form.stage.trim()
    const block_title = form.block_title.trim()
    const block_content = form.block_content.trim()

    if (!name) return fail('name 不能为空。')
    if (!stage) return fail('stage 不能为空。')
    if (!form.block_type) return fail('block_type 不能为空。')
    if (!block_title) return fail('title 不能为空。')
    if (!block_content) return fail('content 不能为空。')

    const dupFormal = findPromptTemplatePromotedFromCandidate(
      readPromptTemplatesFromStorage(),
      draft.id,
    )
    if (dupFormal) {
      return fail(`该候选已升格到正式模板（PromptTemplate id=${dupFormal.id}）。`)
    }

    const created = promptTemplateRepo.createEmpty()
    const block = promptTemplateRepo.createBlock(form.block_type)
    const promotedAt = nowIso()
    const rs = extractResearchSourceFromCandidateRaw(draft.raw_extraction_output)
    const next: PromptTemplate = {
      ...created,
      name,
      stage,
      structure_blocks: [
        {
          ...block,
          title: block_title,
          content: block_content,
        },
      ],
      promoted_from_candidate_draft_id: draft.id,
      promoted_from_candidate_type: 'template_candidate_draft',
      promoted_at: promotedAt,
      source_research_job_id: rs.jobId,
      source_research_run_id: rs.runId,
      updated_at: nowIso(),
    }

    try {
      setPromptTemplates((prev) => [next, ...(Array.isArray(prev) ? prev : [])])
      markTemplateDraftPromotedToFormal(draft.id, next.id)
      setTemplateRollbackByDraftId((prev) => ({
        ...prev,
        [draft.id]: {
          ...(prev[draft.id] as TemplateRollbackForm),
          submit_error: undefined,
          submit_ok: `已写入 PromptTemplate（id: ${next.id}），候选状态已设为已升格。`,
          open: false,
          postPromote: { kind: 'prompt_template', id: next.id },
        },
      }))
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    }
  }

  const refinementInventoryHint = useMemo(() => {
    const parts = [
      `档案 ${archives.length} 条（${promptArchiveRepo.storageKey}）`,
      `拆解 ${decompositions.length} 条（${promptArchiveDecompositionRepo.storageKey}）`,
      `提炼归档 ${normalizedSaved.length} 条（${dimensionRefinementRepo.storageKey}）`,
      `规则草案 ${normalizedRuleDrafts.length} 条（${ruleCandidateDraftRepo.storageKey}）`,
      `模板草案 ${normalizedTemplateDrafts.length} 条（${templateCandidateDraftRepo.storageKey}）`,
    ]
    return parts.join(' · ')
  }, [
    archives.length,
    decompositions.length,
    normalizedSaved.length,
    normalizedRuleDrafts.length,
    normalizedTemplateDrafts.length,
  ])

  const refinementModeDescription = useMemo(() => {
    const sel = draft.selectedArchiveIds.length
    return `当前模式：工作台 · 已勾选 ${sel} 条档案参与提炼 · 下方可提炼、管理候选并在已采纳后显式升格`
  }, [draft.selectedArchiveIds.length])

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="单维提炼台（DimensionRefinement + 草案）"
        storageKey={`${dimensionRefinementRepo.storageKey} 等（见黄条）`}
        totalCount={normalizedSaved.length}
        modeDescription={refinementModeDescription}
        hint={refinementInventoryHint}
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">单维提炼台</div>
          <div className="mt-1 text-sm text-white/60">
            多选档案 → 固定维度 → 走现有百炼代理 → 解析 JSON → 本地归档
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {props.onOpenArchives && (
            <button
              type="button"
              onClick={props.onOpenArchives}
              className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              Prompt 档案库
            </button>
          )}
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">选择档案（与档案库勾选互通）</div>
        <div className="mt-3 max-h-48 space-y-2 overflow-auto">
          {archives.length === 0 && (
            <div className="text-sm text-white/55">暂无档案，请先在「Prompt 档案库」创建。</div>
          )}
          {archives.map((a) => (
            <label
              key={a.id}
              className="flex cursor-pointer items-start gap-2 rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm"
            >
              <input
                type="checkbox"
                className="mt-1 h-4 w-4"
                checked={selectedSet.has(a.id)}
                onChange={() => toggle(a.id)}
              />
              <div className="min-w-0">
                <div className="truncate font-medium">{a.title || '(无标题)'}</div>
                <div className="truncate text-xs text-white/50">{a.category || '—'}</div>
              </div>
            </label>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">维度与执行</div>
        <div className="mt-3 flex flex-wrap items-end gap-4">
          <label className="block space-y-1">
            <span className="text-xs text-white/60">提炼维度</span>
            <select
              value={dimension}
              onChange={(e) => setDimension(e.target.value as RefinementDimension)}
              className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            >
              {DIMENSIONS.map((d) => (
                <option key={d} value={d}>
                  {refinementDimensionLabel(d)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={runRefinement}
            disabled={loading || selectedArchives.length < 1}
            className="rounded-md border border-white/10 bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? '提炼中…' : '开始提炼（百炼）'}
          </button>
          <button
            type="button"
            onClick={persistResult}
            disabled={!preview}
            className="rounded-md border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/90 hover:bg-white/10 disabled:opacity-40"
          >
            保存本次提炼结果
          </button>
        </div>
        {err && <div className="mt-3 text-sm text-red-300">{err}</div>}
        <div className="mt-2 text-xs text-white/50">
          已选 {selectedArchives.length} 条 · 维度：{refinementDimensionLabel(dimension)}
        </div>
      </section>

      {preview && (
        <section className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">本次提炼预览</div>
          <div className="mt-2 text-xs text-white/60">
            标题：<span className="text-white">{preview.title || '（空）'}</span> · 状态：
            <span className="text-white">{preview.status}</span> · model_name：
            <span className="text-white">{preview.model_name || '（未知/未填）'}</span>
          </div>
          <div className="mt-4 grid gap-4 text-sm">
            {(
              [
                ['summary', '总结（summary）'],
                ['common_patterns_text', '共性模式（common_patterns_text）'],
                ['differences_text', '差异（differences_text）'],
                ['candidate_rules_text', '候选规则（candidate_rules_text）'],
                ['candidate_templates_text', '候选模板（candidate_templates_text）'],
                ['risks_text', '风险（risks_text）'],
                ['model_notes_text', '模型备注（model_notes_text）'],
              ] as const
            ).map(([k, label]) => (
              <div key={k}>
                <div className="text-xs text-white/55">{label}</div>
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/90">
                  {String((preview as unknown as Record<string, unknown>)[k] ?? '') || '（空）'}
                </pre>
              </div>
            ))}
          </div>
          <details className="mt-4">
            <summary className="cursor-pointer text-xs text-white/50">原始模型输出（raw_llm_output）</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/40 p-3 text-[11px] text-white/70">
              {preview.raw_llm_output || rawLlm || '（空）'}
            </pre>
          </details>
        </section>
      )}

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">已保存的提炼记录</div>
        <div className="mt-3 space-y-2">
          {normalizedSaved.length === 0 && (
            <div className="text-sm text-white/55">暂无。完成提炼后点击「保存本次提炼结果」。</div>
          )}
          {normalizedSaved.map((s) => (
            <div key={s.id} className="rounded-lg border border-white/10 bg-black/20 p-3">
              <button
                type="button"
                onClick={() => setExpandedId((x) => (x === s.id ? null : s.id))}
                className="w-full text-left"
              >
                <div className="text-sm font-medium">
                  {s.title || refinementDimensionLabel(s.dimension)} · {s.archive_ids.length} 条档案
                </div>
                <div className="mt-0.5 text-xs text-white/50">
                  {s.created_at.slice(0, 19).replace('T', ' ')} · {s.status} ·{' '}
                  {expandedId === s.id ? '点击收起' : '点击展开'}
                </div>
                <div className="mt-1 line-clamp-2 text-xs text-white/60">{s.summary || '（无摘要）'}</div>
              </button>
              {expandedId === s.id && (
                <div className="mt-3 space-y-3 border-t border-white/10 pt-3 text-xs">
                  <div className="rounded-md border border-white/10 bg-white/5 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-white/80">
                        候选草案（按需生成，不写入正式资产库）
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => generateRuleDraft(s)}
                          disabled={draftBusyByRefinementId[s.id]?.rule}
                          className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/15 disabled:opacity-40"
                        >
                          {draftBusyByRefinementId[s.id]?.rule
                            ? '生成中…'
                            : '生成规则候选草案'}
                        </button>
                        <button
                          type="button"
                          onClick={() => generateTemplateDraft(s)}
                          disabled={draftBusyByRefinementId[s.id]?.template}
                          className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/15 disabled:opacity-40"
                        >
                          {draftBusyByRefinementId[s.id]?.template
                            ? '生成中…'
                            : '生成模板候选草案'}
                        </button>
                      </div>
                    </div>
                    {(draftErrByRefinementId[s.id]?.rule ||
                      draftErrByRefinementId[s.id]?.template) && (
                      <div className="mt-2 space-y-1 text-[11px] text-red-300">
                        {draftErrByRefinementId[s.id]?.rule && (
                          <div>规则草案：{draftErrByRefinementId[s.id]?.rule}</div>
                        )}
                        {draftErrByRefinementId[s.id]?.rule && draftRawByRefinementId[s.id]?.rule && (
                          <details>
                            <summary className="cursor-pointer text-white/45">
                              规则草案 raw_extraction_output（本次返回，未落库）
                            </summary>
                            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/70">
                              {draftRawByRefinementId[s.id]?.rule || '（空）'}
                            </pre>
                          </details>
                        )}
                        {draftErrByRefinementId[s.id]?.template && (
                          <div>模板草案：{draftErrByRefinementId[s.id]?.template}</div>
                        )}
                        {draftErrByRefinementId[s.id]?.template &&
                          draftRawByRefinementId[s.id]?.template && (
                            <details>
                              <summary className="cursor-pointer text-white/45">
                                模板草案 raw_extraction_output（本次返回，未落库）
                              </summary>
                              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/70">
                                {draftRawByRefinementId[s.id]?.template || '（空）'}
                              </pre>
                            </details>
                          )}
                      </div>
                    )}

                    {ruleDraftPreviewByRefinementId[s.id] && (
                      <div className="mt-3 rounded-md border border-white/10 bg-black/20 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-white/80">
                            规则候选草案预览
                          </div>
                          <button
                            type="button"
                            onClick={() => saveRuleDraftPreview(s.id)}
                            className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/90 hover:bg-white/10"
                          >
                            保存规则草案
                          </button>
                        </div>
                        <div className="mt-2 text-[11px] text-white/60">
                          status: {ruleDraftPreviewByRefinementId[s.id]?.status} · evidence:{' '}
                          {ruleDraftPreviewByRefinementId[s.id]?.evidence_archive_ids.length}
                        </div>
                        <div className="mt-2">
                          <div className="text-[11px] text-white/50">title</div>
                          <div className="text-xs text-white">
                            {ruleDraftPreviewByRefinementId[s.id]?.title || '（空）'}
                          </div>
                        </div>
                        <div className="mt-2">
                          <div className="text-[11px] text-white/50">rule_text</div>
                          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/85">
                            {ruleDraftPreviewByRefinementId[s.id]?.rule_text || '（空）'}
                          </pre>
                        </div>
                        <div className="mt-2 grid gap-2 md:grid-cols-2">
                          <div>
                            <div className="text-[11px] text-white/50">rationale_text</div>
                            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/75">
                              {ruleDraftPreviewByRefinementId[s.id]?.rationale_text || '（空）'}
                            </pre>
                          </div>
                          <div>
                            <div className="text-[11px] text-white/50">applicability_text</div>
                            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/75">
                              {ruleDraftPreviewByRefinementId[s.id]?.applicability_text || '（空）'}
                            </pre>
                          </div>
                        </div>
                        <div className="mt-2">
                          <div className="text-[11px] text-white/50">risks_text</div>
                          <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/75">
                            {ruleDraftPreviewByRefinementId[s.id]?.risks_text || '（空）'}
                          </pre>
                        </div>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] text-white/45">
                            raw_extraction_output
                          </summary>
                          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/70">
                            {ruleDraftPreviewByRefinementId[s.id]?.raw_extraction_output || '（空）'}
                          </pre>
                        </details>
                      </div>
                    )}

                    {templateDraftPreviewByRefinementId[s.id] && (
                      <div className="mt-3 rounded-md border border-white/10 bg-black/20 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-white/80">
                            模板候选草案预览
                          </div>
                          <button
                            type="button"
                            onClick={() => saveTemplateDraftPreview(s.id)}
                            className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/90 hover:bg-white/10"
                          >
                            保存模板草案
                          </button>
                        </div>
                        <div className="mt-2 text-[11px] text-white/60">
                          status: {templateDraftPreviewByRefinementId[s.id]?.status} · evidence:{' '}
                          {templateDraftPreviewByRefinementId[s.id]?.evidence_archive_ids.length}
                        </div>
                        <div className="mt-2">
                          <div className="text-[11px] text-white/50">title</div>
                          <div className="text-xs text-white">
                            {templateDraftPreviewByRefinementId[s.id]?.title || '（空）'}
                          </div>
                        </div>
                        <div className="mt-2">
                          <div className="text-[11px] text-white/50">template_text</div>
                          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/85">
                            {templateDraftPreviewByRefinementId[s.id]?.template_text || '（空）'}
                          </pre>
                        </div>
                        <div className="mt-2 grid gap-2 md:grid-cols-2">
                          <div>
                            <div className="text-[11px] text-white/50">suggested_blocks_text</div>
                            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/75">
                              {templateDraftPreviewByRefinementId[s.id]?.suggested_blocks_text ||
                                '（空）'}
                            </pre>
                          </div>
                          <div>
                            <div className="text-[11px] text-white/50">output_format_text</div>
                            <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/75">
                              {templateDraftPreviewByRefinementId[s.id]?.output_format_text || '（空）'}
                            </pre>
                          </div>
                        </div>
                        <div className="mt-2">
                          <div className="text-[11px] text-white/50">risks_text</div>
                          <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-[11px] text-white/75">
                            {templateDraftPreviewByRefinementId[s.id]?.risks_text || '（空）'}
                          </pre>
                        </div>
                        <details className="mt-2">
                          <summary className="cursor-pointer text-[11px] text-white/45">
                            raw_extraction_output
                          </summary>
                          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/70">
                            {templateDraftPreviewByRefinementId[s.id]?.raw_extraction_output ||
                              '（空）'}
                          </pre>
                        </details>
                      </div>
                    )}
                  </div>

                  {(
                    [
                      ['common_patterns_text', '共性模式'],
                      ['differences_text', '差异'],
                      ['candidate_rules_text', '候选规则'],
                      ['candidate_templates_text', '候选模板'],
                      ['risks_text', '风险'],
                      ['model_notes_text', '模型备注'],
                    ] as const
                  ).map(([k, lab]) => {
                    const text = String((s as unknown as Record<string, string>)[k] ?? '')
                    return (
                    <div key={k}>
                      <div className="text-white/50">{lab}</div>
                      <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/85">
                        {text || '（空）'}
                      </pre>
                    </div>
                  )})}
                  <details>
                    <summary className="cursor-pointer text-white/45">原始模型输出（raw_llm_output）</summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/75">
                      {s.raw_llm_output || '（空）'}
                    </pre>
                  </details>
                  <div className="text-white/40">记录 id: {s.id}</div>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">候选管理小面板（极简）</div>
            <div className="mt-1 text-xs text-white/60">
              统一查看已保存候选；可切换状态（待处理 / 已采纳 / 已废弃 / 已升格）。已采纳后可显式升格为 ForgeRule / PromptTemplate（不自动）。
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setDraftPanelTab('rule')}
              className={[
                'rounded-md border px-2.5 py-1',
                draftPanelTab === 'rule'
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
              ].join(' ')}
            >
              规则草案（{normalizedRuleDrafts.length}）
            </button>
            <button
              type="button"
              onClick={() => setDraftPanelTab('template')}
              className={[
                'rounded-md border px-2.5 py-1',
                draftPanelTab === 'template'
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
              ].join(' ')}
            >
              模板草案（{normalizedTemplateDrafts.length}）
            </button>
          </div>
        </header>

        {draftPanelTab === 'rule' && (
          <div className="mt-4 space-y-2">
            {normalizedRuleDrafts.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无规则候选草案。请在上方提炼记录中点击“生成规则候选草案”并保存。
              </div>
            )}
            {normalizedRuleDrafts.map((d) => {
              const expanded = expandedRuleDraftId === d.id
              const canRollback = d.status === 'curated'
              const rb = ruleRollbackByDraftId[d.id]
              return (
                <div
                  key={d.id}
                  className="rounded-lg border border-white/10 bg-black/20 p-3"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedRuleDraftId((x) => (x === d.id ? null : d.id))}
                    className="w-full text-left"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {d.title || '（无标题规则草案）'}
                        </div>
                        <div className="mt-0.5 text-xs text-white/55">
                          {d.created_at.slice(0, 19).replace('T', ' ')} · 状态: {draftStatusLabelZh(d.status)}（
                          {d.status}） · evidence: {d.evidence_archive_ids.length}
                        </div>
                      </div>
                      <div className="shrink-0 text-xs text-white/50">
                        {expanded ? '点击收起' : '点击展开'}
                      </div>
                    </div>
                  </button>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-white/50">状态</span>
                    <select
                      value={d.status}
                      onChange={(e) =>
                        updateRuleDraftStatus(
                          d.id,
                          e.target.value as RuleCandidateDraft['status'],
                        )
                      }
                      className="rounded-md border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none"
                    >
                      {DRAFT_STATUSES_CANDIDATE_FULL.map((s) => (
                        <option key={s} value={s}>
                          {draftStatusSelectLabel(s)}
                        </option>
                      ))}
                    </select>
                    <span className="text-white/40">updated_at: {d.updated_at.slice(0, 19).replace('T', ' ')}</span>
                    {canRollback && (
                      <button
                        type="button"
                        onClick={() => openRuleRollback(d)}
                        className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/15"
                      >
                        升格为 ForgeRule（补字段）
                      </button>
                    )}
                  </div>
                  {rb?.submit_ok && (
                    <div className="mt-2 text-xs text-emerald-200">{rb.submit_ok}</div>
                  )}
                  {rb?.postPromote?.kind === 'forge_rule' && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {props.onOpenForgeRules && (
                        <button
                          type="button"
                          onClick={() => props.onOpenForgeRules?.()}
                          className="rounded-md border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                        >
                          前往正式规则页
                        </button>
                      )}
                      {props.onOpenAssets && (
                        <button
                          type="button"
                          onClick={() => props.onOpenAssets?.()}
                          className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-xs text-white/90 hover:bg-white/15"
                        >
                          前往资产总览
                        </button>
                      )}
                    </div>
                  )}
                  {rb?.submit_error && (
                    <div className="mt-2 text-xs text-red-300">{rb.submit_error}</div>
                  )}

                  {rb?.open && (
                    <div className="mt-3 space-y-3 rounded-md border border-white/10 bg-white/5 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-white/80">
                          升格表单：ForgeRule（仅已采纳草案）
                        </div>
                        <button
                          type="button"
                          onClick={() => closeRuleRollback(d.id)}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10"
                        >
                          关闭
                        </button>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block space-y-1">
                          <div className="text-white/60">rule_type（必填）</div>
                          <select
                            value={rb.rule_type}
                            onChange={(e) =>
                              setRuleRollbackByDraftId((prev) => ({
                                ...prev,
                                [d.id]: { ...(prev[d.id] as RuleRollbackForm), rule_type: e.target.value as any },
                              }))
                            }
                            className="w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs text-white outline-none"
                          >
                            <option value="">请选择</option>
                            {forgeRuleRepo.ruleTypes().map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <div className="text-white/60">target_position（必填）</div>
                          <select
                            value={rb.target_position}
                            onChange={(e) =>
                              setRuleRollbackByDraftId((prev) => ({
                                ...prev,
                                [d.id]: {
                                  ...(prev[d.id] as RuleRollbackForm),
                                  target_position: e.target.value as any,
                                },
                              }))
                            }
                            className="w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs text-white outline-none"
                          >
                            <option value="">请选择</option>
                            {forgeRuleRepo.targetPositions().map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="block space-y-1">
                        <div className="text-white/60">target_stage（必填）</div>
                        <input
                          value={rb.target_stage}
                          onChange={(e) =>
                            setRuleRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as RuleRollbackForm), target_stage: e.target.value },
                            }))
                          }
                          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                          placeholder="例如：story_generation / refine / decomposition（自由文本）"
                        />
                      </label>

                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block space-y-1">
                          <div className="text-white/60">default_enabled（必填）</div>
                          <select
                            value={rb.default_enabled == null ? '' : rb.default_enabled ? 'true' : 'false'}
                            onChange={(e) =>
                              setRuleRollbackByDraftId((prev) => ({
                                ...prev,
                                [d.id]: {
                                  ...(prev[d.id] as RuleRollbackForm),
                                  default_enabled:
                                    e.target.value === '' ? null : e.target.value === 'true',
                                },
                              }))
                            }
                            className="w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs text-white outline-none"
                          >
                            <option value="">请选择</option>
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        </label>
                        <div className="text-[11px] text-white/45">
                          追溯信息将以最小方式追加到 rationale 尾部（不污染主内容）。
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <div className="text-white/60">name（必填）</div>
                        <input
                          value={rb.name}
                          onChange={(e) =>
                            setRuleRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as RuleRollbackForm), name: e.target.value },
                            }))
                          }
                          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="text-white/60">rule_content（必填）</div>
                        <textarea
                          value={rb.rule_content}
                          onChange={(e) =>
                            setRuleRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as RuleRollbackForm), rule_content: e.target.value },
                            }))
                          }
                          rows={4}
                          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="text-white/60">trigger_conditions（预填，可改）</div>
                        <textarea
                          value={rb.trigger_conditions}
                          onChange={(e) =>
                            setRuleRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: {
                                ...(prev[d.id] as RuleRollbackForm),
                                trigger_conditions: e.target.value,
                              },
                            }))
                          }
                          rows={2}
                          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="text-white/60">rationale（预填，尾部含追溯）</div>
                        <textarea
                          value={rb.rationale}
                          onChange={(e) =>
                            setRuleRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as RuleRollbackForm), rationale: e.target.value },
                            }))
                          }
                          rows={3}
                          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="text-white/60">risks（预填，可改）</div>
                        <textarea
                          value={rb.risks}
                          onChange={(e) =>
                            setRuleRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as RuleRollbackForm), risks: e.target.value },
                            }))
                          }
                          rows={2}
                          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => submitRuleRollback(d)}
                          className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-xs text-white hover:bg-white/15"
                        >
                          确认升格并写入 ForgeRule
                        </button>
                      </div>
                    </div>
                  )}

                  {expanded && (
                    <div className="mt-3 space-y-3 border-t border-white/10 pt-3 text-xs">
                      <div>
                        <div className="text-white/50">rule_text</div>
                        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/85">
                          {d.rule_text || '（空）'}
                        </pre>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <div className="text-white/50">rationale_text</div>
                          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/75">
                            {d.rationale_text || '（空）'}
                          </pre>
                        </div>
                        <div>
                          <div className="text-white/50">applicability_text</div>
                          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/75">
                            {d.applicability_text || '（空）'}
                          </pre>
                        </div>
                      </div>
                      <div>
                        <div className="text-white/50">risks_text</div>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/75">
                          {d.risks_text || '（空）'}
                        </pre>
                      </div>
                      <details>
                        <summary className="cursor-pointer text-white/45">
                          raw_extraction_output
                        </summary>
                        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/70">
                          {d.raw_extraction_output || '（空）'}
                        </pre>
                      </details>
                      <div className="text-white/40">
                        id: {d.id} · source_refinement_id: {d.source_refinement_id}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {draftPanelTab === 'template' && (
          <div className="mt-4 space-y-2">
            {normalizedTemplateDrafts.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无模板候选草案。请在上方提炼记录中点击“生成模板候选草案”并保存。
              </div>
            )}
            {normalizedTemplateDrafts.map((d) => {
              const expanded = expandedTemplateDraftId === d.id
              const canRollback = d.status === 'curated'
              const rb = templateRollbackByDraftId[d.id]
              return (
                <div
                  key={d.id}
                  className="rounded-lg border border-white/10 bg-black/20 p-3"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedTemplateDraftId((x) => (x === d.id ? null : d.id))
                    }
                    className="w-full text-left"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {d.title || '（无标题模板草案）'}
                        </div>
                        <div className="mt-0.5 text-xs text-white/55">
                          {d.created_at.slice(0, 19).replace('T', ' ')} · 状态: {draftStatusLabelZh(d.status)}（
                          {d.status}） · evidence: {d.evidence_archive_ids.length}
                        </div>
                      </div>
                      <div className="shrink-0 text-xs text-white/50">
                        {expanded ? '点击收起' : '点击展开'}
                      </div>
                    </div>
                  </button>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-white/50">状态</span>
                    <select
                      value={d.status}
                      onChange={(e) =>
                        updateTemplateDraftStatus(
                          d.id,
                          e.target.value as TemplateCandidateDraft['status'],
                        )
                      }
                      className="rounded-md border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none"
                    >
                      {DRAFT_STATUSES_CANDIDATE_FULL.map((s) => (
                        <option key={s} value={s}>
                          {draftStatusSelectLabel(s)}
                        </option>
                      ))}
                    </select>
                    <span className="text-white/40">updated_at: {d.updated_at.slice(0, 19).replace('T', ' ')}</span>
                    {canRollback && (
                      <button
                        type="button"
                        onClick={() => openTemplateRollback(d)}
                        className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/15"
                      >
                        升格为 PromptTemplate（1 个 block）
                      </button>
                    )}
                  </div>
                  {rb?.submit_ok && (
                    <div className="mt-2 text-xs text-emerald-200">{rb.submit_ok}</div>
                  )}
                  {rb?.postPromote?.kind === 'prompt_template' && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {props.onOpenPromptTemplates && (
                        <button
                          type="button"
                          onClick={() => props.onOpenPromptTemplates?.()}
                          className="rounded-md border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                        >
                          前往正式模板页
                        </button>
                      )}
                      {props.onOpenAssets && (
                        <button
                          type="button"
                          onClick={() => props.onOpenAssets?.()}
                          className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-xs text-white/90 hover:bg-white/15"
                        >
                          前往资产总览
                        </button>
                      )}
                    </div>
                  )}
                  {rb?.submit_error && (
                    <div className="mt-2 text-xs text-red-300">{rb.submit_error}</div>
                  )}

                  {rb?.open && (
                    <div className="mt-3 space-y-3 rounded-md border border-white/10 bg-white/5 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-white/80">
                          升格表单：PromptTemplate（仅已采纳草案，严格 1 个 block）
                        </div>
                        <button
                          type="button"
                          onClick={() => closeTemplateRollback(d.id)}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10"
                        >
                          关闭
                        </button>
                      </div>

                      <label className="block space-y-1">
                        <div className="text-white/60">name（必填）</div>
                        <input
                          value={rb.name}
                          onChange={(e) =>
                            setTemplateRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as TemplateRollbackForm), name: e.target.value },
                            }))
                          }
                          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="text-white/60">stage（必填）</div>
                        <input
                          value={rb.stage}
                          onChange={(e) =>
                            setTemplateRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: { ...(prev[d.id] as TemplateRollbackForm), stage: e.target.value },
                            }))
                          }
                          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                          placeholder="自由文本，例如：story_generation / refine / decomposition"
                        />
                      </label>

                      <div className="grid gap-3 md:grid-cols-2">
                        <label className="block space-y-1">
                          <div className="text-white/60">block_type（必填）</div>
                          <select
                            value={rb.block_type}
                            onChange={(e) =>
                              setTemplateRollbackByDraftId((prev) => ({
                                ...prev,
                                [d.id]: { ...(prev[d.id] as TemplateRollbackForm), block_type: e.target.value as any },
                              }))
                            }
                            className="w-full rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs text-white outline-none"
                          >
                            <option value="">请选择</option>
                            {PROMPT_BLOCK_TYPES.map((bt) => (
                              <option key={bt} value={bt}>
                                {bt}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="text-[11px] text-white/45">
                          追溯信息将以最小方式追加到 block.content 尾部。
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <div className="text-white/60">block title（必填）</div>
                        <input
                          value={rb.block_title}
                          onChange={(e) =>
                            setTemplateRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: {
                                ...(prev[d.id] as TemplateRollbackForm),
                                block_title: e.target.value,
                              },
                            }))
                          }
                          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="text-white/60">block content（必填，预填 template_text）</div>
                        <textarea
                          value={rb.block_content}
                          onChange={(e) =>
                            setTemplateRollbackByDraftId((prev) => ({
                              ...prev,
                              [d.id]: {
                                ...(prev[d.id] as TemplateRollbackForm),
                                block_content: e.target.value,
                              },
                            }))
                          }
                          rows={6}
                          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                        />
                      </label>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => submitTemplateRollback(d)}
                          className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-xs text-white hover:bg-white/15"
                        >
                          确认升格并写入 PromptTemplate
                        </button>
                      </div>
                    </div>
                  )}

                  {expanded && (
                    <div className="mt-3 space-y-3 border-t border-white/10 pt-3 text-xs">
                      <div>
                        <div className="text-white/50">template_text</div>
                        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/85">
                          {d.template_text || '（空）'}
                        </pre>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <div className="text-white/50">suggested_blocks_text</div>
                          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/75">
                            {d.suggested_blocks_text || '（空）'}
                          </pre>
                        </div>
                        <div>
                          <div className="text-white/50">output_format_text</div>
                          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/75">
                            {d.output_format_text || '（空）'}
                          </pre>
                        </div>
                      </div>
                      <div>
                        <div className="text-white/50">risks_text</div>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-md bg-black/30 p-2 text-white/75">
                          {d.risks_text || '（空）'}
                        </pre>
                      </div>
                      <details>
                        <summary className="cursor-pointer text-white/45">
                          raw_extraction_output
                        </summary>
                        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-black/40 p-2 text-[11px] text-white/70">
                          {d.raw_extraction_output || '（空）'}
                        </pre>
                      </details>
                      <div className="text-white/40">
                        id: {d.id} · source_refinement_id: {d.source_refinement_id}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
