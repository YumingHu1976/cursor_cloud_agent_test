import type { ResearchRunContentPayload } from '../services/research/client'

/**
 * 从 Admin 经代理透传的 run content 载荷中取出「主正文」Markdown。
 *
 * 上游字段名不完全统一：常见有 `content`、`markdown`、`body` 等；有时短摘要落在
 * `summary` / `previewContent`，而完整正文在 `markdown`。此处优先在多个全文候选里
 * 选最长（避免误用明显更短的 `content` 摘录），再回退 preview / summary。
 */
export function pickResearchRunBodyMarkdown(
  payload: ResearchRunContentPayload | null | undefined,
): string {
  if (!payload || typeof payload !== 'object') return ''
  const o = payload as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : '')

  const candidates: { k: string; v: string }[] = [
    ['content', str(o.content)],
    ['markdown', str(o.markdown)],
    ['body', str(o.body)],
    ['rawMarkdown', str(o.rawMarkdown)],
    ['text', str(o.text)],
  ]
    .map(([k, v]) => ({ k, v: v.trim() }))
    .filter((x) => x.v.length > 0)

  if (candidates.length === 0) {
    const pc = str(o.previewContent).trim()
    if (pc) return str(o.previewContent).trim()
    return str(o.summary).trim()
  }

  candidates.sort((a, b) => b.v.length - a.v.length)
  const maxLen = candidates[0].v.length
  const top = candidates.filter((c) => c.v.length === maxLen)
  if (top.length === 1) return top[0].v

  const prio = ['content', 'markdown', 'body', 'rawMarkdown', 'text']
  for (const k of prio) {
    const hit = top.find((c) => c.k === k)
    if (hit) return hit.v
  }
  return top[0].v
}
