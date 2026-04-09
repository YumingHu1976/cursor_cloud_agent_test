import type { StoryforgeTaskPromptInput } from './types'

export function buildStoryforgeExtractionTaskPrompt(input: StoryforgeTaskPromptInput): string {
  const riskHint =
    input.risk_mode === 'conservative'
      ? 'conservative：严格证据驱动，宁缺毋滥；候选可以为空。'
      : input.risk_mode === 'exploratory'
        ? 'exploratory：允许提出更多弱候选，但必须写清 warnings 与不确定性。'
        : 'balanced：平衡候选丰富度与证据严格性；不确定写入 warnings。'

  return [
    '## 任务',
    input.output_goal,
    '',
    '## 任务参数',
    `- dimension: ${input.dimension}`,
    `- risk_mode: ${input.risk_mode}（${riskHint}）`,
    '',
    '## refinement_context',
    input.refinement_context || '（空）',
    '',
    '## archive_text',
    input.archive_text || '（空）',
    '',
    '## decomposition_text',
    input.decomposition_text || '（空）',
    '',
    '## 输出协议（必须遵守）',
    '你必须只输出一个 JSON 对象，不要 Markdown，不要前后说明文字。结构必须为：',
    '{',
    '  "refinement_summary": {',
    '    "refinement_summary": "string",',
    '    "common_patterns_text": "string",',
    '    "differences_text": "string",',
    '    "candidate_rules_text": "string",',
    '    "candidate_templates_text": "string",',
    '    "risks_text": "string",',
    '    "model_notes_text": "string"',
    '  },',
    '  "rule_candidate_drafts": [',
    '    {',
    '      "title": "string",',
    '      "rule_text": "string",',
    '      "rationale_text": "string",',
    '      "applicability_text": "string",',
    '      "risks_text": "string"',
    '    }',
    '  ],',
    '  "template_candidate_drafts": [',
    '    {',
    '      "title": "string",',
    '      "template_text": "string",',
    '      "suggested_blocks_text": "string",',
    '      "output_format_text": "string",',
    '      "risks_text": "string"',
    '    }',
    '  ],',
    '  "warnings": ["string"]',
    '}',
    '',
    '补充约束：',
    '- 所有 *text 字段都允许多行长文本。',
    '- rationale_text/applicability_text/risks_text 等字段允许为空字符串，但必须存在该键。',
    '- 若没有候选草案，请返回空数组 []。',
  ].join('\n')
}

