export type ISODateString = string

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

export type PromptTemplate = {
  id: string
  name: string
  stage: string
  /** 默认绑定的专业身份（单角色弱关联，可为空） */
  agent_profile_id?: string
  /** 默认叠加规则（弱关联，可为空） */
  default_rule_ids?: string[]
  structure_blocks: PromptBlock[]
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

export type DraftStatus = 'draft' | 'curated' | 'rejected'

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
  created_at: ISODateString
  updated_at: ISODateString
}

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

