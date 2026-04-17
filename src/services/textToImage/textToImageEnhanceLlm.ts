import type { TextToImagePromptDimension } from '../../domain/models'
import type { LlmMessage } from '../llm/types'
import { TEXT_TO_IMAGE_DIMENSIONS } from './dimensions'
import type { StylePreset } from './styleLock'

/** 用户已选/已填的 7 维片段（空串表示该维待补全） */
export type TextToImageEnhanceMap = Partial<Record<TextToImagePromptDimension, string>>

function isDimEmpty(map: TextToImageEnhanceMap, d: TextToImagePromptDimension) {
  return !String(map[d] ?? '').trim()
}

/**
 * 构建「即梦」文生图补全对话：仅补全空维，禁止覆盖已有非空内容。
 */
export function buildEnhanceMessages(
  existingMap: TextToImageEnhanceMap,
  preset?: StylePreset | null,
  recommendedTerms?: string[],
): LlmMessage[] {
  const lines = TEXT_TO_IMAGE_DIMENSIONS.map((d) => {
    const v = String(existingMap[d] ?? '').trim()
    return `- ${d}: ${v || '（空，需要你补全）'}`
  })

  const emptyDims = TEXT_TO_IMAGE_DIMENSIONS.filter((d) => isDimEmpty(existingMap, d))
  const emptyList = emptyDims.length ? emptyDims.join(', ') : '（无，全部已填）'
  const styleLockHint = preset
    ? [
        '',
        `风格锁定（Style Lock）：${preset.name}`,
        preset.include_terms
          ? `- 必须包含（include_terms）: ${Object.entries(preset.include_terms)
              .filter(([, v]) => Array.isArray(v) && v.length)
              .map(([k, v]) => `${k}=[${(v as string[]).join('，')}]`)
              .join('；')}`
          : null,
        preset.exclude_terms?.length ? `- 必须避免（exclude_terms）：${preset.exclude_terms.join('，')}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    : ''

  const rec = Array.isArray(recommendedTerms)
    ? recommendedTerms.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 40)
    : []
  const recHint = rec.length
    ? ['','推荐可选提示词：', rec.map((x) => `- ${x}`).join('\n'), '请优先从这些词中选择进行补全。'].join('\n')
    : ''

  return [
    {
      role: 'system',
      content: [
        '你是即梦（字节跳动）适用的文生图提示词「补全」助手。',
        '',
        '硬性规则：',
        '1）用户已在消息中给出的非空维度：你不得改写、不得复述、不得输出到 JSON 中。',
        '2）仅对「空维度」输出键值；输出必须是纯 JSON 对象，不要 Markdown 围栏，不要解释文字。',
        '3）键名只能是：style, perspective, subject, background, details, lighting, quality 的子集，且必须是当前为空的维度。',
        '4）每个值为中文短语为主，可自然夹杂少量英文专业词；同一维内可用英文逗号串联多个短片段。',
        '【语义规范（必须遵守）】',
        '- subject：只填写核心对象类别（人物/动物/物体），不要包含外观描述，不要包含服装/表情/身材。',
        '- details：放所有外观/细节描述，可以包含发型/表情/服装/身材/气质等。',
        '示例：正确 subject=美女；details=黑色长发，白色短裙，冷傲表情。错误：subject=黑长发美女。',
        '5）若补 lighting：必须写清光影（如：黄昏侧光、柔和补光、电影感体积光等）。',
        '6）若补 details：必须包含细节强化语义（如：细节丰富、纹理清晰、焦点锐利等）。',
        '7）整体风格必须与已有非空维度一致，禁止冲突（例如不要同时写实与二次元）。',
        '8）若补 quality，固定写：超清，最佳质量',
        '9）不要输出空字符串字段；没有需要补全的维度则输出 {}。',
        styleLockHint,
        recHint,
        `当前需要补全的维度（仅这些可出现于 JSON）：${emptyList}`,
      ].join('\n'),
    },
    {
      role: 'user',
      content: ['【用户已提供的维度（空=待补全）】', ...lines, '', '请输出 partial JSON（仅含需补全的键）。'].join('\n'),
    },
  ]
}

/**
 * 解析 LLM 返回的 partial JSON；调用方应再按「仅合并空维」过滤。
 */
export function parseEnhancePayload(text: string):
  | { ok: true; data: TextToImageEnhanceMap }
  | { ok: false; raw: string; message: string } {
  const trimmed = String(text || '').trim()
  let body = trimmed
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) body = fence[1].trim()
  try {
    const obj = JSON.parse(body) as Record<string, unknown>
    const out: TextToImageEnhanceMap = {}
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      if (!(d in obj)) continue
      const v = obj[d]
      const s = typeof v === 'string' ? v.trim() : String(v ?? '').trim()
      if (s) out[d] = s
    }
    return { ok: true, data: out }
  } catch (e) {
    return {
      ok: false,
      raw: text,
      message: e instanceof Error ? e.message : 'JSON 解析失败',
    }
  }
}

/** 仅保留「输入时为空」的维度的补全结果，防止模型误覆盖。 */
export function filterEnhanceByEmptyInput(
  existingMap: TextToImageEnhanceMap,
  parsed: TextToImageEnhanceMap,
): TextToImageEnhanceMap {
  const out: TextToImageEnhanceMap = {}
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    if (!isDimEmpty(existingMap, d)) continue
    const v = String(parsed[d] ?? '').trim()
    if (v) out[d] = v
  }
  return out
}
