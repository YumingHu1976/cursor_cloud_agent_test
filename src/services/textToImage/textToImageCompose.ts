import type { TextToImagePromptDimension } from '../../domain/models'
import { TEXT_TO_IMAGE_DIMENSIONS } from './dimensions'

function normPiece(raw: unknown) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim()
}

export function splitDimensionTextToTerms(text: string) {
  const raw = String(text ?? '').trim()
  if (!raw) return []
  return raw
    .split(/[,\n;，；]+/g)
    .map((x) => normPiece(x))
    .filter(Boolean)
}

export function composeTextToImagePrompt(parts: Partial<Record<TextToImagePromptDimension, string[]>>) {
  const seen = new Set<string>()
  const out: string[] = []

  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const list = Array.isArray(parts[d]) ? parts[d] : []
    for (const raw of list) {
      const piece = normPiece(raw)
      if (!piece) continue
      const k = piece.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      out.push(piece)
    }
  }

  return out.join(', ')
}

export function composeFromSingleValueMap(
  map: Partial<Record<TextToImagePromptDimension, string>>,
) {
  const parts: Partial<Record<TextToImagePromptDimension, string[]>> = {}
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const s = normPiece(map[d] ?? '')
    if (!s) continue
    parts[d] = splitDimensionTextToTerms(s)
  }
  return composeTextToImagePrompt(parts)
}

