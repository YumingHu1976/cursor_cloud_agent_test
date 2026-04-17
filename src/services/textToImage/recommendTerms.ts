import { promptDimensionRelationRepo, promptDimensionTermRepo } from '../../storage/repos'
import type { PromptDimensionRelation, PromptDimensionTerm } from '../../domain/models'
import type { StylePreset } from './styleLock'

export type RecommendedTerm = { termId: string; score: number }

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

function flattenIncludeTerms(preset: StylePreset | null | undefined) {
  const out: string[] = []
  const include = preset?.include_terms
  if (!include) return out
  for (const v of Object.values(include)) {
    if (!Array.isArray(v)) continue
    for (const s of v) {
      const t = norm(s)
      if (t) out.push(t)
    }
  }
  return out
}

/**
 * 基于共现关系的推荐：
 * - 遍历所有 relation
 * - 若任一端在 selectedIds 中，则累计另一端 score（这里用 co_occurrence）
 * - 排序取 topN
 *
 * 约束：
 * - 不调用 LLM
 * - 结果去重（termId 唯一）
 */
export function recommendTerms(
  selectedIds: string[],
  stylePreset?: StylePreset | null,
  topN = 5,
): RecommendedTerm[] {
  const picked = new Set((Array.isArray(selectedIds) ? selectedIds : []).map((x) => String(x || '').trim()).filter(Boolean))
  if (!picked.size) return []

  // terms（用于按 name 做 exclude/include 匹配）
  let termRaw: unknown = []
  try {
    termRaw = JSON.parse(localStorage.getItem(promptDimensionTermRepo.storageKey) || '[]')
  } catch {
    termRaw = []
  }
  const terms: PromptDimensionTerm[] = promptDimensionTermRepo.normalizeList(termRaw)
  const termById = new Map(terms.map((t) => [t.id, t] as const))

  let raw: unknown = []
  try {
    raw = JSON.parse(localStorage.getItem(promptDimensionRelationRepo.storageKey) || '[]')
  } catch {
    raw = []
  }

  const rels: PromptDimensionRelation[] = promptDimensionRelationRepo.normalizeList(raw)
  if (!rels.length) return []

  const excluded = stylePreset?.exclude_terms || []
  const included = flattenIncludeTerms(stylePreset)

  const scoreById = new Map<string, number>()
  for (const r of rels) {
    const aIn = picked.has(r.term_a_id)
    const bIn = picked.has(r.term_b_id)
    if (!aIn && !bIn) continue
    const other = aIn ? r.term_b_id : r.term_a_id
    if (picked.has(other)) continue
    scoreById.set(other, (scoreById.get(other) || 0) + Number(r.co_occurrence || 0))
  }

  const out: RecommendedTerm[] = Array.from(scoreById.entries())
    .map(([termId, score]): RecommendedTerm | null => {
      const t = termById.get(termId)
      const name = t?.name ? String(t.name) : ''
      // exclude 过滤
      if (excluded.length && matchesAny(name, excluded)) return null
      // include 加权（命中任何 include term）
      let boosted = included.length && matchesAny(name, included) ? score * 1.5 : score

      // subject 推荐净化：短词优先，长描述降权，且 usage_count 越高越优先
      if (t?.dimension === 'subject') {
        const len = String(name || '').trim().length
        boosted *= len > 4 ? 0.4 : 1.2
        const usage = Number(t.usage_count || 0)
        boosted *= 1 + Math.log(usage + 1) / 4
      }

      // details 推荐增强：更鼓励共现组合
      if (t?.dimension === 'details') boosted *= 1.15

      return { termId, score: boosted }
    })
    .filter((x): x is RecommendedTerm => Boolean(x))

  return out
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, Math.floor(Number(topN) || 0)))
}

