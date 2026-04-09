import type {
  AgentProfileDecomposeOutput,
  DecomposeProtocol,
  DecomposeTriageResult,
  ForgeRuleDecomposeOutput,
  PromptTemplateDecomposeOutput,
  SourceComplexity,
  AssetSourceType,
} from './types'

type ParseStage =
  | 'parse:raw'
  | 'parse:stripFence'
  | 'parse:extractJsonObject'
  | 'validate'

export class PromptDecomposeParseError extends Error {
  parserName: string
  stage: ParseStage
  details?: string

  constructor(args: { parserName: string; stage: ParseStage; message: string; details?: string }) {
    super(`[${args.parserName}] ${args.message}`)
    this.name = 'PromptDecomposeParseError'
    this.parserName = args.parserName
    this.stage = args.stage
    this.details = args.details
  }
}

function stripFence(rawText: string): string {
  const t = rawText.trim()
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  return (m ? m[1] : t).trim()
}

function tail(s: string, n: number): string {
  if (s.length <= n) return s
  return s.slice(-n)
}

/**
 * 从文本中提取首个“完整 JSON 对象”片段（括号计数法）
 * - 忽略字符串内部花括号
 * - 处理转义引号
 * - 不做任何 JSON 修补
 */
function extractFirstJsonObject(text: string): { ok: true; json: string } | { ok: false; reason: string } {
  const s = text.trim()
  const start = s.indexOf('{')
  if (start < 0) return { ok: false, reason: '未找到 `{` 起始' }

  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < s.length; i++) {
    const ch = s[i]

    if (inStr) {
      if (esc) {
        esc = false
        continue
      }
      if (ch === '\\') {
        esc = true
        continue
      }
      if (ch === '"') {
        inStr = false
        continue
      }
      continue
    }

    if (ch === '"') {
      inStr = true
      continue
    }
    if (ch === '{') {
      depth++
      continue
    }
    if (ch === '}') {
      depth--
      if (depth === 0) {
        return { ok: true, json: s.slice(start, i + 1) }
      }
      continue
    }
  }

  return { ok: false, reason: '检测到 `{` 但未找到配平的 `}`（JSON 可能被截断）' }
}

function parseJsonThroughStages(parserName: string, rawText: string): unknown {
  const rawTrim = String(rawText ?? '').trim()
  if (!rawTrim) {
    throw new PromptDecomposeParseError({
      parserName,
      stage: 'parse:raw',
      message: 'parse failed: rawText is empty',
    })
  }

  const attempts: Array<{ stage: ParseStage; label: string; text: string }> = []
  attempts.push({ stage: 'parse:raw', label: 'raw', text: rawTrim })

  const fenced = stripFence(rawTrim)
  if (fenced !== rawTrim) attempts.push({ stage: 'parse:stripFence', label: 'stripFence(raw)', text: fenced })

  const extracted = extractFirstJsonObject(rawTrim)
  if (extracted.ok) {
    attempts.push({
      stage: 'parse:extractJsonObject',
      label: 'extractFirstJsonObject(raw)',
      text: extracted.json,
    })
  } else {
    const extractedFromFenced = extractFirstJsonObject(fenced)
    if (extractedFromFenced.ok) {
      attempts.push({
        stage: 'parse:extractJsonObject',
        label: 'extractFirstJsonObject(stripFence(raw))',
        text: extractedFromFenced.json,
      })
    }
  }

  let lastErr: Error | null = null
  for (const a of attempts) {
    try {
      return JSON.parse(a.text)
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error(String(e))
    }
  }

  // 增强诊断：区分截断/无 JSON/其它 parse 错误
  const extractCheck = extractFirstJsonObject(fenced)
  const truncatedHint =
    extractCheck.ok === false && extractCheck.reason.includes('截断')
      ? 'JSON appears truncated'
      : lastErr?.message.includes('Unexpected end of JSON input') ||
          lastErr?.message.includes('Unterminated string')
        ? 'JSON appears truncated'
        : ''

  throw new PromptDecomposeParseError({
    parserName,
    stage: 'parse:extractJsonObject',
    message: `parse failed: ${truncatedHint || 'not valid JSON'}`,
    details: [
      `raw_len=${rawTrim.length} raw_tail=${JSON.stringify(tail(rawTrim, 200))}`,
      `stripFence_len=${fenced.length} stripFence_tail=${JSON.stringify(tail(fenced, 200))}`,
      extractCheck.ok ? `extracted_len=${extractCheck.json.length}` : `extract_reason=${extractCheck.reason}`,
      lastErr ? `last_error=${lastErr.message}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
  })
}

function mustObj(parserName: string, stage: ParseStage, v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    throw new PromptDecomposeParseError({
      parserName,
      stage,
      message: `invalid field: ${path} must be an object`,
    })
  }
  return v as Record<string, unknown>
}

function mustStr(parserName: string, stage: ParseStage, v: unknown, path: string): string {
  if (typeof v !== 'string') {
    throw new PromptDecomposeParseError({
      parserName,
      stage,
      message: `invalid field: ${path} must be a string`,
    })
  }
  return v
}

function mustBool(parserName: string, stage: ParseStage, v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') {
    throw new PromptDecomposeParseError({
      parserName,
      stage,
      message: `invalid field: ${path} must be a boolean`,
    })
  }
  return v
}

function mustNum(parserName: string, stage: ParseStage, v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new PromptDecomposeParseError({
      parserName,
      stage,
      message: `invalid field: ${path} must be a finite number`,
    })
  }
  return v
}

function mustStrArr(parserName: string, stage: ParseStage, v: unknown, path: string): string[] {
  if (!Array.isArray(v)) {
    throw new PromptDecomposeParseError({
      parserName,
      stage,
      message: `invalid field: ${path} must be a string[]`,
    })
  }
  for (let i = 0; i < v.length; i++) {
    if (typeof v[i] !== 'string') {
      throw new PromptDecomposeParseError({
        parserName,
        stage,
        message: `invalid field: ${path}[${i}] must be a string`,
      })
    }
  }
  return v as string[]
}

function mustEnum<T extends string>(
  parserName: string,
  stage: ParseStage,
  v: unknown,
  path: string,
  allowed: readonly T[],
): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    throw new PromptDecomposeParseError({
      parserName,
      stage,
      message: `invalid field: ${path} must be one of ${allowed.join(' | ')}`,
    })
  }
  return v as T
}

function mustNullableEnum<T extends string>(
  parserName: string,
  stage: ParseStage,
  v: unknown,
  path: string,
  allowed: readonly T[],
): T | null {
  if (v === null) return null
  return mustEnum(parserName, stage, v, path, allowed)
}

const SOURCE_COMPLEXITY: readonly SourceComplexity[] = ['single', 'composite'] as const
const ASSET_SOURCE_TYPE: readonly AssetSourceType[] = [
  'role_heavy',
  'template_heavy',
  'rule_heavy',
  'platform_heavy',
  'workflow_heavy',
  'example_heavy',
  'mixed',
] as const
const PROTOCOLS: readonly DecomposeProtocol[] = [
  'agent_profile_protocol',
  'prompt_template_protocol',
  'forge_rule_protocol',
  'platform_rule_protocol',
  'example_induction_protocol',
  'workflow_protocol',
] as const

export function parseDecomposeTriageResult(rawText: string): DecomposeTriageResult {
  const parserName = 'parseDecomposeTriageResult'
  const obj = mustObj(parserName, 'validate', parseJsonThroughStages(parserName, rawText), 'root')

  const extractable_layers = mustObj(parserName, 'validate', obj.extractable_layers, 'extractable_layers')
  return {
    worth_decomposing: mustBool(parserName, 'validate', obj.worth_decomposing, 'worth_decomposing'),
    confidence: mustNum(parserName, 'validate', obj.confidence, 'confidence'),
    source_complexity: mustEnum(parserName, 'validate', obj.source_complexity, 'source_complexity', SOURCE_COMPLEXITY),
    asset_source_type: mustEnum(parserName, 'validate', obj.asset_source_type, 'asset_source_type', ASSET_SOURCE_TYPE),
    primary_protocol: mustNullableEnum(parserName, 'validate', obj.primary_protocol, 'primary_protocol', PROTOCOLS),
    secondary_protocols: (() => {
      const arr = mustStrArr(parserName, 'validate', obj.secondary_protocols, 'secondary_protocols')
      for (let i = 0; i < arr.length; i++) {
        // 枚举校验
        mustEnum(parserName, 'validate', arr[i], `secondary_protocols[${i}]`, PROTOCOLS)
      }
      return arr as DecomposeProtocol[]
    })(),
    overall_judgement: mustStr(parserName, 'validate', obj.overall_judgement, 'overall_judgement'),
    extractable_layers: {
      role_layer: mustBool(parserName, 'validate', extractable_layers.role_layer, 'extractable_layers.role_layer'),
      template_layer: mustBool(parserName, 'validate', extractable_layers.template_layer, 'extractable_layers.template_layer'),
      rule_layer: mustBool(parserName, 'validate', extractable_layers.rule_layer, 'extractable_layers.rule_layer'),
      platform_layer: mustBool(parserName, 'validate', extractable_layers.platform_layer, 'extractable_layers.platform_layer'),
      workflow_layer: mustBool(parserName, 'validate', extractable_layers.workflow_layer, 'extractable_layers.workflow_layer'),
      example_layer: mustBool(parserName, 'validate', extractable_layers.example_layer, 'extractable_layers.example_layer'),
    },
    reasons: mustStrArr(parserName, 'validate', obj.reasons, 'reasons'),
    risks: mustStrArr(parserName, 'validate', obj.risks, 'risks'),
    recommended_actions: mustStrArr(parserName, 'validate', obj.recommended_actions, 'recommended_actions'),
    needs_human_confirmation: mustStrArr(parserName, 'validate', obj.needs_human_confirmation, 'needs_human_confirmation'),
  }
}

export function parseAgentProfileDecomposeOutput(rawText: string): AgentProfileDecomposeOutput {
  const parserName = 'parseAgentProfileDecomposeOutput'
  const obj = mustObj(parserName, 'validate', parseJsonThroughStages(parserName, rawText), 'root')

  if (!('agent_profile_candidate' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: agent_profile_candidate' })
  }
  if (!('extraction_basis' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: extraction_basis' })
  }
  if (!('needs_human_confirmation' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: needs_human_confirmation' })
  }

  const c = mustObj(parserName, 'validate', obj.agent_profile_candidate, 'agent_profile_candidate')
  const basis = mustObj(parserName, 'validate', obj.extraction_basis, 'extraction_basis')

  return {
    agent_profile_candidate: {
      name: mustStr(parserName, 'validate', c.name, 'agent_profile_candidate.name'),
      category: mustStr(parserName, 'validate', c.category, 'agent_profile_candidate.category'),
      description: mustStr(parserName, 'validate', c.description, 'agent_profile_candidate.description'),
      role_definition: mustStr(parserName, 'validate', c.role_definition, 'agent_profile_candidate.role_definition'),
      authority_source: mustStr(parserName, 'validate', c.authority_source, 'agent_profile_candidate.authority_source'),
      core_skills: mustStrArr(parserName, 'validate', c.core_skills, 'agent_profile_candidate.core_skills'),
      style_features: mustStrArr(parserName, 'validate', c.style_features, 'agent_profile_candidate.style_features'),
      boundaries: mustStrArr(parserName, 'validate', c.boundaries, 'agent_profile_candidate.boundaries'),
      forbidden_items: mustStrArr(parserName, 'validate', c.forbidden_items, 'agent_profile_candidate.forbidden_items'),
      output_requirements: mustStrArr(parserName, 'validate', c.output_requirements, 'agent_profile_candidate.output_requirements'),
      source_prompt_text: mustStr(parserName, 'validate', c.source_prompt_text, 'agent_profile_candidate.source_prompt_text'),
      confidence_notes: mustStrArr(parserName, 'validate', c.confidence_notes, 'agent_profile_candidate.confidence_notes'),
    },
    extraction_basis: {
      directly_supported: mustStrArr(parserName, 'validate', basis.directly_supported, 'extraction_basis.directly_supported'),
      abstracted_from_source: mustStrArr(parserName, 'validate', basis.abstracted_from_source, 'extraction_basis.abstracted_from_source'),
      uncertain_items: mustStrArr(parserName, 'validate', basis.uncertain_items, 'extraction_basis.uncertain_items'),
    },
    needs_human_confirmation: mustStrArr(parserName, 'validate', obj.needs_human_confirmation, 'needs_human_confirmation'),
  }
}

export function parsePromptTemplateDecomposeOutput(rawText: string): PromptTemplateDecomposeOutput {
  const parserName = 'parsePromptTemplateDecomposeOutput'
  const obj = mustObj(parserName, 'validate', parseJsonThroughStages(parserName, rawText), 'root')

  if (!('prompt_template_candidate' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: prompt_template_candidate' })
  }
  if (!('extraction_basis' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: extraction_basis' })
  }
  if (!('needs_human_confirmation' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: needs_human_confirmation' })
  }

  const c = mustObj(parserName, 'validate', obj.prompt_template_candidate, 'prompt_template_candidate')
  const basis = mustObj(parserName, 'validate', obj.extraction_basis, 'extraction_basis')

  return {
    prompt_template_candidate: {
      template_name: mustStr(parserName, 'validate', c.template_name, 'prompt_template_candidate.template_name'),
      template_goal: mustStr(parserName, 'validate', c.template_goal, 'prompt_template_candidate.template_goal'),
      template_description: mustStr(parserName, 'validate', c.template_description, 'prompt_template_candidate.template_description'),
      required_inputs: mustStrArr(parserName, 'validate', c.required_inputs, 'prompt_template_candidate.required_inputs'),
      optional_inputs: mustStrArr(parserName, 'validate', c.optional_inputs, 'prompt_template_candidate.optional_inputs'),
      workflow_steps: mustStrArr(parserName, 'validate', c.workflow_steps, 'prompt_template_candidate.workflow_steps'),
      output_blocks: mustStrArr(parserName, 'validate', c.output_blocks, 'prompt_template_candidate.output_blocks'),
      formatting_requirements: mustStrArr(parserName, 'validate', c.formatting_requirements, 'prompt_template_candidate.formatting_requirements'),
      post_processing_steps: mustStrArr(parserName, 'validate', c.post_processing_steps, 'prompt_template_candidate.post_processing_steps'),
      source_prompt_text: mustStr(parserName, 'validate', c.source_prompt_text, 'prompt_template_candidate.source_prompt_text'),
      confidence_notes: mustStrArr(parserName, 'validate', c.confidence_notes, 'prompt_template_candidate.confidence_notes'),
    },
    extraction_basis: {
      directly_supported: mustStrArr(parserName, 'validate', basis.directly_supported, 'extraction_basis.directly_supported'),
      abstracted_from_source: mustStrArr(parserName, 'validate', basis.abstracted_from_source, 'extraction_basis.abstracted_from_source'),
      uncertain_items: mustStrArr(parserName, 'validate', basis.uncertain_items, 'extraction_basis.uncertain_items'),
    },
    needs_human_confirmation: mustStrArr(parserName, 'validate', obj.needs_human_confirmation, 'needs_human_confirmation'),
  }
}

export function parseForgeRuleDecomposeOutput(rawText: string): ForgeRuleDecomposeOutput {
  const parserName = 'parseForgeRuleDecomposeOutput'
  const obj = mustObj(parserName, 'validate', parseJsonThroughStages(parserName, rawText), 'root')

  if (!('forge_rule_candidates' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: forge_rule_candidates' })
  }
  if (!('merged_rule_groups' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: merged_rule_groups' })
  }
  if (!('extraction_basis' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: extraction_basis' })
  }
  if (!('needs_human_confirmation' in obj)) {
    throw new PromptDecomposeParseError({ parserName, stage: 'validate', message: 'missing field: needs_human_confirmation' })
  }

  const candidatesRaw = obj.forge_rule_candidates
  if (!Array.isArray(candidatesRaw)) {
    throw new PromptDecomposeParseError({
      parserName,
      stage: 'validate',
      message: 'invalid field: forge_rule_candidates must be an array',
    })
  }

  const merged_rule_groups = mustStrArr(parserName, 'validate', obj.merged_rule_groups, 'merged_rule_groups')
  const basis = mustObj(parserName, 'validate', obj.extraction_basis, 'extraction_basis')

  const candidates = candidatesRaw.map((x, i) => {
    const r = mustObj(parserName, 'validate', x, `forge_rule_candidates[${i}]`)
    const priority = mustEnum(parserName, 'validate', r.priority_suggestion, `forge_rule_candidates[${i}].priority_suggestion`, [
      'high',
      'medium',
      'low',
    ] as const)
    return {
      rule_name: mustStr(parserName, 'validate', r.rule_name, `forge_rule_candidates[${i}].rule_name`),
      rule_type: mustStr(parserName, 'validate', r.rule_type, `forge_rule_candidates[${i}].rule_type`),
      rule_content: mustStr(parserName, 'validate', r.rule_content, `forge_rule_candidates[${i}].rule_content`),
      priority_suggestion: priority,
      whether_generalizable: mustBool(parserName, 'validate', r.whether_generalizable, `forge_rule_candidates[${i}].whether_generalizable`),
      confidence_notes: mustStrArr(parserName, 'validate', r.confidence_notes, `forge_rule_candidates[${i}].confidence_notes`),
    }
  })

  return {
    forge_rule_candidates: candidates,
    merged_rule_groups,
    extraction_basis: {
      directly_supported: mustStrArr(parserName, 'validate', basis.directly_supported, 'extraction_basis.directly_supported'),
      abstracted_from_source: mustStrArr(parserName, 'validate', basis.abstracted_from_source, 'extraction_basis.abstracted_from_source'),
      uncertain_items: mustStrArr(parserName, 'validate', basis.uncertain_items, 'extraction_basis.uncertain_items'),
    },
    needs_human_confirmation: mustStrArr(parserName, 'validate', obj.needs_human_confirmation, 'needs_human_confirmation'),
  }
}

