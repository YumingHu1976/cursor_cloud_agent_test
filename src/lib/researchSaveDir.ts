/** 与 `server/researchSaveDir.mjs` 保持同一规则（前端默认与校验提示）。 */

export const RESEARCH_SAVE_DIR_MAX_LEN = 80

export function slugifyResearchSaveDirFromName(name: string): string {
  const s = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  return s.slice(0, RESEARCH_SAVE_DIR_MAX_LEN)
}

export function isResearchSaveDirFormatValid(raw: string): boolean {
  const t0 = String(raw ?? '').trim()
  const t = t0.toLowerCase()
  if (!t || t.length > RESEARCH_SAVE_DIR_MAX_LEN) return false
  if (t.includes('..') || t.includes('/') || t.includes('\\')) return false
  if (/^[\\/]/.test(t0) || /^[a-zA-Z]:[\\/]/.test(t0)) return false
  if (t.startsWith('.') || t.endsWith('.')) return false
  if (/[:<>"|?*\u0000-\u001f]/.test(t)) return false
  return /^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/.test(t)
}
