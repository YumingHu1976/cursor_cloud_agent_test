/**
 * 从 OpenClaw Admin 透传的 run content 载荷中取出「主正文」Markdown。
 *
 * 与 `src/lib/researchRunContentBody.ts` 保持同一策略，避免前后端正文口径漂移。
 */
export function pickResearchRunBodyMarkdown(payload) {
  if (!payload || typeof payload !== 'object') return ''
  const o = payload
  const str = (v) => (typeof v === 'string' ? v : '')

  const candidates = [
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
