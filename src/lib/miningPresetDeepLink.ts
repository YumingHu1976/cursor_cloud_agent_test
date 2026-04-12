/**
 * 新标签打开「挖矿模板库」并尽量选中指定 presetKey。
 * 通过 sessionStorage 传递意图，由 MiningPresetsPage 在列表加载完成后消费并清除。
 */
export const MINING_PRESET_OPEN_KEY = 'storyforge.miningPresets.openPresetKey.v1'

export function openMiningPresetLibraryInNewTab(presetKey: string): void {
  const k = String(presetKey || '').trim()
  if (!k || typeof window === 'undefined') return
  try {
    sessionStorage.setItem(MINING_PRESET_OPEN_KEY, k)
  } catch {
    /* ignore quota / private mode */
  }
  const base = `${window.location.origin}${window.location.pathname || '/'}`
  window.open(base, '_blank', 'noopener,noreferrer')
}
