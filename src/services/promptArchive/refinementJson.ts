import type { RefinementDimension } from '../../domain/models'
import type { StoryforgeExtractionOutput } from './extractionProtocol/types'

export type RefinementLlmPayload = {
  title: string
  summary: string
  common_patterns_text: string
  differences_text: string
  candidate_rules_text: string
  candidate_templates_text: string
  risks_text: string
  model_notes_text: string
}

/** 协议输出 → 现有 DimensionRefinement 所需字段（页面仍掌握落库权） */
export function mapProtocolToRefinementPayload(
  dimension: RefinementDimension,
  out: StoryforgeExtractionOutput,
): RefinementLlmPayload {
  const title = `${refinementDimensionLabel(dimension)} 提炼`
  return {
    title,
    summary: out.refinement_summary.refinement_summary,
    common_patterns_text: out.refinement_summary.common_patterns_text,
    differences_text: out.refinement_summary.differences_text,
    candidate_rules_text: out.refinement_summary.candidate_rules_text,
    candidate_templates_text: out.refinement_summary.candidate_templates_text,
    risks_text: out.refinement_summary.risks_text,
    model_notes_text: [
      out.refinement_summary.model_notes_text,
      out.warnings.length ? `\n\n[protocol warnings]\n- ${out.warnings.join('\n- ')}` : '',
    ]
      .join('')
      .trim(),
  }
}

export function refinementDimensionLabel(d: RefinementDimension): string {
  const map: Record<RefinementDimension, string> = {
    role: '角色 / 身份（role）',
    skills: '技能 / 能力（skills）',
    style: '风格 / 语气（style）',
    constraints: '约束 / 边界（constraints）',
    output: '输出 / 格式（output）',
    retrieval: '检索 / 上下文（retrieval）',
  }
  return map[d]
}
