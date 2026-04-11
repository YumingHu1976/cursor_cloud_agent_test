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
  DimensionRefinement,
  RefinementDimension,
  RuleCandidateDraft,
  ResearchTopicCandidateDraft,
  TemplateCandidateDraft,
  DraftStatus,
} from '../domain/models'

function nowIso() {
  return new Date().toISOString()
}

function newId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return (crypto as any).randomUUID()
  }
  return `id_${Math.random().toString(16).slice(2)}_${Date.now()}`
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

