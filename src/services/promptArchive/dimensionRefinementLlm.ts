import type {
  PromptArchive,
  PromptArchiveDecomposition,
  RefinementDimension,
} from '../../domain/models'
import type { LlmMessage } from '../llm/types'
import { refinementDimensionLabel } from './refinementJson'
import { storyforgeExtractionSystemPrompt } from './extractionProtocol/systemPrompt'
import { buildStoryforgeExtractionTaskPrompt } from './extractionProtocol/taskPromptBuilder'

function partForDimension(
  d: RefinementDimension,
  dec: PromptArchiveDecomposition | undefined,
): string {
  if (!dec) return '（尚无拆解）'
  switch (d) {
    case 'role':
      return dec.role_part || '（空）'
    case 'skills':
      return dec.skill_part || '（空）'
    case 'style':
      return dec.style_part || '（空）'
    case 'constraints':
      return dec.constraints_part || '（空）'
    case 'output':
      return dec.output_part || '（空）'
    case 'retrieval':
      return dec.retrieval_part || '（空）'
  }
}

export function buildDimensionRefinementMessages(
  dimension: RefinementDimension,
  archives: PromptArchive[],
  decompositionsByArchiveId: Map<string, PromptArchiveDecomposition>,
): LlmMessage[] {
  const dimLabel = refinementDimensionLabel(dimension)
  const blocks = archives.map((a, i) => {
    const dec = decompositionsByArchiveId.get(a.id)
    return [
      `### 档案 ${i + 1}`,
      `- 标题: ${a.title || '(无标题)'}`,
      `- 来源: ${a.source || '—'}`,
      `- 类别: ${a.category || '—'}`,
      `- 标签: ${(a.tags || []).join(', ') || '—'}`,
      '',
      '#### 原始全文',
      a.raw_text || '（空）',
      '',
      `#### 与目标维度「${dimLabel}」相关的拆解片段（若有）`,
      partForDimension(dimension, dec),
      '',
    ].join('\n')
  })

  const system = storyforgeExtractionSystemPrompt()
  const task = buildStoryforgeExtractionTaskPrompt({
    dimension,
    archive_text: blocks.join('\n'),
    decomposition_text: `与目标维度「${dimLabel}」相关的拆解片段已内嵌在每条档案块中。`,
    refinement_context: `单维提炼（DimensionRefinement）。本次目标维度：${dimLabel}。`,
    risk_mode: 'balanced',
    output_goal:
      '请完成单维提炼：输出 refinement_summary（文本主导）并给出候选规则/候选模板的文本总结字段。rule_candidate_drafts 与 template_candidate_drafts 允许为空数组。',
  })

  return [
    { role: 'system', content: system },
    { role: 'user', content: task },
  ]
}
