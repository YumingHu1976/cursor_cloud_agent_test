export type RiskMode = 'conservative' | 'balanced' | 'exploratory'

export type StoryforgeRefinementSummary = {
  refinement_summary: string
  common_patterns_text: string
  differences_text: string
  candidate_rules_text: string
  candidate_templates_text: string
  risks_text: string
  model_notes_text: string
}

export type StoryforgeRuleCandidateDraft = {
  title: string
  rule_text: string
  rationale_text?: string
  applicability_text?: string
  risks_text?: string
}

export type StoryforgeTemplateCandidateDraft = {
  title: string
  template_text: string
  suggested_blocks_text?: string
  output_format_text?: string
  risks_text?: string
}

export type StoryforgeExtractionOutput = {
  refinement_summary: StoryforgeRefinementSummary
  rule_candidate_drafts: StoryforgeRuleCandidateDraft[]
  template_candidate_drafts: StoryforgeTemplateCandidateDraft[]
  warnings: string[]
}

export type StoryforgeTaskPromptInput = {
  dimension: string
  archive_text: string
  decomposition_text: string
  refinement_context: string
  risk_mode: RiskMode
  output_goal: string
}

