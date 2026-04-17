import type { PromptDimensionTerm, TextToImagePromptDimension } from '../../domain/models'
import type { LlmMessage } from '../llm/types'
import { TEXT_TO_IMAGE_DIMENSIONS, textToImageDimensionLabel } from './dimensions'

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
- 【语义规范（必须遵守）】
  - subject：只填写核心对象类别（人物/动物/物体），不要包含外观描述，不要包含服装/表情/身材
  - details：放所有外观/细节描述，可以包含发型/表情/服装/身材/气质等
  - 示例：正确 subject=美女；details=黑色长发，白色短裙，冷傲表情。错误：subject=黑长发美女
- 请尽量复用「候选词」中已提供的短语（能直接命中就直接使用原短语）
- 若词库缺失必要短语，可生成新短语（简短、可复用）`

export type TextToImageAutoGenerateFields = {
  style: string
  perspective: string
  subject: string
  background: string
  details: string
  lighting: string
  quality: string
}

function topTermsByDimension(terms: PromptDimensionTerm[], d: TextToImagePromptDimension) {
  const list = terms.filter((t) => t.active && t.dimension === d && t.name.trim())
  list.sort((a, b) => (b.weight - a.weight) || (b.usage_count - a.usage_count) || a.name.localeCompare(b.name))
  return list.slice(0, 40)
}

function renderCandidatesHint(terms: PromptDimensionTerm[]) {
  const blocks: string[] = []
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const top = topTermsByDimension(terms, d)
    blocks.push(`- ${textToImageDimensionLabel(d)}：${top.length ? top.map((x) => x.name).join(' | ') : '（空）'}`)
  }
  return blocks.join('\n')
}

export function buildTextToImageAutoGenerateMessages(args: {
  subject: string
  candidateTerms: PromptDimensionTerm[]
}): LlmMessage[] {
  const subject = String(args.subject || '').trim()
  return [
    {
      role: 'system',
      content: `你是文生图 Prompt 生成助手。用户只给主体，请你补齐 7 维。\n${SCHEMA}`,
    },
    {
      role: 'user',
      content: [
        `主体（subject）: ${subject}`,
        '',
        '候选词（按维度聚合，要求优先选择命中项；若确实不合适再生成新短语）：',
        renderCandidatesHint(Array.isArray(args.candidateTerms) ? args.candidateTerms : []),
      ].join('\n'),
    },
  ]
}

export function parseTextToImageAutoGeneratePayload(text: string):
  | { ok: true; data: TextToImageAutoGenerateFields }
  | { ok: false; raw: string; message: string } {
  const trimmed = String(text || '').trim()
  let body = trimmed
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) body = fence[1].trim()
  try {
    const obj = JSON.parse(body) as Record<string, unknown>
    const str = (k: keyof TextToImageAutoGenerateFields) =>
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

