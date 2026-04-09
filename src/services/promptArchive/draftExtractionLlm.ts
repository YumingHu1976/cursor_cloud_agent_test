import type { DimensionRefinement } from '../../domain/models'
import type { LlmMessage } from '../llm/types'
import { storyforgeExtractionSystemPrompt } from './extractionProtocol/systemPrompt'
import { buildStoryforgeExtractionTaskPrompt } from './extractionProtocol/taskPromptBuilder'
import { parseStoryforgeExtractionOutput } from './extractionProtocol/parser'

export type RuleDraftExtractPayload = {
  title: string
  rule_text: string
  rationale_text?: string
  applicability_text?: string
  risks_text?: string
}

export type TemplateDraftExtractPayload = {
  title: string
  template_text: string
  suggested_blocks_text?: string
  output_format_text?: string
  risks_text?: string
}

export function buildRuleDraftExtractionMessages(
  refinement: DimensionRefinement,
): LlmMessage[] {
  const system = storyforgeExtractionSystemPrompt()
  const user = buildStoryforgeExtractionTaskPrompt({
    dimension: refinement.dimension,
    archive_text: '',
    decomposition_text: '',
    refinement_context: [
      `refinement_title: ${refinement.title}`,
      `refinement_summary: ${refinement.summary}`,
      `archive_ids: ${(refinement.archive_ids || []).join(', ')}`,
      '',
      'candidate_rules_text:',
      refinement.candidate_rules_text || '（空）',
      '',
      'common_patterns_text:',
      refinement.common_patterns_text || '（空）',
      '',
      'differences_text:',
      refinement.differences_text || '（空）',
      '',
      'risks_text:',
      refinement.risks_text || '（空）',
      '',
      'model_notes_text:',
      refinement.model_notes_text || '（空）',
      '',
      'raw_llm_output (evidence appendix):',
      refinement.raw_llm_output || '（空）',
    ].join('\n'),
    risk_mode: 'balanced',
    output_goal:
      '请仅生成 rule_candidate_drafts（至少 1 条，若证据不足可为空数组并写 warnings）。template_candidate_drafts 返回空数组。refinement_summary 请保持字段存在但可用空字符串。',
  })
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function buildTemplateDraftExtractionMessages(
  refinement: DimensionRefinement,
): LlmMessage[] {
  const system = storyforgeExtractionSystemPrompt()
  const user = buildStoryforgeExtractionTaskPrompt({
    dimension: refinement.dimension,
    archive_text: '',
    decomposition_text: '',
    refinement_context: [
      `refinement_title: ${refinement.title}`,
      `refinement_summary: ${refinement.summary}`,
      `archive_ids: ${(refinement.archive_ids || []).join(', ')}`,
      '',
      'candidate_templates_text:',
      refinement.candidate_templates_text || '（空）',
      '',
      'common_patterns_text:',
      refinement.common_patterns_text || '（空）',
      '',
      'differences_text:',
      refinement.differences_text || '（空）',
      '',
      'risks_text:',
      refinement.risks_text || '（空）',
      '',
      'model_notes_text:',
      refinement.model_notes_text || '（空）',
      '',
      'raw_llm_output (evidence appendix):',
      refinement.raw_llm_output || '（空）',
    ].join('\n'),
    risk_mode: 'balanced',
    output_goal:
      '请仅生成 template_candidate_drafts（至少 1 条，若证据不足可为空数组并写 warnings）。rule_candidate_drafts 返回空数组。refinement_summary 请保持字段存在但可用空字符串。',
  })
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function parseRuleDraftExtractionPayload(text: string):
  | { ok: true; data: RuleDraftExtractPayload }
  | { ok: false; raw: string; message: string } {
  const parsed = parseStoryforgeExtractionOutput(text)
  if (!parsed.ok) return { ok: false, raw: parsed.error.raw, message: parsed.error.message }
  const first = parsed.data.rule_candidate_drafts[0]
  if (!first) {
    return {
      ok: false,
      raw: text,
      message: '协议解析成功，但 rule_candidate_drafts 为空数组。',
    }
  }
  return { ok: true, data: first }
}

export function parseTemplateDraftExtractionPayload(text: string):
  | { ok: true; data: TemplateDraftExtractPayload }
  | { ok: false; raw: string; message: string } {
  const parsed = parseStoryforgeExtractionOutput(text)
  if (!parsed.ok) return { ok: false, raw: parsed.error.raw, message: parsed.error.message }
  const first = parsed.data.template_candidate_drafts[0]
  if (!first) {
    return {
      ok: false,
      raw: text,
      message: '协议解析成功，但 template_candidate_drafts 为空数组。',
    }
  }
  return { ok: true, data: first }
}

