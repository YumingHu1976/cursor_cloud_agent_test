import { slugifyResearchSaveDirFromName } from './researchSaveDir.mjs'

const MAX_LEN = 180

/**
 * 远端原矿 .md 文件名：时间戳 + slug + run 短缀 + 随机后缀，避免中文与非法路径字符。
 * @param {{ title?: string; presetKey?: string; runId?: string }} p
 */
export function buildRawMineRemoteMarkdownFilename(p) {
  const title = String(p?.title || '').trim()
  const presetKey = String(p?.presetKey || '').trim()
  const runId = String(p?.runId || '').trim()
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
  const slug = slugifyResearchSaveDirFromName(title) || slugifyResearchSaveDirFromName(presetKey) || 'raw_mine'
  const base = slug.slice(0, 48)
  const runShort =
    runId
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '')
      .slice(0, 14) || 'run'
  const rand = Math.random().toString(36).slice(2, 6)
  let name = `raw-mine-${stamp}-${base}-${runShort}-${rand}.md`
  if (name.length > MAX_LEN) name = name.slice(0, MAX_LEN)
  return name
}
