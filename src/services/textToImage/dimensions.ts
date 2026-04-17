import type { TextToImagePromptDimension } from '../../domain/models'

export const TEXT_TO_IMAGE_DIMENSIONS: TextToImagePromptDimension[] = [
  'style',
  'perspective',
  'subject',
  'background',
  'details',
  'lighting',
  'quality',
]

/** 七维中文短标签（UI / 导出用） */
export const DIMENSION_LABEL_MAP: Record<TextToImagePromptDimension, string> = {
  style: '风格',
  perspective: '视角',
  subject: '主体',
  background: '背景',
  details: '细节',
  lighting: '光影',
  quality: '质量',
}

export function textToImageDimensionLabel(d: TextToImagePromptDimension) {
  return `${DIMENSION_LABEL_MAP[d]}（${d}）`
}

export function recordFieldKeyForDimension(d: TextToImagePromptDimension) {
  return `${d}_text` as const
}

