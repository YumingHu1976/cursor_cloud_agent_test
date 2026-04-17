import type { LlmMessage } from '../llm/types'

const SCHEMA = `只输出一个 JSON 对象，键名固定为：
{
  "style": "string",
  "perspective": "string",
  "subject": "string",
  "background": "string",
  "details": "string",
  "lighting": "string",
  "quality": "string"
}
约束：
- 不要 Markdown 围栏，不要任何解释文字
- 字段值用自然语言短语，可用英文逗号分隔多个短语
- 无法判断的字段填空字符串`

export type TextToImageSplitFields = {
  style: string
  perspective: string
  subject: string
  background: string
  details: string
  lighting: string
  quality: string
}

export function buildTextToImageSplitMessages(originalPrompt: string): LlmMessage[] {
  const raw = String(originalPrompt || '').trim()
  return [
    {
      role: 'system',
      content: `你是文生图 Prompt 拆解助手。把用户给出的整段 prompt 拆成 7 个维度。\n${SCHEMA}`,
    },
    {
      role: 'user',
      content: `请拆解以下 prompt：\n\n${raw}`,
    },
  ]
}

export function parseTextToImageSplitPayload(text: string):
  | { ok: true; data: TextToImageSplitFields }
  | { ok: false; raw: string; message: string } {
  const trimmed = String(text || '').trim()
  let body = trimmed
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) body = fence[1].trim()
  try {
    const obj = JSON.parse(body) as Record<string, unknown>
    const str = (k: keyof TextToImageSplitFields) =>
      typeof obj[k] === 'string' ? (obj[k] as string) : String(obj[k] ?? '')
    return {
      ok: true,
      data: {
        style: str('style'),
        perspective: str('perspective'),
        subject: str('subject'),
        background: str('background'),
        details: str('details'),
        lighting: str('lighting'),
        quality: str('quality'),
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

