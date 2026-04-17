import type { RenderScenario, RenderSnapshot } from '../../domain/models'

export type TemplateRecommendResult = { snapshot: RenderSnapshot; score: number; reasons: string[] }

function safeStr(v: unknown) {
  return String(v ?? '').trim()
}

function uniq(arr: string[]) {
  return Array.from(new Set((Array.isArray(arr) ? arr : []).map((x) => safeStr(x)).filter(Boolean)))
}

export function intersectCount(a: string[], b: string[]) {
  const aa = uniq(a)
  const bb = new Set(uniq(b))
  let n = 0
  for (const x of aa) if (bb.has(x)) n++
  return n
}

function sortTemplatesFallback(list: RenderSnapshot[]) {
  const safeT = (v: unknown) => (typeof v === 'string' && v.trim() ? v : '')
  return [...list].sort((a, b) => {
    const fa = Boolean(a.is_favorite)
    const fb = Boolean(b.is_favorite)
    if (fa !== fb) return fb ? 1 : -1
    const ea = safeT(a.last_edited_at)
    const eb = safeT(b.last_edited_at)
    if (ea && !eb) return -1
    if (!ea && eb) return 1
    if (ea && eb && ea !== eb) return eb.localeCompare(ea)
    return safeT(b.created_at).localeCompare(safeT(a.created_at))
  })
}

export function recommendTemplates(args: {
  templates: RenderSnapshot[]
  selectedTermIds: string[]
  stylePresetId: string
  currentPrompt?: string
  scenario?: RenderScenario
  currentTags?: string[]
  limit?: number
}): TemplateRecommendResult[] {
  const templates = (Array.isArray(args.templates) ? args.templates : []).filter((s) => Boolean(s.is_template))
  const selectedTermIds = uniq(args.selectedTermIds)
  const stylePresetId = safeStr(args.stylePresetId)
  const scenario = args.scenario
  const currentTags = uniq(args.currentTags || [])
  const limit = Number.isFinite(Number(args.limit)) ? Math.max(1, Number(args.limit)) : 5

  const scored: TemplateRecommendResult[] = []
  for (const t of templates) {
    let score = 0
    const reasons: string[] = []

    // 1) 风格匹配（最高优先）
    const tplStyle = safeStr(t.style_preset_id ?? '')
    if (tplStyle && stylePresetId && tplStyle === stylePresetId) {
      score += 5
      reasons.push('风格匹配')
    }

    // 2) term 重合度
    const overlapTerms = intersectCount(Array.isArray(t.selected_term_ids) ? t.selected_term_ids : [], selectedTermIds)
    if (overlapTerms > 0) {
      score += overlapTerms * 2
      reasons.push(`结构匹配：命中 ${overlapTerms} 个提示词`)
    }

    // 3) 标签匹配（可选）
    if (currentTags.length) {
      const overlapTags = intersectCount(Array.isArray(t.tags) ? t.tags : [], currentTags)
      if (overlapTags > 0) {
        score += overlapTags * 1.5
        const hit = uniq(t.tags || []).filter((x) => currentTags.includes(x)).slice(0, 3)
        reasons.push(`标签匹配：${hit.join('、')}`)
      }
    }

    // 4) 场景匹配
    const tplScene = t.scene_type
    if (scenario && tplScene && scenario === tplScene) {
      score += 2
      reasons.push('场景匹配')
    }

    // 5) 收藏模板轻微加权
    if (t.is_favorite) score += 0.5

    if (score > 0) scored.push({ snapshot: t, score, reasons })
  }

  scored.sort((a, b) => b.score - a.score || (b.snapshot.created_at || '').localeCompare(a.snapshot.created_at || ''))
  const top = scored.slice(0, limit)
  if (top.length) return top

  // 无匹配：降级为最近编辑/创建的模板（取前 3）
  return sortTemplatesFallback(templates)
    .slice(0, Math.min(3, limit))
    .map((s) => ({ snapshot: s, score: 0, reasons: ['无匹配：推荐最近模板'] }))
}

