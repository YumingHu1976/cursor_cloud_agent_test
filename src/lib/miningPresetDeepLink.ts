/**
 * 挖矿模板（MiningPreset）详情深链：通过 URL ?miningPreset=<key> 打开并进入编辑区。
 * 仍保留 sessionStorage 键作为旧版打开方式的兼容（MiningPresetsPage 消费后清除）。
 */
export const MINING_PRESET_QUERY_PARAM = 'miningPreset'
export const MINING_PRESET_OPEN_KEY = 'storyforge.miningPresets.openPresetKey.v1'

export function readMiningPresetKeyFromUrlSearch(): string {
  if (typeof window === 'undefined') return ''
  try {
    return new URLSearchParams(window.location.search).get(MINING_PRESET_QUERY_PARAM)?.trim() || ''
  } catch {
    return ''
  }
}

/** 从地址栏去掉 miningPreset 参数，避免刷新时重复进入深链逻辑 */
export function stripMiningPresetQueryFromUrl(): void {
  if (typeof window === 'undefined') return
  try {
    const u = new URL(window.location.href)
    if (!u.searchParams.has(MINING_PRESET_QUERY_PARAM)) return
    u.searchParams.delete(MINING_PRESET_QUERY_PARAM)
    const qs = u.searchParams.toString()
    const next = `${u.pathname}${qs ? `?${qs}` : ''}${u.hash}`
    window.history.replaceState({}, '', next)
  } catch {
    /* ignore */
  }
}

/**
 * 新标签打开：带 ?miningPreset= 的同源页，由 App 首屏进入挖矿模板页并由 MiningPresetsPage 选中并展示编辑区。
 */
export function openMiningPresetDetailInNewTab(presetKey: string): void {
  const k = String(presetKey || '').trim()
  if (!k || typeof window === 'undefined') return
  const u = new URL(window.location.href)
  u.searchParams.set(MINING_PRESET_QUERY_PARAM, k)
  window.open(u.toString(), '_blank', 'noopener,noreferrer')
}
