import type { LlmMessage } from '../llm/types'

const SCHEMA = `只输出一个 JSON 对象，键名固定为：
{
  "role_part": "string",
  "skill_part": "string",
  "style_part": "string",
  "constraints_part": "string",
  "output_part": "string",
  "retrieval_part": "string",
  "example_part": "string",
  "decomposition_notes": "string"
}
不要 Markdown 围栏，不要其它文字。无法判断的字段可填空字符串并在 decomposition_notes 说明。`

export function buildDecompositionMessages(raw_text: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `你是 Prompt 结构分析助手。将用户给出的整段 Prompt 拆解到上述语义槽位。\n${SCHEMA}`,
    },
    {
      role: 'user',
      content: `以下是一段完整 Prompt，请拆解：\n\n${raw_text}`,
    },
  ]
}

export type DecompositionLlmFields = {
  role_part: string
  skill_part: string
  style_part: string
  constraints_part: string
  output_part: string
  retrieval_part: string
  example_part: string
  decomposition_notes: string
}

export function parseDecompositionPayload(text: string):
  | { ok: true; data: DecompositionLlmFields }
  | { ok: false; raw: string; message: string } {
  const trimmed = text.trim()
  let body = trimmed
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) body = fence[1].trim()
  try {
    const obj = JSON.parse(body) as Record<string, unknown>
    const str = (k: string) => (typeof obj[k] === 'string' ? obj[k] : String(obj[k] ?? ''))
    return {
      ok: true,
      data: {
        role_part: str('role_part'),
        skill_part: str('skill_part'),
        style_part: str('style_part'),
        constraints_part: str('constraints_part'),
        output_part: str('output_part'),
        retrieval_part: str('retrieval_part'),
        example_part: str('example_part'),
        decomposition_notes: str('decomposition_notes'),
      },
    }
  } catch (e) {
    return {
      ok: false,
      raw: text,
      message: e instanceof Error ? e.message : 'JSON 解析失败',
    }
  }
}
