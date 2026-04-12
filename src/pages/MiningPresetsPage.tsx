import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import {
  MINING_PRESET_OPEN_KEY,
  readMiningPresetKeyFromUrlSearch,
  stripMiningPresetQueryFromUrl,
} from '../lib/miningPresetDeepLink'
import {
  createMiningPreset,
  deleteMiningPreset,
  listCorpusSources,
  listMiningPresets,
  updateMiningPreset,
  type CorpusSource,
  type MiningPreset,
} from '../services/research/client'

const STORAGE_HINT = 'server/data/miningPresets.json（持久化）+ researchPresets.mjs（内置 MiningPreset）'

type EditorMode = 'browse' | 'create'

function emptyForm(): Omit<MiningPreset, 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: '',
    name: '',
    description: '',
    prompt: '',
    defaultCron: '0 * * * *',
    defaultTimezone: 'Asia/Shanghai',
    enabled: true,
    defaultCorpusSourceKey: '',
  }
}

function presetToForm(p: MiningPreset): Omit<MiningPreset, 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: p.key,
    name: p.name,
    description: p.description,
    prompt: p.prompt,
    defaultCron: p.defaultCron,
    defaultTimezone: p.defaultTimezone,
    enabled: p.enabled !== false,
    defaultCorpusSourceKey: p.defaultCorpusSourceKey?.trim() || '',
  }
}

export function MiningPresetsPage(props: {
  onBackToForge: () => void
  onOpenResearch?: () => void
  onOpenCorpusSources?: () => void
}) {
  const [items, setItems] = useState<MiningPreset[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [mode, setMode] = useState<EditorMode>('browse')
  const [form, setForm] = useState(emptyForm())
  const [dirty, setDirty] = useState(false)
  const guardCreateRef = useRef(false)
  const [corpusPublished, setCorpusPublished] = useState<CorpusSource[]>([])
  const [deepLinkBanner, setDeepLinkBanner] = useState('')

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listMiningPresets()
    setLoading(false)
    if (!r.ok) {
      setItems([])
      setErr(`加载失败：${r.error.code}: ${r.error.message}`)
      return
    }
    const list = r.data.items || []
    setItems(list)
    setDeepLinkBanner('')
    if (guardCreateRef.current) return
    if (list.length === 0) {
      setSelectedKey('')
      setForm(emptyForm())
      setDirty(false)
      try {
        sessionStorage.removeItem(MINING_PRESET_OPEN_KEY)
      } catch {
        /* ignore */
      }
      stripMiningPresetQueryFromUrl()
      return
    }

    let picked = false
    const urlKey = readMiningPresetKeyFromUrlSearch()
    if (urlKey) {
      if (list.some((x) => x.key === urlKey)) {
        guardCreateRef.current = false
        setMode('browse')
        setSelectedKey(urlKey)
        const row = list.find((x) => x.key === urlKey)
        if (row) setForm(presetToForm(row))
        stripMiningPresetQueryFromUrl()
        setDeepLinkBanner(
          `已通过链接打开模板「${row?.name || urlKey}」：右侧编辑区已加载完整 prompt，可直接查看或修改。`,
        )
        try {
          sessionStorage.removeItem(MINING_PRESET_OPEN_KEY)
        } catch {
          /* ignore */
        }
        picked = true
      } else {
        setNote(`链接中的模板不存在或已删除：${urlKey}`)
        stripMiningPresetQueryFromUrl()
      }
    }

    if (!picked) {
      let deepKey = ''
      try {
        deepKey = sessionStorage.getItem(MINING_PRESET_OPEN_KEY)?.trim() || ''
      } catch {
        deepKey = ''
      }
      if (deepKey && list.some((x) => x.key === deepKey)) {
        guardCreateRef.current = false
        setMode('browse')
        setSelectedKey(deepKey)
        const row = list.find((x) => x.key === deepKey)
        if (row) setForm(presetToForm(row))
        setDeepLinkBanner(
          `已打开模板「${row?.name || deepKey}」：右侧编辑区已加载完整 prompt，可直接查看或修改。`,
        )
        try {
          sessionStorage.removeItem(MINING_PRESET_OPEN_KEY)
        } catch {
          /* ignore */
        }
        picked = true
      } else if (deepKey) {
        try {
          sessionStorage.removeItem(MINING_PRESET_OPEN_KEY)
        } catch {
          /* ignore */
        }
      }
    }

    if (!picked) {
      setSelectedKey((cur) => {
        const exists = cur && list.some((x) => x.key === cur)
        return exists ? cur : list[0].key
      })
    }
    setDirty(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const r = await listCorpusSources()
      if (cancelled) return
      if (!r.ok) {
        setCorpusPublished([])
        return
      }
      setCorpusPublished((r.data.items || []).filter((x) => x.status === 'published'))
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (mode === 'create' || dirty) return
    const row = items.find((x) => x.key === selectedKey)
    if (row) setForm(presetToForm(row))
  }, [items, selectedKey, mode, dirty])

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步服务端 MiningPreset…'
    if (mode === 'create') return '当前模式：新建挖矿模板（自建 key）'
    if (!selected) return items.length ? '请选择左侧模板' : '库为空，可新建'
    return `当前模式：编辑「${selected.name || selected.key}」`
  }, [loading, mode, selected, items.length])

  function selectRow(p: MiningPreset) {
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(p.key)
    setForm(presetToForm(p))
    setDirty(false)
    setNote('')
    setErr('')
  }

  function startCreate() {
    guardCreateRef.current = true
    setMode('create')
    setSelectedKey('')
    setForm(emptyForm())
    setDirty(true)
    setNote('')
    setErr('')
  }

  function startCopy() {
    if (!selected) return
    guardCreateRef.current = true
    setMode('create')
    const suffix = `_copy_${Date.now()}`
    const base = selected.key.slice(0, Math.max(1, 62 - suffix.length))
    const newKey = `${base}${suffix}`.replace(/[^a-z0-9_]/g, '_').slice(0, 63)
    setSelectedKey('')
    setForm({
      ...presetToForm(selected),
      key: newKey.startsWith('_') ? `u${newKey}` : newKey,
    })
    setDirty(true)
    setNote('已从当前模板复制字段，请检查 key 唯一后保存。')
    setErr('')
  }

  async function onSave() {
    setErr('')
    setNote('')
    if (mode === 'create') {
      const r = await createMiningPreset({
        key: form.key.trim(),
        name: form.name.trim(),
        description: form.description.trim(),
        prompt: form.prompt,
        defaultCron: form.defaultCron.trim(),
        defaultTimezone: form.defaultTimezone.trim(),
        enabled: form.enabled,
        ...(String(form.defaultCorpusSourceKey ?? '').trim()
          ? { defaultCorpusSourceKey: String(form.defaultCorpusSourceKey ?? '').trim() }
          : {}),
      })
      if (!r.ok) {
        setErr(`保存失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setNote('已创建自建 MiningPreset。')
      guardCreateRef.current = false
      setMode('browse')
      setSelectedKey(r.data.preset.key)
      await load()
      return
    }
    if (!selectedKey) return
    const r = await updateMiningPreset(selectedKey, {
      name: form.name.trim(),
      description: form.description.trim(),
      prompt: form.prompt,
      defaultCron: form.defaultCron.trim(),
      defaultTimezone: form.defaultTimezone.trim(),
      enabled: form.enabled,
      defaultCorpusSourceKey: String(form.defaultCorpusSourceKey ?? '').trim(),
    })
    if (!r.ok) {
      setErr(`保存失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已保存。')
    setDirty(false)
    await load()
  }

  function onCancel() {
    setErr('')
    setNote('')
    guardCreateRef.current = false
    if (mode === 'create') {
      setMode('browse')
      void load()
      return
    }
    if (selected) {
      setForm(presetToForm(selected))
      setDirty(false)
    }
  }

  async function onDeleteOrReset() {
    if (!selectedKey && mode !== 'browse') return
    const key = mode === 'create' ? '' : selectedKey
    if (!key) return
    const row = items.find((x) => x.key === key)
    const msg =
      row?.origin === 'builtin'
        ? '将清除该内置模板的本地覆盖，恢复为仓库内置默认。继续？'
        : '将删除该自建挖矿模板。继续？'
    if (!window.confirm(msg)) return
    setErr('')
    setNote('')
    const r = await deleteMiningPreset(key)
    if (!r.ok) {
      setErr(`操作失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(row?.origin === 'builtin' ? '已重置内置模板覆盖。' : '已删除自建模板。')
    setDirty(false)
    await load()
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="挖矿模板库（MiningPreset）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 条（含内置 + 自建 + 覆盖合并）`}
        modeDescription={modeDescription}
        hint="与 PromptTemplate 无关；定时研究页只选 presetKey，不编辑 prompt。"
      />

      {deepLinkBanner ? (
        <div className="rounded-lg border border-teal-400/35 bg-teal-500/[0.14] px-3 py-2 text-sm leading-relaxed text-teal-50/95">
          {deepLinkBanner}
        </div>
      ) : null}

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">
            {deepLinkBanner && selected ? `模板：${selected.name || selected.key}` : '挖矿模板库'}
          </div>
          <div className="mt-1 text-sm text-white/60">
            {deepLinkBanner
              ? '以下为该 MiningPreset 的完整编辑区（name / description / prompt / 调度等）。保存后写入 JSON 并与内置合并生效。'
              : '编辑 name / description / prompt / 默认调度；保存后写入 JSON 并与内置合并生效。'}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => props.onBackToForge()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          {props.onOpenResearch && (
            <button
              type="button"
              onClick={() => props.onOpenResearch?.()}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              前往定时研究
            </button>
          )}
          {props.onOpenCorpusSources && (
            <button
              type="button"
              onClick={() => props.onOpenCorpusSources?.()}
              className="rounded-lg border border-teal-500/25 bg-teal-500/10 px-3 py-2 text-sm text-teal-100 hover:bg-teal-500/15"
            >
              语料来源
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50"
          >
            刷新
          </button>
          <button
            type="button"
            onClick={startCreate}
            className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15"
          >
            新建模板
          </button>
        </div>
      </header>

      {(err || note) && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm">
          {err && <div className="text-red-300">{err}</div>}
          {note && <div className="mt-1 text-emerald-200">{note}</div>}
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-[minmax(0,34%)_minmax(0,66%)]">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold">模板列表</div>
            <div className="text-xs text-white/50">{loading ? '加载中…' : `${items.length} 条`}</div>
          </div>
          <div className="mt-3 space-y-2">
            {items.length === 0 && !loading && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无数据。可点击「新建模板」添加自建 MiningPreset。
              </div>
            )}
            {items.map((p) => {
              const active = p.key === selectedKey && mode === 'browse'
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => selectRow(p)}
                  className={[
                    'w-full rounded-lg border p-3 text-left transition',
                    active ? 'border-white/20 bg-white/10' : 'border-white/10 bg-black/20 hover:bg-black/30',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{p.name || p.key}</div>
                      <AssetIdentityMeta
                        assetType="mining_preset"
                        objectKey={p.key}
                        status={`${p.origin === 'builtin' ? '内置' : '自建'} · ${p.enabled === false ? '停用' : '启用'}`}
                        density="compact"
                      />
                      <div className="mt-1 line-clamp-2 text-[11px] text-white/45">{p.description || '—'}</div>
                      {p.defaultCorpusSourceKey ? (
                        <div className="mt-1 truncate font-mono text-[10px] text-teal-200/75" title={p.defaultCorpusSourceKey}>
                          默认语料：{p.defaultCorpusSourceKey}
                        </div>
                      ) : null}
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-white/45">
                      {p.sourceMiningPromptCandidateKey ? (
                        <div
                          className="mb-1 rounded border border-violet-500/35 bg-violet-950/30 px-1.5 py-0.5 text-[9px] text-violet-100/90"
                          title={`来源候选：${p.sourceMiningPromptCandidateKey}`}
                        >
                          由候选回流
                        </div>
                      ) : null}
                      <div>{p.origin === 'builtin' ? '内置' : '自建'}</div>
                      <div className={p.enabled === false ? 'text-amber-200/90' : 'text-emerald-200/80'}>
                        {p.enabled === false ? '停用' : '启用'}
                      </div>
                      <div className="mt-1 max-w-[7rem] truncate" title={p.updatedAt}>
                        {p.updatedAt?.slice(0, 10) || '—'}
                      </div>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold">编辑区</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!selected || mode === 'create'}
                onClick={startCopy}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/80 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                复制为新建
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/80 hover:bg-white/10"
              >
                取消编辑
              </button>
              <button
                type="button"
                onClick={() => void onSave()}
                disabled={loading || (mode === 'browse' && !selectedKey)}
                className="rounded-md bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => void onDeleteOrReset()}
                disabled={mode === 'create' || !selectedKey}
                className="rounded-md border border-red-400/25 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-100 hover:bg-red-500/15 disabled:opacity-40"
              >
                {selected?.origin === 'builtin' ? '重置内置覆盖' : '删除自建'}
              </button>
            </div>
          </div>

          {mode === 'create' && (
            <p className="mt-2 text-xs text-amber-100/80">新建模式：填写唯一 key 后保存；key 保存后不可改。</p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">key</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.key}
                readOnly={mode !== 'create'}
                onChange={(e) => {
                  setForm((f) => ({ ...f, key: e.target.value }))
                  setDirty(true)
                }}
                placeholder="例：my_vertical_mine"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">name</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.name}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">description</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.description}
                onChange={(e) => {
                  setForm((f) => ({ ...f, description: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">defaultCron</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/20"
                value={form.defaultCron}
                onChange={(e) => {
                  setForm((f) => ({ ...f, defaultCron: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">defaultTimezone</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.defaultTimezone}
                onChange={(e) => {
                  setForm((f) => ({ ...f, defaultTimezone: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="flex items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => {
                  setForm((f) => ({ ...f, enabled: e.target.checked }))
                  setDirty(true)
                }}
              />
              <span className="text-sm text-white/80">enabled（停用后定时研究下拉里不显示）</span>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">
                默认语料来源（可选，须为已发布 CorpusSource；留空则不在定时研究自动预选）
              </div>
              <select
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.defaultCorpusSourceKey}
                onChange={(e) => {
                  setForm((f) => ({ ...f, defaultCorpusSourceKey: e.target.value }))
                  setDirty(true)
                }}
              >
                <option value="">（不绑定）</option>
                {corpusPublished.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name} ({c.key})
                  </option>
                ))}
              </select>
              {corpusPublished.length === 0 ? (
                <p className="text-[10px] text-amber-200/80">
                  当前没有已发布的语料来源；请先到「语料来源」页创建并发布一条 CorpusSource。
                </p>
              ) : null}
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">prompt（大段文本）</div>
              <textarea
                className="min-h-[220px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs leading-relaxed text-white outline-none focus:border-white/20"
                value={form.prompt}
                onChange={(e) => {
                  setForm((f) => ({ ...f, prompt: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
          </div>
          {dirty && <div className="mt-3 text-xs text-amber-200/80">有未保存修改。</div>}
          {selected && mode === 'browse' && (
            <div className="mt-3 text-[11px] text-white/45">
              origin={selected.origin} · createdAt={selected.createdAt} · updatedAt={selected.updatedAt}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
