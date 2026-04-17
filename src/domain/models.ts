export type ISODateString = string

export type RenderScenario = 'portrait' | 'landscape' | 'product' | 'general'

export type RenderConfig = {
  scenario: RenderScenario
  /** 例如：1:1 / 3:4 / 4:3 / 16:9 */
  aspectRatio: string
  /** 风格强度（0-100 的抽象刻度，便于 UI） */
  styleStrength: number
  /** 细节强度（0-100） */
  detailStrength: number
  /** 结构/约束强度（0-100） */
  constraintStrength: number
  /** 可选：建议负面词（可为空） */
  negative?: string[]
}

export type JimengParams = {
  aspect_ratio: string
  style_strength: '强' | '中' | '弱'
  detail_level: '高' | '中' | '低'
  quality: '高清' | '标准'
  negative_prompt?: string
}

/**
 * 文生图 Prompt 固定 7 维（不允许动态扩展）
 */
export type TextToImagePromptDimension =
  | 'style'
  | 'perspective'
  | 'subject'
  | 'background'
  | 'details'
  | 'lighting'
  | 'quality'

export type PromptDimensionTermSource = 'manual' | 'ai_split' | 'ai_generate' | 'ai_enhance'

/**
 * prompt.dimension.term（提示词库）
 */
export type PromptDimensionTerm = {
  id: string
  name: string
  dimension: TextToImagePromptDimension
  weight: number
  usage_count: number
  source: PromptDimensionTermSource
  active: boolean
  /** 拼接页「一键补全」等流程生成的新词条标记 */
  is_ai_generated?: boolean
  /** 风格锁定注入/补全的词条标记（可选，不强依赖） */
  is_style_locked?: boolean
  created_at: ISODateString
  updated_at: ISODateString
}

/**
 * prompt.dimension.record（一次拆解记录）
 */
export type PromptDimensionRecord = {
  id: string
  original_prompt: string
  style_text: string
  perspective_text: string
  subject_text: string
  background_text: string
  details_text: string
  lighting_text: string
  quality_text: string
  created_at: ISODateString
  updated_at: ISODateString
}

/**
 * prompt.dimension.relation（提示词关联关系 / 共现统计）
 * - term_a_id / term_b_id：无向边（存储时保证 term_a_id < term_b_id）
 */
export type PromptDimensionRelation = {
  id: string
  term_a_id: string
  term_b_id: string
  co_occurrence: number
  updated_at: ISODateString
}

export type RenderSnapshot = {
  id: string
  created_at: ISODateString
  updated_at: ISODateString

  // 最终结果
  prompt: string

  // 通用参数
  config: RenderConfig

  // 引擎适配参数（即梦中文参数）
  engine_params: JimengParams

  // 恢复上下文
  selected_term_ids: string[]
  style_preset_id?: string | null

  // 结果归类
  scene_type?: RenderScenario

  // 可选备注
  note?: string

  is_favorite?: boolean
  tags?: string[]

  last_edited_at?: ISODateString | null
  parent_snapshot_id?: string | null

  is_template?: boolean
}

export type TextToImageSettings = {
  recommendTopN: number
  templateRecommendTopN: number

  /** 默认风格锁定：null 表示不默认锁定 */
  defaultStylePresetId: string | null

  templateImportStrategy: 'skip' | 'keep_newer' | 'overwrite'

  /** 一键成图默认偏好（仅作为默认值，不强制覆盖显式判断结果） */
  defaultRenderConfig: {
    scenario: RenderScenario
    aspectRatio: string
    styleStrength: number
    detailStrength: number
    constraintStrength: number
  }
}

export type AgentProfile = {
  id: string
  name: string
  category: string
  description: string
  role_definition: string
  authority_source: string
  core_skills: string[]
  style_features: string[]
  boundaries: string
  forbidden_items: string
  output_requirements: string
  retrieval_requirements: string
  is_active: boolean
  /** 原始角色 prompt（用于追溯/再解析） */
  source_prompt_text?: string
  created_at: ISODateString
  updated_at: ISODateString
}

export type PromptBlockType =
  | 'role'
  | 'skills'
  | 'style'
  | 'constraints'
  | 'output'
  | 'retrieval'

export type PromptBlock = {
  id: string
  block_type: PromptBlockType
  title: string
  content: string
}

/** 正式资产上记录的「由哪类候选升格」类型（程序可读） */
export type PromotedFromCandidateType = 'rule_candidate_draft' | 'template_candidate_draft'

export type PromptTemplate = {
  id: string
  name: string
  stage: string
  /** 默认绑定的专业身份（单角色弱关联，可为空） */
  agent_profile_id?: string
  /** 默认叠加规则（弱关联，可为空） */
  default_rule_ids?: string[]
  structure_blocks: PromptBlock[]
  /** 候选升格谱系（结构化，便于去重与总览） */
  promoted_from_candidate_draft_id?: string
  promoted_from_candidate_type?: PromotedFromCandidateType
  promoted_at?: ISODateString
  source_research_job_id?: string
  source_research_run_id?: string
  created_at: ISODateString
  updated_at: ISODateString
}

export type ForgeRuleType =
  | 'role_rule'
  | 'skill_rule'
  | 'style_rule'
  | 'constraint_rule'
  | 'output_rule'
  | 'retrieval_rule'
  | 'injection_rule'

export type ForgeRuleTargetPosition =
  | 'prepend_prompt'
  | 'append_prompt'
  | `before_block:${PromptBlockType}`
  | `after_block:${PromptBlockType}`

export type ForgeRule = {
  id: string
  name: string
  rule_type: ForgeRuleType
  target_stage: string
  target_position: ForgeRuleTargetPosition
  trigger_conditions: string
  rule_content: string
  rationale: string
  risks: string
  default_enabled: boolean
  /** 候选升格谱系（结构化，便于去重与总览） */
  promoted_from_candidate_draft_id?: string
  promoted_from_candidate_type?: PromotedFromCandidateType
  promoted_at?: ISODateString
  source_research_job_id?: string
  source_research_run_id?: string
  created_at: ISODateString
  updated_at: ISODateString
}

export type DecompositionFieldSource =
  | 'rule_extracted'
  | 'heuristic_extracted'
  | 'manual_input'
  | 'mock'

/** 单维提炼固定维度（与 Prompt 结构块对齐） */
export type RefinementDimension =
  | 'role'
  | 'skills'
  | 'style'
  | 'constraints'
  | 'output'
  | 'retrieval'

/** 一条原始 Prompt 档案（本地沉淀，非知识库） */
export type PromptArchive = {
  id: string
  title: string
  source: string
  category: string
  tags: string[]
  raw_text: string
  notes: string
  created_at: ISODateString
  updated_at: ISODateString
}

/** Prompt 档案的结构拆解（规则/启发式/人工/AI 辅助） */
export type PromptArchiveDecomposition = {
  archive_id: string
  role_part: string
  skill_part: string
  style_part: string
  constraints_part: string
  output_part: string
  retrieval_part: string
  example_part: string
  decomposition_notes: string
  updated_at: ISODateString
}

/** 一次单维提炼的归档结果 */
export type DimensionRefinement = {
  id: string
  dimension: RefinementDimension
  archive_ids: string[]
  /** 用于列表展示与后续检索的轻量标题 */
  title: string
  /** 用于列表索引的摘要（稳定字段） */
  summary: string
  /** 可选：轻量关键词索引（不要强依赖） */
  keywords?: string[]
  /** 可选：后续动作建议（文本主导） */
  suggested_next_actions?: string
  /** 可选：置信度/不确定性说明（文本主导） */
  confidence_note?: string
  /** 运行模型名（尽量记录；不强依赖） */
  model_name: string
  /** 最小状态：用于后续流程演进（当前主要用 saved） */
  status: 'draft' | 'saved'

  /** 文本主体字段：半结构化（文本主导 + 轻索引） */
  common_patterns_text: string
  differences_text: string
  candidate_rules_text: string
  candidate_templates_text: string
  risks_text: string
  model_notes_text: string
  /** 必须保留：原始 LLM 输出（便于后续按需二次结构化） */
  raw_llm_output: string
  created_at: ISODateString
  updated_at: ISODateString
}

/**
 * 候选层统一状态（最小扩展）：
 * - draft：待处理
 * - curated：已采纳（可进入显式升格）
 * - rejected：已废弃
 * - promoted：已升格为正式规则/模板（选题候选无正式库时一般不用此值）
 */
export type DraftStatus = 'draft' | 'curated' | 'rejected' | 'promoted'

/** 规则候选草案：中间层，不直接写入 ForgeRule */
export type RuleCandidateDraft = {
  id: string
  source_refinement_id: string
  dimension: RefinementDimension
  title: string
  /** 主资产：规则文本（允许多行、可读可编辑） */
  rule_text: string
  rationale_text?: string
  applicability_text?: string
  risks_text?: string
  evidence_archive_ids: string[]
  /** 必须保留：本次草案抽取的原始模型输出 */
  raw_extraction_output: string
  status: DraftStatus
  /** 升格后的正式 ForgeRule id（与正式侧 promoted_from 对查） */
  promoted_to_formal_id?: string
  created_at: ISODateString
  updated_at: ISODateString
}

/** 模板候选草案：中间层，不直接写入 PromptTemplate */
export type TemplateCandidateDraft = {
  id: string
  source_refinement_id: string
  dimension: RefinementDimension
  title: string
  /** 主资产：模板文本（允许包含结构块建议、示例等） */
  template_text: string
  suggested_blocks_text?: string
  output_format_text?: string
  risks_text?: string
  evidence_archive_ids: string[]
  /** 必须保留：本次草案抽取的原始模型输出 */
  raw_extraction_output: string
  status: DraftStatus
  /** 升格后的正式 PromptTemplate id */
  promoted_to_formal_id?: string
  created_at: ISODateString
  updated_at: ISODateString
}

/**
 * 研究选题候选：由定时研究 run **手动写入**本地候选层；OpenClaw 仍为真源。
 * 非正式资产，不入 ForgeRule / PromptArchive 等正式库。
 */
export type ResearchTopicCandidateDraft = {
  id: string
  title: string
  summary: string
  keywords?: string[]
  source_job_id: string
  source_job_name: string
  source_run_id: string
  /** run 开始/结束时间（以接口可得字段为准） */
  source_run_at: string | null
  /** 用于列表与总览展示的短摘录 */
  source_excerpt: string
  /** 原始 run.summary 全文（证据） */
  raw_research_text: string
  /** 若由 RawMineArchive 生成选题候选，记录档案 id（与定时研究页直写互斥去重键） */
  raw_mine_archive_id?: string
  status: DraftStatus
  created_at: ISODateString
  updated_at: ISODateString
}

/** 原矿归档：OpenClaw run 完整 Markdown 真源 + 派生 JSON（非 PromptTemplate / 非候选） */
export type RawMineArchiveStatus = 'raw' | 'reviewed' | 'used'

export type RawMineArchiveDerivedWork = {
  name: string
  timePosition?: string
  heatReasonSummary?: string
  categories?: string[]
  rawSignals?: string[]
  mineValues?: string[]
}

export type RawMineArchiveDerivedJson = {
  title?: string
  timeRange?: string
  works?: RawMineArchiveDerivedWork[]
  heatReasonCategories?: string[]
  mineValues?: string[]
  sourceMeta?: {
    presetKey?: string
    jobId?: string
    runId?: string
    sessionKey?: string
    sourceSummary?: string
    contentSource?: string
    contentLength?: number
  }
}

export type RawMineArchive = {
  id: string
  title: string
  presetKey: string
  jobId: string
  runId: string
  sessionKey?: string
  sourceSummary?: string
  /** 原矿来源标识（如 openclaw_push / manual_archive 等） */
  source?: string
  /** 原矿 md 真身在本机落盘的相对路径（相对 server/data） */
  rawFilePath?: string
  rawMarkdown: string
  derivedJson: RawMineArchiveDerivedJson
  status: RawMineArchiveStatus
  createdAt: ISODateString
  updatedAt: ISODateString
}

/** 列表接口轻量项（无 rawMarkdown / derivedJson） */
export type RawMineArchiveListItem = Pick<
  RawMineArchive,
  'id' | 'title' | 'presetKey' | 'jobId' | 'runId' | 'status' | 'createdAt' | 'updatedAt' | 'source' | 'rawFilePath'
>

export type DecompositionResult = {
  id: string
  source_text: string
  title: { value: string; source: DecompositionFieldSource; notes?: string }
  premise: { value: string; source: DecompositionFieldSource; notes?: string }
  scenes: { value: string[]; source: DecompositionFieldSource; notes?: string }
  characters: { value: string[]; source: DecompositionFieldSource; notes?: string }
  core_conflict: { value: string; source: DecompositionFieldSource; notes?: string }
  style_features: { value: string[]; source: DecompositionFieldSource; notes?: string }
  key_imagery: { value: string[]; source: DecompositionFieldSource; notes?: string }
  ending: { value: string; source: DecompositionFieldSource; notes?: string }
  editable_units: {
    value: Array<{ label: string; text: string }>
    source: DecompositionFieldSource
    notes?: string
  }
  created_at: ISODateString
  updated_at: ISODateString
}

