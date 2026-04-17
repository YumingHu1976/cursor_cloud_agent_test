import { useEffect, useMemo, useRef, useState } from 'react'
import type { RenderConfig, RenderSnapshot } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { renderSnapshotRepo, textToImageComposeRestoreRepo, textToImageHistoryFilterRepo } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { STYLE_PRESETS, findStylePreset } from '../services/textToImage/stylePresets'
import { copyText, formatBatchAll, formatBatchPrompts, formatCopyAll } from '../services/textToImage/copyUtils'
import { normalizeRenderConfig } from '../services/textToImage/renderEngine'
import { mapToJimengParams } from '../services/textToImage/engineAdapters/jimengAdapter'
import {
  buildExportFilename,
  buildTemplateLibraryExport,
  downloadJsonFile,
  isSameTemplate,
  validateTemplateLibraryImport,
} from '../services/textToImage/templateLibraryIO'
import { textToImageSettingsRepo } from '../storage/repos'

type SnapshotFilters = {
  favoriteOnly: boolean
  templateOnly: boolean
  keyword: string
  tag: string
  stylePresetId: string | 'all'
  sceneType: 'all' | 'portrait' | 'landscape' | 'product' | 'general'
}

type SnapshotEditDraft = {
  prompt: string
  note: string
  tagsInput: string
  config: RenderConfig
}

function normalizeTagsFromInput(text: string) {
  const raw = String(text || '')
  const parts = raw
    .split(/[,\n;，；]+/g)
    .map((x) => x.trim())
    .filter(Boolean)
  return Array.from(new Set(parts))
}

function draftFromSnapshot(s: RenderSnapshot): SnapshotEditDraft {
  return {
    prompt: String(s.prompt || ''),
    note: String(s.note || ''),
    tagsInput: Array.isArray(s.tags) ? s.tags.join(', ') : '',
    config: normalizeRenderConfig(s.config),
  }
}

function parseNegativeInput(text: string) {
  const raw = String(text || '')
  const parts = raw
    .split(/[,\n;，；]+/g)
    .map((x) => x.trim())
    .filter(Boolean)
  return Array.from(new Set(parts))
}

function filterSnapshots(list: RenderSnapshot[], filters: SnapshotFilters) {
  const kw = filters.keyword.trim().toLowerCase()
  const tag = filters.tag.trim()
  return list
    .filter((s) => (filters.favoriteOnly ? Boolean(s.is_favorite) : true))
    .filter((s) => (filters.templateOnly ? Boolean(s.is_template) : true))
    .filter((s) => (filters.stylePresetId === 'all' ? true : (s.style_preset_id || null) === filters.stylePresetId))
    .filter((s) => (filters.sceneType === 'all' ? true : (s.scene_type || 'general') === filters.sceneType))
    .filter((s) => {
      if (!tag) return true
      const tags = Array.isArray(s.tags) ? s.tags : []
      return tags.includes(tag)
    })
    .filter((s) => {
      if (!kw) return true
      const tags = Array.isArray(s.tags) ? s.tags.join(' ') : ''
      return (
        (s.prompt || '').toLowerCase().includes(kw) ||
        (s.note || '').toLowerCase().includes(kw) ||
        tags.toLowerCase().includes(kw)
      )
    })
}

function sceneLabel(s: string) {
  switch (s) {
    case 'portrait':
      return '人像'
    case 'landscape':
      return '风景'
    case 'product':
      return '商品'
    default:
      return '通用'
  }
}

function safeStr(v: unknown) {
  return String(v ?? '').trim()
}

function configSummary(config: RenderConfig) {
  const ar = safeStr(config.aspectRatio || '')
  const ss = typeof config.styleStrength === 'number' ? String(config.styleStrength) : ''
  const ds = typeof config.detailStrength === 'number' ? String(config.detailStrength) : ''
  return `${ar || '—'} · 风格强度 ${ss || '—'} · 细节强度 ${ds || '—'}`
}

function tsLabel(iso: string) {
  const s = String(iso || '').trim()
  if (!s) return ''
  // 轻量显示：YYYY-MM-DD HH:mm
  return s.replace('T', ' ').slice(0, 16)
}

function sortSnapshots(list: RenderSnapshot[]) {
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

    const ca = safeT(a.created_at)
    const cb = safeT(b.created_at)
    return cb.localeCompare(ca)
  })
}

function splitPromptTokens(prompt: string): string[] {
  const raw = String(prompt || '')
  const parts = raw
    .split(/[,\n，；;]+/g)
    .map((x) => x.trim())
    .filter(Boolean)
  // 去重（不区分大小写）
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of parts) {
    const k = p.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(p)
  }
  return out
}

function diffStringArray(a: string[], b: string[]) {
  const aa = (Array.isArray(a) ? a : []).map((x) => String(x || '').trim()).filter(Boolean)
  const bb = (Array.isArray(b) ? b : []).map((x) => String(x || '').trim()).filter(Boolean)
  const aSet = new Set(aa.map((x) => x.toLowerCase()))
  const bSet = new Set(bb.map((x) => x.toLowerCase()))
  const common: string[] = []
  const onlyA: string[] = []
  const onlyB: string[] = []
  for (const x of aa) {
    const k = x.toLowerCase()
    if (bSet.has(k)) common.push(x)
    else onlyA.push(x)
  }
  for (const x of bb) {
    const k = x.toLowerCase()
    if (!aSet.has(k)) onlyB.push(x)
  }
  return { common, onlyA, onlyB }
}

function diffPromptTokens(aTokens: string[], bTokens: string[]) {
  return diffStringArray(aTokens, bTokens)
}

type DiffRow = { key: string; label: string; left: string; right: string; different: boolean }

function diffConfig(aConfig: RenderConfig, bConfig: RenderConfig): DiffRow[] {
  const a = normalizeRenderConfig(aConfig)
  const b = normalizeRenderConfig(bConfig)
  const rows: DiffRow[] = []
  const push = (key: string, label: string, left: string, right: string) => {
    rows.push({ key, label, left, right, different: left !== right })
  }
  push('scenario', '场景', safeStr(a.scenario), safeStr(b.scenario))
  push('aspectRatio', '比例', safeStr(a.aspectRatio), safeStr(b.aspectRatio))
  push('styleStrength', '风格强度', String(a.styleStrength), String(b.styleStrength))
  push('detailStrength', '细节强度', String(a.detailStrength), String(b.detailStrength))
  push('constraintStrength', '约束强度', String(a.constraintStrength), String(b.constraintStrength))
  push(
    'negative',
    '负面词',
    (Array.isArray(a.negative) ? a.negative : []).join('，'),
    (Array.isArray(b.negative) ? b.negative : []).join('，'),
  )
  return rows
}

function diffEngineParams(aParams: Record<string, unknown>, bParams: Record<string, unknown>): DiffRow[] {
  const keys = ['aspect_ratio', 'style_strength', 'detail_level', 'quality', 'negative_prompt']
  const rows: DiffRow[] = []
  for (const k of keys) {
    const left = safeStr((aParams as any)?.[k] ?? '')
    const right = safeStr((bParams as any)?.[k] ?? '')
    rows.push({
      key: k,
      label:
        k === 'aspect_ratio'
          ? '比例'
          : k === 'style_strength'
            ? '风格强度'
            : k === 'detail_level'
              ? '细节档位'
              : k === 'quality'
                ? '质量'
                : '负面词',
      left: left || '—',
      right: right || '—',
      different: (left || '') !== (right || ''),
    })
  }
  return rows
}

export function TextToImageHistoryPage(props: { onBackToForge: () => void; onOpenCompose: () => void }) {
  const [items, setItems] = useLocalStorageJsonState<RenderSnapshot[]>(
    renderSnapshotRepo.storageKey,
    [],
  )
  const normalized = useMemo(() => renderSnapshotRepo.normalizeList(items), [items])

  useEffect(() => {
    try {
      const same =
        Array.isArray(items) &&
        items.length === normalized.length &&
        items.every((x: any, i: number) => x?.id === normalized[i]?.id && x?.updated_at === normalized[i]?.updated_at)
      if (!same) setItems(normalized)
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalized])

  const [filters, setFilters] = useState<SnapshotFilters>({
    favoriteOnly: false,
    templateOnly: false,
    keyword: '',
    tag: '',
    stylePresetId: 'all',
    sceneType: 'all',
  })

  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<SnapshotEditDraft | null>(null)

  const [compareIds, setCompareIds] = useState<string[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareSwap, setCompareSwap] = useState(false)

  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const fileRef = useRef<HTMLInputElement>(null)

  // 初始化：如果从 Compose 的「常用标签」跳转而来，则消费一次 tag 筛选 payload
  useEffect(() => {
    const p = textToImageHistoryFilterRepo.read()
    const tag = p?.tag
    if (!tag) return
    setFilters((prev) => ({ ...prev, tag }))
    textToImageHistoryFilterRepo.clear()
  }, [])

  const filtered = useMemo(() => {
    const out = filterSnapshots(normalized, filters)
    return sortSnapshots(out)
  }, [normalized, filters])

  const parentMap = useMemo(() => {
    const map = new Map<string, RenderSnapshot>()
    for (const s of normalized) map.set(s.id, s)
    return map
  }, [normalized])

  const childrenCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const s of normalized) {
      const pid = s.parent_snapshot_id || null
      if (!pid) continue
      map.set(pid, (map.get(pid) || 0) + 1)
    }
    return map
  }, [normalized])

  const derivedEngineParams = useMemo(() => {
    if (!draft) return null
    const cfg = normalizeRenderConfig(draft.config)
    return mapToJimengParams(cfg)
  }, [draft])

  const compareMap = useMemo(() => {
    const m = new Map<string, RenderSnapshot>()
    for (const s of normalized) m.set(s.id, s)
    return m
  }, [normalized])

  const compareA = useMemo(() => {
    const id = compareIds[0]
    return id ? compareMap.get(id) || null : null
  }, [compareIds, compareMap])

  const compareB = useMemo(() => {
    const id = compareIds[1]
    return id ? compareMap.get(id) || null : null
  }, [compareIds, compareMap])

  const compareLeft = compareSwap ? compareB : compareA
  const compareRight = compareSwap ? compareA : compareB

  const compareRelationHint = useMemo(() => {
    if (!compareLeft || !compareRight) return ''
    if (compareLeft.parent_snapshot_id && compareLeft.parent_snapshot_id === compareRight.id) return '这两个版本存在直接演化关系（右侧 → 左侧）'
    if (compareRight.parent_snapshot_id && compareRight.parent_snapshot_id === compareLeft.id) return '这两个版本存在直接演化关系（左侧 → 右侧）'
    return ''
  }, [compareLeft, compareRight])

  const comparePromptDiff = useMemo(() => {
    if (!compareLeft || !compareRight) return null
    const aTokens = splitPromptTokens(compareLeft.prompt || '')
    const bTokens = splitPromptTokens(compareRight.prompt || '')
    return diffPromptTokens(aTokens, bTokens)
  }, [compareLeft, compareRight])

  const compareTagDiff = useMemo(() => {
    if (!compareLeft || !compareRight) return null
    return diffStringArray(Array.isArray(compareLeft.tags) ? compareLeft.tags : [], Array.isArray(compareRight.tags) ? compareRight.tags : [])
  }, [compareLeft, compareRight])

  const compareConfigRows = useMemo(() => {
    if (!compareLeft || !compareRight) return []
    return diffConfig(compareLeft.config, compareRight.config)
  }, [compareLeft, compareRight])

  const compareEngineRows = useMemo(() => {
    if (!compareLeft || !compareRight) return []
    return diffEngineParams(compareLeft.engine_params as any, compareRight.engine_params as any)
  }, [compareLeft, compareRight])

  const stats = useMemo(() => {
    const total = normalized.length
    const fav = normalized.filter((x) => x.is_favorite).length
    const current = filtered.length
    return { total, fav, current }
  }, [normalized, filtered.length])

  const tagOptions = useMemo(() => {
    const all: string[] = []
    for (const s of normalized) {
      for (const t of Array.isArray(s.tags) ? s.tags : []) all.push(t)
    }
    return Array.from(new Set(all)).sort((a, b) => a.localeCompare(b)).slice(0, 50)
  }, [normalized])

  const remove = (id: string) => {
    renderSnapshotRepo.remove(id)
    setItems(renderSnapshotRepo.list())
  }

  const toggleFavorite = (snap: RenderSnapshot) => {
    renderSnapshotRepo.upsert({ ...snap, is_favorite: !snap.is_favorite })
    setItems(renderSnapshotRepo.list())
  }

  const toggleTemplate = (snap: RenderSnapshot) => {
    renderSnapshotRepo.upsert({ ...snap, is_template: !snap.is_template })
    setItems(renderSnapshotRepo.list())
  }

  const saveTags = (snap: RenderSnapshot, tags: string[]) => {
    renderSnapshotRepo.upsert({ ...snap, tags })
    setItems(renderSnapshotRepo.list())
  }

  const reuse = (snap: RenderSnapshot) => {
    textToImageComposeRestoreRepo.write({
      selected_term_ids: Array.isArray(snap.selected_term_ids) ? snap.selected_term_ids : [],
      style_preset_id: snap.style_preset_id ?? null,
    })
    props.onOpenCompose()
  }

  const toggleCompare = (id: string) => {
    const k = String(id || '').trim()
    if (!k) return
    setCompareIds((prev) => {
      const cur = Array.isArray(prev) ? prev : []
      if (cur.includes(k)) return cur.filter((x) => x !== k)
      if (cur.length >= 2) {
        alert('最多选择两条进行对比')
        return cur
      }
      return [...cur, k]
    })
  }

  // 若被选中的对比项被删除/过滤导致不存在，自动清理
  useEffect(() => {
    setCompareIds((prev) => prev.filter((id) => compareMap.has(id)))
  }, [compareMap])

  const toggleSelected = (id: string) => {
    const k = String(id || '').trim()
    if (!k) return
    // 编辑态不参与批量选择，避免冲突
    if (editingId && k === editingId) return
    setSelectedIds((prev) => {
      const cur = Array.isArray(prev) ? prev : []
      return cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]
    })
  }

  const clearSelected = () => setSelectedIds([])

  const selectAllVisible = () => {
    const ids = filtered.map((x) => x.id).filter((id) => id !== editingId)
    setSelectedIds(Array.from(new Set(ids)))
  }

  const unselectAllVisible = () => {
    const visible = new Set(filtered.map((x) => x.id))
    setSelectedIds((prev) => prev.filter((id) => !visible.has(id)))
  }

  const isAllVisibleSelected = useMemo(() => {
    const visible = filtered.map((x) => x.id).filter((id) => id !== editingId)
    if (!visible.length) return false
    const set = new Set(selectedIds)
    return visible.every((id) => set.has(id))
  }, [filtered, selectedIds, editingId])

  const batchFavorite = (ids: string[]) => {
    const idSet = new Set(ids)
    for (const s of normalized) {
      if (!idSet.has(s.id)) continue
      if (s.is_favorite) continue
      renderSnapshotRepo.upsert({ ...s, is_favorite: true })
    }
    setItems(renderSnapshotRepo.list())
  }

  const batchUnfavorite = (ids: string[]) => {
    const idSet = new Set(ids)
    for (const s of normalized) {
      if (!idSet.has(s.id)) continue
      if (!s.is_favorite) continue
      renderSnapshotRepo.upsert({ ...s, is_favorite: false })
    }
    setItems(renderSnapshotRepo.list())
  }

  const batchAddTags = (ids: string[], tagsInput: string) => {
    const add = normalizeTagsFromInput(tagsInput)
    if (!add.length) return
    const idSet = new Set(ids)
    for (const s of normalized) {
      if (!idSet.has(s.id)) continue
      const cur = Array.isArray(s.tags) ? s.tags : []
      const merged = Array.from(new Set([...cur, ...add]))
      renderSnapshotRepo.upsert({ ...s, tags: merged })
    }
    setItems(renderSnapshotRepo.list())
  }

  const batchDelete = (ids: string[]) => {
    const uniq = Array.from(new Set(ids.map((x) => String(x || '').trim()).filter(Boolean)))
    if (!uniq.length) return
    const ok = confirm(`确定删除选中的 ${uniq.length} 条记录吗？此操作不可恢复。`)
    if (!ok) return
    for (const id of uniq) renderSnapshotRepo.remove(id)
    setItems(renderSnapshotRepo.list())
    setSelectedIds((prev) => prev.filter((id) => !uniq.includes(id)))
    setCompareIds((prev) => prev.filter((id) => !uniq.includes(id)))
  }

  const exportPrompts = (ids: string[]) => {
    const idSet = new Set(ids)
    const list = normalized.filter((s) => idSet.has(s.id))
    copyText(formatBatchPrompts(list))
    alert('已复制批量 Prompt')
  }

  const exportAll = (ids: string[]) => {
    const idSet = new Set(ids)
    const list = normalized.filter((s) => idSet.has(s.id))
    copyText(
      formatBatchAll(
        list.map((s) => ({
          prompt: s.prompt,
          config: s.config as any,
          engineParams: s.engine_params as any,
          tags: Array.isArray(s.tags) ? s.tags : [],
          note: s.note || '',
        })),
      ),
    )
    alert('已复制批量导出内容')
  }

  const exportTemplateLibrary = (onlyFavorite: boolean) => {
    const list = renderSnapshotRepo
      .list()
      .filter((s) => s.is_template)
      .filter((s) => (onlyFavorite ? Boolean(s.is_favorite) : true))
    const payload = buildTemplateLibraryExport(list)
    const name = buildExportFilename(onlyFavorite ? 'story_forge_favorite_templates' : 'story_forge_templates')
    downloadJsonFile(name, payload)
  }

  const startImportTemplateLibrary = () => {
    fileRef.current?.click()
  }

  const onImportFile = async (file: File | null) => {
    if (!file) return
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      const v = validateTemplateLibraryImport(data)
      if (!v.ok) {
        alert('模板库文件格式无效')
        return
      }

      const settings = textToImageSettingsRepo.read()
      const existingTemplates = renderSnapshotRepo.list().filter((s) => s.is_template)
      let added = 0
      let skipped = 0
      let updated = 0

      for (const raw of v.payload.items) {
        const norm = renderSnapshotRepo.normalize(raw)
        if (!norm.is_template) continue
        const existed = existingTemplates.find((e) => isSameTemplate(e, norm)) || null
        if (existed) {
          if (settings.templateImportStrategy === 'overwrite') {
            renderSnapshotRepo.upsert({
              ...existed,
              ...norm,
              id: existed.id,
              created_at: existed.created_at,
              updated_at: norm.updated_at || existed.updated_at,
            })
            updated++
          } else if (settings.templateImportStrategy === 'keep_newer') {
            const incomingNewer =
              String(norm.updated_at || '').trim() && String(norm.updated_at || '').localeCompare(existed.updated_at || '') > 0
            if (incomingNewer) {
              renderSnapshotRepo.upsert({
                ...existed,
                ...norm,
                id: existed.id,
                created_at: existed.created_at,
                updated_at: norm.updated_at || existed.updated_at,
              })
              updated++
            } else {
              skipped++
            }
          } else {
            skipped++
          }
          continue
        }
        renderSnapshotRepo.upsert(norm)
        existingTemplates.unshift(norm)
        added++
      }

      setItems(renderSnapshotRepo.list())
      if (added > 0 || updated > 0) {
        alert(`导入成功：新增 ${added} 条模板，更新 ${updated} 条，跳过 ${skipped} 条`)
      } else {
        alert(skipped ? `没有可导入的新模板（跳过 ${skipped} 条）` : '没有可导入的新模板')
      }
    } catch {
      alert('模板库文件格式无效')
    } finally {
      // 允许重复选择同一个文件触发 change
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  // 若被选中的批量项不存在，自动清理
  useEffect(() => {
    setSelectedIds((prev) => prev.filter((id) => compareMap.has(id)))
  }, [compareMap])

  const openEdit = (snap: RenderSnapshot) => {
    setEditingId(snap.id)
    setDraft(draftFromSnapshot(snap))
  }

  const cancelEdit = () => {
    setEditingId(null)
    setDraft(null)
  }

  const saveDraftAsNew = (origin: RenderSnapshot) => {
    if (!draft) return
    const now = new Date().toISOString()
    const cfg = normalizeRenderConfig(draft.config)
    const engine = mapToJimengParams(cfg)
    const tags = normalizeTagsFromInput(draft.tagsInput)
    renderSnapshotRepo.upsert({
      id: `snap_${Date.now()}_${Math.random().toString(16).slice(2)}`,
      created_at: now,
      updated_at: now,
      last_edited_at: now,
      prompt: String(draft.prompt || '').trim(),
      config: cfg,
      engine_params: engine,
      selected_term_ids: Array.isArray(origin.selected_term_ids) ? origin.selected_term_ids : [],
      style_preset_id: origin.style_preset_id ?? null,
      scene_type: cfg.scenario || 'general',
      note: String(draft.note || ''),
      is_favorite: Boolean(origin.is_favorite),
      tags,
      parent_snapshot_id: origin.id,
    })
    setItems(renderSnapshotRepo.list())
    cancelEdit()
  }

  const saveDraftOverwrite = (origin: RenderSnapshot) => {
    if (!draft) return
    const now = new Date().toISOString()
    const cfg = normalizeRenderConfig(draft.config)
    const engine = mapToJimengParams(cfg)
    const tags = normalizeTagsFromInput(draft.tagsInput)
    renderSnapshotRepo.upsert({
      ...origin,
      updated_at: now,
      last_edited_at: now,
      prompt: String(draft.prompt || '').trim(),
      config: cfg,
      engine_params: engine,
      scene_type: cfg.scenario || 'general',
      note: String(draft.note || ''),
      tags,
    })
    setItems(renderSnapshotRepo.list())
    cancelEdit()
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="出图记录（Snapshot）"
        storageKey={renderSnapshotRepo.storageKey}
        totalCount={normalized.length}
        modeDescription="当前模式：浏览 / 复制 / 删除 / 一键复用"
        hint="提示：复用只恢复选中 term 与风格锁定，不强行恢复一键成图面板。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">出图记录</div>
          <div className="mt-1 text-sm text-white/60">
            查看历史生成结果，支持复制与一键复用到当前工作台
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={() => {
              renderSnapshotRepo.clear()
              setItems([])
            }}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            title="清空所有出图记录"
          >
            清空
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <input
            value={filters.keyword}
            onChange={(e) => setFilters((p) => ({ ...p, keyword: e.target.value }))}
            placeholder="搜索提示词 / 备注 / 标签…"
            className="min-w-[240px] rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
          />
          <label className="flex items-center gap-2 rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm text-white/80">
            <input
              type="checkbox"
              checked={filters.favoriteOnly}
              onChange={(e) => setFilters((p) => ({ ...p, favoriteOnly: e.target.checked }))}
              className="h-4 w-4"
            />
            仅看收藏
          </label>
          <label className="flex items-center gap-2 rounded-md border border-white/10 bg-black/20 px-3 py-2 text-sm text-white/80">
            <input
              type="checkbox"
              checked={filters.templateOnly}
              onChange={(e) => setFilters((p) => ({ ...p, templateOnly: e.target.checked }))}
              className="h-4 w-4"
            />
            仅看模板
          </label>
          <input
            list="t2i-tag-options"
            value={filters.tag}
            onChange={(e) => setFilters((p) => ({ ...p, tag: e.target.value }))}
            placeholder="标签筛选（可输入/选择）"
            className="min-w-[200px] rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
          />
          <datalist id="t2i-tag-options">
            {tagOptions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <select
            value={filters.stylePresetId}
            onChange={(e) => setFilters((p) => ({ ...p, stylePresetId: e.target.value as any }))}
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
          >
            <option value="all">全部风格锁定</option>
            {STYLE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="">（无锁定）</option>
          </select>
          <select
            value={filters.sceneType}
            onChange={(e) => setFilters((p) => ({ ...p, sceneType: e.target.value as any }))}
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
          >
            <option value="all">全部场景</option>
            <option value="portrait">人像</option>
            <option value="landscape">风景</option>
            <option value="product">商品</option>
            <option value="general">通用</option>
          </select>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-white/55">
          <div>共 {stats.total} 条 · 收藏 {stats.fav} 条 · 当前结果 {stats.current} 条</div>
          <button
            type="button"
            onClick={() =>
              setFilters({ favoriteOnly: false, templateOnly: false, keyword: '', tag: '', stylePresetId: 'all', sceneType: 'all' })
            }
            className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
          >
            清空筛选
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">模板库管理</div>
          <div className="text-xs text-white/55">仅导入/导出已标记为 🧩 模板 的记录</div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => exportTemplateLibrary(false)}
            className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
          >
            导出模板库
          </button>
          <button
            type="button"
            onClick={() => exportTemplateLibrary(true)}
            className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
            title="仅导出收藏模板（可选增强）"
          >
            导出收藏模板
          </button>
          <button
            type="button"
            onClick={startImportTemplateLibrary}
            className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-2.5 py-1 text-cyan-100 hover:bg-cyan-500/25"
          >
            导入模板库
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files && e.target.files[0] ? e.target.files[0] : null
              void onImportFile(f)
            }}
          />
        </div>
      </section>

      {selectedIds.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold">批量操作</div>
            <div className="text-xs text-white/55">已选 {selectedIds.length} 条</div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => (isAllVisibleSelected ? unselectAllVisible() : selectAllVisible())}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
              title="仅作用于当前筛选结果"
            >
              {isAllVisibleSelected ? '取消全选当前结果' : '全选当前结果'}
            </button>
            <button
              type="button"
              onClick={() => batchFavorite(selectedIds)}
              className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
            >
              批量收藏
            </button>
            <button
              type="button"
              onClick={() => batchUnfavorite(selectedIds)}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
            >
              取消收藏
            </button>
            <button
              type="button"
              onClick={() => {
                const next = prompt('输入要追加的标签（逗号分隔）', '')
                if (next === null) return
                batchAddTags(selectedIds, next)
              }}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
            >
              批量打标签
            </button>
            <button
              type="button"
              onClick={() => exportPrompts(selectedIds)}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
            >
              批量导出 Prompt
            </button>
            <button
              type="button"
              onClick={() => exportAll(selectedIds)}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
            >
              批量导出全部
            </button>
            <button
              type="button"
              onClick={() => batchDelete(selectedIds)}
              className="rounded-md border border-red-500/30 bg-red-500/15 px-2.5 py-1 text-red-100 hover:bg-red-500/25"
            >
              批量删除
            </button>
            <button
              type="button"
              onClick={clearSelected}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
            >
              清空选择
            </button>
          </div>
        </section>
      )}

      {compareIds.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold">差异对比</div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-white/55">已选 {compareIds.length}/2</span>
              {compareIds.length === 2 && (
                <button
                  type="button"
                  onClick={() => setCompareOpen(true)}
                  className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-2.5 py-1 text-cyan-100 hover:bg-cyan-500/25"
                >
                  对比选中项
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setCompareIds([])
                  setCompareOpen(false)
                  setCompareSwap(false)
                }}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
              >
                清空对比选择
              </button>
            </div>
          </div>

          {compareOpen && compareLeft && compareRight ? (
            <div className="mt-3 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-white/55">
                  左侧：{compareLeft.id} · 右侧：{compareRight.id}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setCompareSwap((p) => !p)}
                    className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                  >
                    交换左右
                  </button>
                  <button
                    type="button"
                    onClick={() => reuse(compareLeft)}
                    className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
                  >
                    复用左侧
                  </button>
                  <button
                    type="button"
                    onClick={() => reuse(compareRight)}
                    className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
                  >
                    复用右侧
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareOpen(false)}
                    className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                  >
                    关闭对比
                  </button>
                </div>
              </div>

              {compareRelationHint ? (
                <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
                  {compareRelationHint}
                </div>
              ) : null}

              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                  <div className="text-xs font-semibold text-white/80">基础信息（左）</div>
                  <div className="mt-2 space-y-1 text-xs text-white/70">
                    <div>创建：{tsLabel(compareLeft.created_at)}</div>
                    <div>最近编辑：{compareLeft.last_edited_at ? tsLabel(compareLeft.last_edited_at) : '—'}</div>
                    <div>风格：{compareLeft.style_preset_id ? (findStylePreset(compareLeft.style_preset_id)?.name || compareLeft.style_preset_id) : '无'}</div>
                    <div>场景：{sceneLabel(compareLeft.scene_type || 'general')}</div>
                    <div>收藏：{compareLeft.is_favorite ? '是' : '否'}</div>
                    <div>标签：{(Array.isArray(compareLeft.tags) && compareLeft.tags.length) ? compareLeft.tags.join('，') : '—'}</div>
                    <div>来源：{compareLeft.parent_snapshot_id ? compareLeft.parent_snapshot_id : '—'}</div>
                  </div>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                  <div className="text-xs font-semibold text-white/80">基础信息（右）</div>
                  <div className="mt-2 space-y-1 text-xs text-white/70">
                    <div>创建：{tsLabel(compareRight.created_at)}</div>
                    <div>最近编辑：{compareRight.last_edited_at ? tsLabel(compareRight.last_edited_at) : '—'}</div>
                    <div>风格：{compareRight.style_preset_id ? (findStylePreset(compareRight.style_preset_id)?.name || compareRight.style_preset_id) : '无'}</div>
                    <div>场景：{sceneLabel(compareRight.scene_type || 'general')}</div>
                    <div>收藏：{compareRight.is_favorite ? '是' : '否'}</div>
                    <div>标签：{(Array.isArray(compareRight.tags) && compareRight.tags.length) ? compareRight.tags.join('，') : '—'}</div>
                    <div>来源：{compareRight.parent_snapshot_id ? compareRight.parent_snapshot_id : '—'}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/15 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-white/80">Prompt 对比</div>
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => copyText(compareLeft.prompt)}
                      className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                    >
                      复制左 Prompt
                    </button>
                    <button
                      type="button"
                      onClick={() => copyText(compareRight.prompt)}
                      className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                    >
                      复制右 Prompt
                    </button>
                  </div>
                </div>

                {compareLeft.prompt === compareRight.prompt ? (
                  <div className="mt-2 text-xs text-white/60">Prompt 无差异</div>
                ) : (
                  <div className="mt-2 text-xs text-amber-100/90">Prompt 有差异</div>
                )}

                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-white/55">左侧完整 Prompt</div>
                    <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/20 p-3 text-xs text-white/80">
{compareLeft.prompt}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[11px] text-white/55">右侧完整 Prompt</div>
                    <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/20 p-3 text-xs text-white/80">
{compareRight.prompt}
                    </pre>
                  </div>
                </div>

                {comparePromptDiff ? (
                  <div className="mt-3 grid gap-3 lg:grid-cols-3">
                    <div className="rounded-md border border-white/10 bg-black/20 p-3">
                      <div className="text-[11px] font-semibold text-white/70">仅左侧有</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {comparePromptDiff.onlyA.length ? (
                          comparePromptDiff.onlyA.map((t) => (
                            <span key={t} className="rounded-full border border-white/10 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-100/90">
                              {t}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-white/45">无</span>
                        )}
                      </div>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-3">
                      <div className="text-[11px] font-semibold text-white/70">共同项</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {comparePromptDiff.common.length ? (
                          comparePromptDiff.common.map((t) => (
                            <span key={t} className="rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/75">
                              {t}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-white/45">无</span>
                        )}
                      </div>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-3">
                      <div className="text-[11px] font-semibold text-white/70">仅右侧有</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {comparePromptDiff.onlyB.length ? (
                          comparePromptDiff.onlyB.map((t) => (
                            <span key={t} className="rounded-full border border-white/10 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-100/90">
                              {t}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-white/45">无</span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="rounded-lg border border-white/10 bg-black/15 p-3">
                <div className="text-xs font-semibold text-white/80">配置参数对比（RenderConfig）</div>
                <div className="mt-2 overflow-auto">
                  <table className="w-full min-w-[560px] border-collapse text-xs">
                    <thead>
                      <tr className="text-white/60">
                        <th className="border-b border-white/10 py-2 text-left">字段</th>
                        <th className="border-b border-white/10 py-2 text-left">左侧</th>
                        <th className="border-b border-white/10 py-2 text-left">右侧</th>
                        <th className="border-b border-white/10 py-2 text-left">是否不同</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compareConfigRows.map((r) => (
                        <tr key={r.key} className={r.different ? 'bg-white/5' : ''}>
                          <td className="border-b border-white/5 py-2 pr-2 text-white/75">{r.label}</td>
                          <td className="border-b border-white/5 py-2 pr-2 text-white/80">{r.left || '—'}</td>
                          <td className="border-b border-white/5 py-2 pr-2 text-white/80">{r.right || '—'}</td>
                          <td className="border-b border-white/5 py-2 text-white/60">{r.different ? '是' : '否'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/15 p-3">
                <div className="text-xs font-semibold text-white/80">即梦参数对比（engine_params）</div>
                <div className="mt-2 overflow-auto">
                  <table className="w-full min-w-[560px] border-collapse text-xs">
                    <thead>
                      <tr className="text-white/60">
                        <th className="border-b border-white/10 py-2 text-left">字段</th>
                        <th className="border-b border-white/10 py-2 text-left">左侧</th>
                        <th className="border-b border-white/10 py-2 text-left">右侧</th>
                        <th className="border-b border-white/10 py-2 text-left">是否不同</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compareEngineRows.map((r) => (
                        <tr key={r.key} className={r.different ? 'bg-white/5' : ''}>
                          <td className="border-b border-white/5 py-2 pr-2 text-white/75">{r.label}</td>
                          <td className="border-b border-white/5 py-2 pr-2 text-white/80">{r.left}</td>
                          <td className="border-b border-white/5 py-2 pr-2 text-white/80">{r.right}</td>
                          <td className="border-b border-white/5 py-2 text-white/60">{r.different ? '是' : '否'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/15 p-3">
                <div className="text-xs font-semibold text-white/80">标签对比</div>
                {compareTagDiff ? (
                  <div className="mt-2 grid gap-3 lg:grid-cols-3">
                    <div className="rounded-md border border-white/10 bg-black/20 p-3">
                      <div className="text-[11px] font-semibold text-white/70">仅左侧标签</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {compareTagDiff.onlyA.length ? compareTagDiff.onlyA.map((t) => (
                          <span key={t} className="rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/75">{t}</span>
                        )) : <span className="text-[11px] text-white/45">无</span>}
                      </div>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-3">
                      <div className="text-[11px] font-semibold text-white/70">共同标签</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {compareTagDiff.common.length ? compareTagDiff.common.map((t) => (
                          <span key={t} className="rounded-full border border-white/10 bg-white/10 px-2 py-1 text-[11px] text-white/80">{t}</span>
                        )) : <span className="text-[11px] text-white/45">无</span>}
                      </div>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-3">
                      <div className="text-[11px] font-semibold text-white/70">仅右侧标签</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {compareTagDiff.onlyB.length ? compareTagDiff.onlyB.map((t) => (
                          <span key={t} className="rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/75">{t}</span>
                        )) : <span className="text-[11px] text-white/45">无</span>}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 text-xs text-white/45">—</div>
                )}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {filtered.length === 0 ? (
        <section className="rounded-xl border border-dashed border-white/10 bg-white/5 p-8 text-sm text-white/60">
          还没有出图记录。请先在“Prompt 拼接”页点击“🚀 一键成图”生成并保存快照。
        </section>
      ) : (
        <section className="grid gap-3 lg:grid-cols-2">
          {filtered.map((s) => {
            const preset = s.style_preset_id ? findStylePreset(s.style_preset_id) : null
            const sceneType = s.scene_type || 'general'
            const cfg = s.config
            const engine = s.engine_params
            const excerpt = (s.prompt || '').slice(0, 180)
            const tags = Array.isArray(s.tags) ? s.tags : []
            const isEditing = editingId === s.id
            const parent = s.parent_snapshot_id ? parentMap.get(s.parent_snapshot_id) : null
            const childrenCount = childrenCountMap.get(s.id) || 0
            const checked = compareIds.includes(s.id)
            const selected = selectedIds.includes(s.id)
            return (
              <div key={s.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs text-white/60">{s.created_at}</div>
                    <div className="mt-1 text-sm font-semibold">
                      {sceneLabel(sceneType)} · {preset ? `风格锁定：${preset.name}` : '风格锁定：无'}
                    </div>
                    <div className="mt-1 text-xs text-white/55">{configSummary(cfg)}</div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-white/45">
                      {s.last_edited_at ? <span>最近编辑：{tsLabel(s.last_edited_at)}</span> : null}
                      {parent ? (
                        <span className="truncate">
                          来源版本：{(parent.prompt || '').slice(0, 24)}
                          {(parent.prompt || '').length > 24 ? '…' : ''}
                        </span>
                      ) : null}
                      {childrenCount ? <span>派生版本：{childrenCount}</span> : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs">
                    {!isEditing ? (
                      <label
                        className={[
                          'flex items-center gap-2 rounded-md border px-2.5 py-1 text-white/80',
                          selected ? 'border-white/25 bg-white/15' : 'border-white/10 bg-white/5 hover:bg-white/10',
                        ].join(' ')}
                        title="选择（用于批量操作）"
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleSelected(s.id)}
                          className="h-4 w-4"
                        />
                        选择
                      </label>
                    ) : null}
                    {!isEditing ? (
                      <label
                        className={[
                          'flex items-center gap-2 rounded-md border px-2.5 py-1 text-white/80',
                          checked ? 'border-cyan-500/40 bg-cyan-500/15' : 'border-white/10 bg-white/5 hover:bg-white/10',
                        ].join(' ')}
                        title="加入对比（最多 2 条）"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompare(s.id)}
                          className="h-4 w-4"
                        />
                        加入对比
                      </label>
                    ) : null}
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={() => saveDraftAsNew(s)}
                          className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-2.5 py-1 text-cyan-100 hover:bg-cyan-500/25"
                        >
                          另存为新记录
                        </button>
                        <button
                          type="button"
                          onClick={() => saveDraftOverwrite(s)}
                          className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
                        >
                          覆盖保存
                        </button>
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => reuse(s)}
                          className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
                        >
                          复用
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(s)}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(s.prompt)}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          复制 Prompt
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(JSON.stringify(engine, null, 2))}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          复制即梦参数
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(formatCopyAll({ prompt: s.prompt, config: cfg, engineParams: engine }))}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          复制全部
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFavorite(s)}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                          title={s.is_favorite ? '取消收藏' : '收藏'}
                        >
                          {s.is_favorite ? '⭐' : '☆'}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleTemplate(s)}
                          className={[
                            'rounded-md border px-2.5 py-1 text-white/85 hover:bg-white/10',
                            s.is_template ? 'border-cyan-500/35 bg-cyan-500/15' : 'border-white/10 bg-white/5',
                          ].join(' ')}
                          title={s.is_template ? '取消模板' : '标记为模板'}
                        >
                          🧩
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = prompt('输入标签（逗号分隔）', tags.join(', '))
                            if (next === null) return
                            saveTags(s, normalizeTagsFromInput(next))
                          }}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          编辑标签
                        </button>
                        <button
                          type="button"
                          onClick={() => remove(s.id)}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/85 hover:bg-white/10"
                        >
                          删除
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {s.is_template ? (
                    <span className="rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-100/90">
                      🧩 模板
                    </span>
                  ) : null}
                  {tags.length ? (
                    tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full border border-white/10 bg-black/20 px-2.5 py-1 text-[11px] text-white/75"
                      >
                        {t}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-white/45">未打标签</span>
                  )}
                </div>

                {isEditing && draft ? (
                  <div className="mt-3 grid gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white/70">最终 Prompt</div>
                      <textarea
                        value={draft.prompt}
                        onChange={(e) => setDraft((p) => (p ? { ...p, prompt: e.target.value } : p))}
                        className="mt-1 min-h-[110px] w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/85 outline-none"
                      />
                    </div>

                    <div className="grid gap-3 lg:grid-cols-2">
                      <div>
                        <div className="text-xs font-semibold text-white/70">备注</div>
                        <textarea
                          value={draft.note}
                          onChange={(e) => setDraft((p) => (p ? { ...p, note: e.target.value } : p))}
                          className="mt-1 min-h-[64px] w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/85 outline-none"
                          placeholder="可选备注…"
                        />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-white/70">标签（逗号分隔）</div>
                        <input
                          value={draft.tagsInput}
                          onChange={(e) => setDraft((p) => (p ? { ...p, tagsInput: e.target.value } : p))}
                          className="mt-1 w-full rounded-md border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/85 outline-none"
                          placeholder="例如：电影感, 人像, 成功案例"
                        />
                        <div className="mt-1 text-[11px] text-white/45">
                          保存时会自动 trim / 去空 / 去重
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-white/10 bg-black/15 p-3">
                      <div className="text-xs font-semibold text-white/75">RenderConfig（通用参数）</div>
                      <div className="mt-2 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                        <label className="text-xs text-white/65">
                          场景
                          <select
                            value={draft.config.scenario}
                            onChange={(e) =>
                              setDraft((p) =>
                                p ? { ...p, config: { ...p.config, scenario: e.target.value as any } } : p,
                              )
                            }
                            className="mt-1 w-full rounded-md border border-white/10 bg-black/20 px-2 py-2 text-xs text-white/85 outline-none"
                          >
                            <option value="portrait">人像</option>
                            <option value="landscape">风景</option>
                            <option value="product">商品</option>
                            <option value="general">通用</option>
                          </select>
                        </label>
                        <label className="text-xs text-white/65">
                          比例（aspectRatio）
                          <input
                            value={draft.config.aspectRatio}
                            onChange={(e) =>
                              setDraft((p) =>
                                p ? { ...p, config: { ...p.config, aspectRatio: e.target.value } } : p,
                              )
                            }
                            className="mt-1 w-full rounded-md border border-white/10 bg-black/20 px-2 py-2 text-xs text-white/85 outline-none"
                            placeholder="例如：3:4 / 1:1 / 16:9"
                          />
                        </label>
                        <label className="text-xs text-white/65">
                          风格强度（0-100）
                          <input
                            type="number"
                            value={draft.config.styleStrength}
                            onChange={(e) =>
                              setDraft((p) =>
                                p
                                  ? { ...p, config: { ...p.config, styleStrength: Number(e.target.value) } }
                                  : p,
                              )
                            }
                            className="mt-1 w-full rounded-md border border-white/10 bg-black/20 px-2 py-2 text-xs text-white/85 outline-none"
                          />
                        </label>
                        <label className="text-xs text-white/65">
                          细节强度（0-100）
                          <input
                            type="number"
                            value={draft.config.detailStrength}
                            onChange={(e) =>
                              setDraft((p) =>
                                p
                                  ? { ...p, config: { ...p.config, detailStrength: Number(e.target.value) } }
                                  : p,
                              )
                            }
                            className="mt-1 w-full rounded-md border border-white/10 bg-black/20 px-2 py-2 text-xs text-white/85 outline-none"
                          />
                        </label>
                        <label className="text-xs text-white/65">
                          约束强度（0-100）
                          <input
                            type="number"
                            value={draft.config.constraintStrength}
                            onChange={(e) =>
                              setDraft((p) =>
                                p
                                  ? { ...p, config: { ...p.config, constraintStrength: Number(e.target.value) } }
                                  : p,
                              )
                            }
                            className="mt-1 w-full rounded-md border border-white/10 bg-black/20 px-2 py-2 text-xs text-white/85 outline-none"
                          />
                        </label>
                        <label className="text-xs text-white/65 md:col-span-2 lg:col-span-3">
                          负面词（negative，逗号/换行分隔）
                          <textarea
                            value={Array.isArray(draft.config.negative) ? draft.config.negative.join('，') : ''}
                            onChange={(e) =>
                              setDraft((p) =>
                                p
                                  ? { ...p, config: { ...p.config, negative: parseNegativeInput(e.target.value) } }
                                  : p,
                              )
                            }
                            className="mt-1 min-h-[58px] w-full rounded-md border border-white/10 bg-black/20 px-2 py-2 text-xs text-white/85 outline-none"
                            placeholder="例如：畸形手，多余手指，模糊…"
                          />
                        </label>
                      </div>
                    </div>

                    <div className="rounded-lg border border-white/10 bg-black/15 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-white/75">即梦参数（实时预览，由 config 派生）</div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!derivedEngineParams) return
                            copyText(JSON.stringify(derivedEngineParams, null, 2))
                          }}
                          className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10"
                        >
                          复制即梦参数
                        </button>
                      </div>
                      <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/20 p-3 text-xs text-white/80">
{JSON.stringify(derivedEngineParams, null, 2)}
                      </pre>
                    </div>
                  </div>
                ) : (
                  <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/20 p-3 text-xs text-white/80">
{excerpt}{s.prompt.length > excerpt.length ? '…' : ''}
                  </pre>
                )}
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}

