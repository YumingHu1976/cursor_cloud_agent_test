/** 与 Vite/Express SPA 一致的浏览器路径（无 hash）。 */

export const RAW_MINE_ARCHIVES_LIST_PATH = '/raw-mine-archives'

export function rawMineArchiveDetailPath(id: string) {
  return `${RAW_MINE_ARCHIVES_LIST_PATH}/${encodeURIComponent(String(id || '').trim())}`
}

/** 从 pathname 解析详情 id；不匹配时返回 null。 */
export function parseRawMineArchiveIdFromPathname(pathname: string): string | null {
  const p = String(pathname || '').replace(/\/+$/, '') || '/'
  if (p === RAW_MINE_ARCHIVES_LIST_PATH) return null
  const prefix = `${RAW_MINE_ARCHIVES_LIST_PATH}/`
  if (!p.startsWith(prefix)) return null
  const rest = p.slice(prefix.length)
  if (!rest || rest.includes('/')) return null
  try {
    return decodeURIComponent(rest).trim() || null
  } catch {
    return null
  }
}

export function isRawMineArchivesPath(pathname: string) {
  const p = String(pathname || '').replace(/\/+$/, '') || '/'
  return p === RAW_MINE_ARCHIVES_LIST_PATH || p.startsWith(`${RAW_MINE_ARCHIVES_LIST_PATH}/`)
}
