import type { TextToImagePromptDimension } from '../../domain/models'
import { TEXT_TO_IMAGE_DIMENSIONS } from './dimensions'

export type StylePreset = {
  id: string
  name: string
  include_terms?: Partial<Record<TextToImagePromptDimension, string[]>>
  exclude_terms?: string[]
  preferred_terms?: Partial<
    Record<
      TextToImagePromptDimension,
      {
        pool: string[]
        pick?: number
      }
    >
  >
}

function norm(s: unknown) {
  return String(s ?? '').trim()
}

function normLower(s: unknown) {
  return norm(s).toLowerCase()
}

function matchesAny(haystack: string, needles: string[]) {
  const h = normLower(haystack)
  if (!h) return false
  for (const n of needles) {
    const nn = normLower(n)
    if (!nn) continue
    if (h.includes(nn)) return true
  }
  return false
}

function ensureUnique(list: string[]) {
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of list) {
    const s = norm(x)
    if (!s) continue
    const k = s.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(s)
  }
  return out
}

export function pickFromPool(pool: string[], n: number) {
  const nn = Math.max(0, Math.floor(Number(n) || 0))
  const shuffled = [...pool].sort(() => Math.random() - 0.5)
  return shuffled.slice(0, nn)
}

export type StyleLockChange = { dimension: TextToImagePromptDimension; term: string }
export type StyleLockChanges = { added: StyleLockChange[]; removed: StyleLockChange[] }

/**
 * 拼接前处理：过滤风格冲突项（exclude），确保 include_terms 存在，
 * 且当某维为空时优先填 preferred_terms。
 *
 * 注意：不修改 composeTextToImagePrompt 的实现；这里只处理 parts 结构。
 */
export function applyStyleLock(
  parts: Partial<Record<TextToImagePromptDimension, string[]>>,
  preset: StylePreset | null,
) {
  const changes: StyleLockChanges = { added: [], removed: [] }
  if (!preset) return { parts, changes }

  const out: Partial<Record<TextToImagePromptDimension, string[]>> = {}

  // 1) 过滤 exclude
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const cur = Array.isArray(parts[d]) ? parts[d]! : []
    const excluded = (preset.exclude_terms || []).length ? preset.exclude_terms || [] : []
    const kept: string[] = []
    for (const t of cur) {
      const s = norm(t)
      if (!s) continue
      if (excluded.length && matchesAny(s, excluded)) {
        changes.removed.push({ dimension: d, term: s })
        continue
      }
      kept.push(s)
    }
    if (kept.length) out[d] = ensureUnique(kept)
  }

  // 2) 注入 include_terms（按维度）
  const include = preset.include_terms || {}
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const add = include[d]
    if (!Array.isArray(add) || !add.length) continue
    const cur = Array.isArray(out[d]) ? out[d]! : []
    const before = ensureUnique(cur)
    const merged = ensureUnique([...before, ...add])
    out[d] = merged
    for (const t of merged) {
      if (!before.some((x) => x.toLowerCase() === t.toLowerCase())) {
        changes.added.push({ dimension: d, term: t })
      }
    }
  }

  // 3) preferred fill（仅当该维为空 → pool 随机 pick）
  const pref = preset.preferred_terms || {}
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const cur = Array.isArray(out[d]) ? out[d]! : []
    if (cur.length) continue
    const cfg = pref[d]
    if (!cfg) continue
    const pool = Array.isArray(cfg.pool) ? cfg.pool : []
    const pickN = typeof cfg.pick === 'number' ? cfg.pick : 1
    const picked = ensureUnique(pickFromPool(pool, pickN))
    if (!picked.length) continue
    out[d] = picked
    for (const t of picked) changes.added.push({ dimension: d, term: t })
  }

  return { parts: out, changes }
}

/**
 * Enhance 返回后二次处理：对 LLM 返回的 partial map 做 exclude/include/preferred 约束。
 * - 不会覆盖 existingMap 中非空维（调用方需先 filterEnhanceByEmptyInput）
 */
export function applyStyleLockToEnhancePartial(args: {
  existingMap: Partial<Record<TextToImagePromptDimension, string>>
  partial: Partial<Record<TextToImagePromptDimension, string>>
  preset: StylePreset | null
}) {
  const { existingMap, partial, preset } = args
  const changes: StyleLockChanges = { added: [], removed: [] }
  if (!preset) return { partial, changes }

  const out: Partial<Record<TextToImagePromptDimension, string>> = { ...partial }

  // 1) 过滤 exclude：对每个返回字段做「短语级」剔除（按逗号/换行/中文逗号等切分）
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const raw = norm(out[d])
    if (!raw) continue
    const pieces = raw.split(/[,\n;，；]+/g).map((x) => norm(x)).filter(Boolean)
    const excluded = (preset.exclude_terms || []).length ? preset.exclude_terms || [] : []
    const kept: string[] = []
    for (const x of pieces) {
      if (excluded.length && matchesAny(x, excluded)) {
        changes.removed.push({ dimension: d, term: x })
        continue
      }
      kept.push(x)
    }
    const merged = ensureUnique(kept).join('，')
    if (merged) out[d] = merged
    else delete out[d]
  }

  // 2) 注入 include_terms（按维度，仅对 existingMap 为空的维做补全注入）
  const include = preset.include_terms || {}
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const already = norm(existingMap[d])
    if (already) continue
    const add = include[d]
    if (!Array.isArray(add) || !add.length) continue
    const cur = norm(out[d])
    const curPieces = cur ? cur.split(/[,\n;，；]+/g).map((x) => norm(x)).filter(Boolean) : []
    const before = ensureUnique(curPieces)
    const merged = ensureUnique([...before, ...add])
    if (merged.length) out[d] = merged.join('，')
    for (const t of merged) {
      if (!before.some((x) => x.toLowerCase() === t.toLowerCase())) {
        changes.added.push({ dimension: d, term: t })
      }
    }
  }

  // 3) preferred fill（只对仍为空的维；且 existingMap 也为空；pool 随机 pick）
  const pref = preset.preferred_terms || {}
  for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
    const already = norm(existingMap[d])
    if (already) continue
    const has = norm(out[d])
    if (has) continue
    const cfg = pref[d]
    if (!cfg) continue
    const pool = Array.isArray(cfg.pool) ? cfg.pool : []
    const pickN = typeof cfg.pick === 'number' ? cfg.pick : 1
    const picked = ensureUnique(pickFromPool(pool, pickN))
    if (!picked.length) continue
    out[d] = picked.join('，')
    for (const t of picked) changes.added.push({ dimension: d, term: t })
  }

  return { partial: out, changes }
}

