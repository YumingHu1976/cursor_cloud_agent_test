import type { StoryforgeExtractionOutput } from './types'

function stripFence(raw: string): string {
  const t = raw.trim()
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  return (m ? m[1] : t).trim()
}

function mustObj(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error(`协议解析失败：${path} 必须是 object`)
  }
  return v as Record<string, unknown>
}

function mustArr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new Error(`协议解析失败：${path} 必须是 array`)
  return v
}

function mustStr(v: unknown, path: string): string {
  if (typeof v !== 'string') throw new Error(`协议解析失败：${path} 必须是 string`)
  return v
}

function optStr(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

export type ProtocolParseSuccess = { ok: true; data: StoryforgeExtractionOutput }
export type ProtocolParseFailure = { ok: false; error: { message: string; raw: string } }

export function parseStoryforgeExtractionOutput(raw: string): ProtocolParseSuccess | ProtocolParseFailure {
  const body = stripFence(raw)
  try {
    const obj = JSON.parse(body) as Record<string, unknown>

    const rs = mustObj(obj.refinement_summary, 'refinement_summary')
    const ruleArr = mustArr(obj.rule_candidate_drafts, 'rule_candidate_drafts')
    const tplArr = mustArr(obj.template_candidate_drafts, 'template_candidate_drafts')
    const warningsArr = mustArr(obj.warnings, 'warnings')

    const out: StoryforgeExtractionOutput = {
      refinement_summary: {
        refinement_summary: mustStr(rs.refinement_summary, 'refinement_summary.refinement_summary'),
        common_patterns_text: mustStr(rs.common_patterns_text, 'refinement_summary.common_patterns_text'),
        differences_text: mustStr(rs.differences_text, 'refinement_summary.differences_text'),
        candidate_rules_text: mustStr(rs.candidate_rules_text, 'refinement_summary.candidate_rules_text'),
        candidate_templates_text: mustStr(rs.candidate_templates_text, 'refinement_summary.candidate_templates_text'),
        risks_text: mustStr(rs.risks_text, 'refinement_summary.risks_text'),
        model_notes_text: mustStr(rs.model_notes_text, 'refinement_summary.model_notes_text'),
      },
      rule_candidate_drafts: ruleArr.map((x, i) => {
        const o = mustObj(x, `rule_candidate_drafts[${i}]`)
        return {
          title: mustStr(o.title, `rule_candidate_drafts[${i}].title`),
          rule_text: mustStr(o.rule_text, `rule_candidate_drafts[${i}].rule_text`),
          rationale_text: optStr(o.rationale_text),
          applicability_text: optStr(o.applicability_text),
          risks_text: optStr(o.risks_text),
        }
      }),
      template_candidate_drafts: tplArr.map((x, i) => {
        const o = mustObj(x, `template_candidate_drafts[${i}]`)
        return {
          title: mustStr(o.title, `template_candidate_drafts[${i}].title`),
          template_text: mustStr(o.template_text, `template_candidate_drafts[${i}].template_text`),
          suggested_blocks_text: optStr(o.suggested_blocks_text),
          output_format_text: optStr(o.output_format_text),
          risks_text: optStr(o.risks_text),
        }
      }),
      warnings: warningsArr.map((x, i) => mustStr(x, `warnings[${i}]`)),
    }

    return { ok: true, data: out }
  } catch (e) {
    return {
      ok: false,
      error: {
        message: e instanceof Error ? e.message : String(e),
        raw,
      },
    }
  }
}

