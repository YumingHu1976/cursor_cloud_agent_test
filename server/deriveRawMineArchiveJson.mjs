/**
 * RawMineArchive 派生 JSON：保守规则提取，可后续重算；提取失败不抛错。
 */

const HEAT_REASON_CATEGORY_LABELS = [
  '剧情钩子型',
  '人设关系型',
  '爽点兑现型',
  '情绪代偿型',
  '题材设定型',
  '漫感视觉型',
  '平台传播型',
  '争议话题型',
]

const TIME_RANGE_LABEL_RE =
  /(?:监测周期|时间范围|时间定位|观察时间范围|监测窗口|统计周期)[：:\s]*([^\n\r]+)/i

function firstH1Title(md) {
  const m = md.match(/^#\s+(.+)$/m)
  return m ? String(m[1]).trim() : ''
}

function titleFromFirstLines(md) {
  const lines = md
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return ''
  const a = lines[0]
  if (lines.length >= 2) {
    const joined = `${a} ${lines[1]}`.trim()
    return joined.length <= 160 ? joined : joined.slice(0, 157) + '…'
  }
  return a.length <= 160 ? a : a.slice(0, 157) + '…'
}

function extractTimeRange(md) {
  const m = md.match(TIME_RANGE_LABEL_RE)
  return m ? String(m[1]).trim().slice(0, 500) : ''
}

/** 按二级标题切分；每段作为一个 work 条目（宁多勿漏可空字段） */
function extractWorks(md) {
  const parts = md.split(/^##\s+/gm)
  if (parts.length <= 1) return []

  const out = []
  for (let i = 1; i < parts.length; i++) {
    const chunk = parts[i].trim()
    if (!chunk) continue
    const nl = chunk.indexOf('\n')
    const head = nl === -1 ? chunk : chunk.slice(0, nl).trim()
    const body = nl === -1 ? '' : chunk.slice(nl + 1).trim()
    const name = head.replace(/^作品(?:卡片)?[：:]\s*/i, '').trim() || head || `段落${i}`
    const firstPara = body.split(/\n\s*\n/)[0] || body.split('\n')[0] || ''
    const heatReasonSummary = firstPara.trim().slice(0, 800) || undefined
    const bulletCats = []
    for (const line of body.split('\n')) {
      const t = line.replace(/^[-*•]\s*/, '').trim()
      if (t.length >= 2 && t.length < 80) bulletCats.push(t)
    }
    out.push({
      name: name.slice(0, 200),
      heatReasonSummary,
      categories: bulletCats.length ? bulletCats.slice(0, 12) : undefined,
      rawSignals: undefined,
      mineValues: undefined,
    })
  }
  return out.slice(0, 80)
}

function collectHeatCategories(md) {
  const found = []
  for (const lab of HEAT_REASON_CATEGORY_LABELS) {
    if (md.includes(lab)) found.push(lab)
  }
  return [...new Set(found)]
}

function extractMineValueLines(md) {
  const lines = md.split(/\r?\n/)
  const values = []
  let inSection = false
  for (const raw of lines) {
    const line = raw.trim()
    if (/可沉淀|原矿价值|沉淀价值|mine\s*value/i.test(line) && line.length < 80) {
      inSection = true
      continue
    }
    if (inSection && /^##\s+/.test(raw)) {
      inSection = false
    }
    if (inSection && /^[-*•]\s+/.test(line)) {
      const t = line.replace(/^[-*•]\s+/, '').trim()
      if (t.length > 1 && t.length < 400) values.push(t)
    }
  }
  if (!values.length) {
    for (const raw of lines) {
      const line = raw.trim()
      if (/^[-*•]\s+.+价值/.test(line)) {
        const t = line.replace(/^[-*•]\s+/, '').trim()
        if (t.length > 2) values.push(t.slice(0, 400))
      }
    }
  }
  return [...new Set(values)].slice(0, 40)
}

/**
 * @param {string} markdown
 * @param {{
 *   presetKey?: string
 *   jobId?: string
 *   runId?: string
 *   sessionKey?: string
 *   sourceSummary?: string
 *   contentSource?: string
 *   contentLength?: number
 * }} meta
 */
export function deriveRawMineArchiveJsonFromMarkdown(markdown, meta) {
  const md = String(markdown || '')
  const m = meta && typeof meta === 'object' ? meta : {}

  const h1 = firstH1Title(md)
  const derivedTitle = h1 || titleFromFirstLines(md) || ''
  const works = extractWorks(md)

  return {
    title: derivedTitle || undefined,
    timeRange: extractTimeRange(md) || undefined,
    works: works.length ? works : undefined,
    heatReasonCategories: collectHeatCategories(md).length ? collectHeatCategories(md) : undefined,
    mineValues: extractMineValueLines(md).length ? extractMineValueLines(md) : undefined,
    sourceMeta: {
      presetKey: m.presetKey ? String(m.presetKey) : undefined,
      jobId: m.jobId ? String(m.jobId) : undefined,
      runId: m.runId ? String(m.runId) : undefined,
      sessionKey: m.sessionKey ? String(m.sessionKey) : undefined,
      sourceSummary: m.sourceSummary ? String(m.sourceSummary) : undefined,
      contentSource: m.contentSource ? String(m.contentSource) : undefined,
      contentLength: typeof m.contentLength === 'number' ? m.contentLength : undefined,
    },
  }
}
