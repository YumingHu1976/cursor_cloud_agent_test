export type SourceComplexity = 'single' | 'composite'

export type AssetSourceType =
  | 'role_heavy'
  | 'template_heavy'
  | 'rule_heavy'
  | 'platform_heavy'
  | 'workflow_heavy'
  | 'example_heavy'
  | 'mixed'

export type DecomposeProtocol =
  | 'agent_profile_protocol'
  | 'prompt_template_protocol'
  | 'forge_rule_protocol'
  | 'platform_rule_protocol'
  | 'example_induction_protocol'
  | 'workflow_protocol'

export type ExtractableLayers = {
  role_layer: boolean
  template_layer: boolean
  rule_layer: boolean
  platform_layer: boolean
  workflow_layer: boolean
  example_layer: boolean
}

export type DecomposeTriageResult = {
  worth_decomposing: boolean
  confidence: number
  source_complexity: SourceComplexity
  asset_source_type: AssetSourceType
  primary_protocol: DecomposeProtocol | null
  secondary_protocols: DecomposeProtocol[]
  overall_judgement: string
  extractable_layers: ExtractableLayers
  reasons: string[]
  risks: string[]
  recommended_actions: string[]
  needs_human_confirmation: string[]
}

export type ExtractionBasis = {
  directly_supported: string[]
  abstracted_from_source: string[]
  uncertain_items: string[]
}

export type AgentProfileCandidate = {
  name: string
  category: string
  description: string
  role_definition: string
  authority_source: string
  core_skills: string[]
  style_features: string[]
  boundaries: string[]
  forbidden_items: string[]
  output_requirements: string[]
  source_prompt_text: string
  confidence_notes: string[]
}

export type AgentProfileDecomposeOutput = {
  agent_profile_candidate: AgentProfileCandidate
  extraction_basis: ExtractionBasis
  needs_human_confirmation: string[]
}

export type PromptTemplateCandidate = {
  template_name: string
  template_goal: string
  template_description: string
  required_inputs: string[]
  optional_inputs: string[]
  workflow_steps: string[]
  output_blocks: string[]
  formatting_requirements: string[]
  post_processing_steps: string[]
  source_prompt_text: string
  confidence_notes: string[]
}

export type PromptTemplateDecomposeOutput = {
  prompt_template_candidate: PromptTemplateCandidate
  extraction_basis: ExtractionBasis
  needs_human_confirmation: string[]
}

export type ForgeRuleCandidate = {
  rule_name: string
  rule_type: string
  rule_content: string
  priority_suggestion: 'high' | 'medium' | 'low'
  whether_generalizable: boolean
  confidence_notes: string[]
}

export type ForgeRuleDecomposeOutput = {
  forge_rule_candidates: ForgeRuleCandidate[]
  merged_rule_groups: string[]
  extraction_basis: ExtractionBasis
  needs_human_confirmation: string[]
}

