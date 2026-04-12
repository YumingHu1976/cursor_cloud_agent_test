import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  CONTENT_DIMENSION_KEYS,
  type ContentDimensionItem,
  type ContentDimensionKey,
  type ContentDimensionSchema,
} from '../domain/contentDimensionSchema'
import {
  createContentDimensionSchema,
  deleteContentDimensionSchema,
  duplicateContentDimensionSchema,
  listContentDimensionSchemas,
  updateContentDimensionSchema,
} from '../services/research/client'

const STORAGE_HINT = 'server/data/contentDimensionSchemas.json（自建）+ builtinContentDimensionSchemas.mjs（内置）'

type EditorMode = 'browse' | 'create'

function linesToArray(s: string) {
  return s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
}

function emptyForm(): Omit<ContentDimensionSchema, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: '',
    name: '',
    description: '',
    domain: 'content_analysis',
    status: 'draft',
    version: 1,
    items: [
      {
        key: 'core_premise',
        label: '',
        description: '',
        guidingQuestions: [],
        isRequired: false,
        sortOrder: 0,
      },
    ],
  }
}

function schemaToForm(s: ContentDimensionSchema): Omit<ContentDimensionSchema, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: s.key,
    name: s.name,
    description: s.description || '',
    domain: 'content_analysis',
    status: s.status,
    version: s.version,
    items: (s.items || []).map((it) => ({ ...it, guidingQuestions: [...(it.guidingQuestions || [])] })),
  }
}

function nextAvailableDimensionKey(items: ContentDimensionItem[]): ContentDimensionKey {
  const used = new Set(items.map((i) => i.key))
  for (const k of CONTENT_DIMENSION_KEYS) {
    if (!used.has(k)) return k
  }
  return 'core_premise'
}

export function ContentDimensionSchemasPage(props: {
  onBackToForge: () => void
  onOpenResearch?: () => void
}) {
  const [items, setItems] = useState<ContentDimensionSchema[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [mode, setMode] = useState<EditorMode>('browse')
  const [form, setForm] = useState(emptyForm())
  const [dirty, setDirty] = useState(false)
  const guardCreateRef = useRef(false)

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listContentDimensionSchemas()
    setLoading(false)
    if (!r.ok) {
      setItems([])
      setErr(`加载失败：${r.error.code}: ${r.error.message}`)
      return
    }
    const list = r.data.items || []
    setItems(list)
    if (guardCreateRef.current) return
    if (list.length === 0) {
      setSelectedKey('')
      setForm(emptyForm())
      setDirty(false)
      return
    }
    setSelectedKey((cur) => {
      const exists = cur && list.some((x) => x.key === cur)
      return exists ? cur : list[0].key
    })
    setDirty(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (mode === 'create' || dirty) return
    const row = items.find((x) => x.key === selectedKey)
    if (row) {
      setForm(schemaToForm(row))
    }
  }, [items, selectedKey, mode, dirty])

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步服务端内容维度 schema…'
    if (mode === 'create') return '当前模式：新建 schema'
    if (!selected) return items.length ? '请选择左侧 schema' : '库为空，可新建'
    return `当前模式：编辑「${selected.name || selected.key}」`
  }, [loading, mode, selected, items.length])

  function selectRow(s: ContentDimensionSchema) {
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(s.key)
    setForm(schemaToForm(s))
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

  async function onDuplicateFromSelected() {
    if (!selected) return
    setErr('')
    setNote('')
    const r = await duplicateContentDimensionSchema(selected.key)
    if (!r.ok) {
      setErr(`复制失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(`已复制为新 schema（key=${r.data.schema.key}）。`)
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(r.data.schema.key)
    await load()
  }

  function updateItem(index: number, patch: Partial<ContentDimensionItem>) {
    setForm((f) => {
      const items = [...f.items]
      const prev = items[index]
      if (!prev) return f
      items[index] = { ...prev, ...patch }
      return { ...f, items }
    })
    setDirty(true)
  }

  function addItem() {
    setForm((f) => {
      const k = nextAvailableDimensionKey(f.items)
      const maxOrder = f.items.reduce((m, it) => Math.max(m, it.sortOrder), -1)
      return {
        ...f,
        items: [
          ...f.items,
          {
            key: k,
            label: '',
            description: '',
            guidingQuestions: [],
            isRequired: false,
            sortOrder: maxOrder + 1,
          },
        ],
      }
    })
    setDirty(true)
  }

  function removeItem(index: number) {
    setForm((f) => {
      if (f.items.length <= 1) return f
      const items = f.items.filter((_, i) => i !== index)
      return { ...f, items }
    })
    setDirty(true)
  }

  async function onSave() {
    setErr('')
    setNote('')
    const itemsNorm = form.items.map((it, i) => ({
      ...it,
      label: it.label.trim(),
      description: it.description.trim(),
      guidingQuestions: (it.guidingQuestions || []).map((x) => String(x).trim()).filter(Boolean),
      sortOrder: Number.isFinite(Number(it.sortOrder)) ? Math.floor(Number(it.sortOrder)) : i,
    }))
    for (const it of itemsNorm) {
      if (!it.label) {
        setErr('每个维度须填写 label。')
        return
      }
      if (!it.description) {
        setErr('每个维度须填写 description。')
        return
      }
      if (it.guidingQuestions.length === 0) {
        setErr('每个维度至少一条 guidingQuestions（可用多行文本）。')
        return
      }
    }
    const keys = new Set(itemsNorm.map((x) => x.key))
    if (keys.size !== itemsNorm.length) {
      setErr('items 内 dimension key 不能重复。')
      return
    }

    if (mode === 'create') {
      const r = await createContentDimensionSchema({
        ...form,
        key: form.key.trim(),
        name: form.name.trim(),
        description: String(form.description ?? '').trim(),
        domain: 'content_analysis',
        items: itemsNorm,
        version: form.version,
        status: form.status,
      })
      if (!r.ok) {
        setErr(`保存失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setNote('已创建自建 schema。')
      guardCreateRef.current = false
      setMode('browse')
      setSelectedKey(r.data.schema.key)
      await load()
      return
    }
    if (!selectedKey) return
    const r = await updateContentDimensionSchema(selectedKey, {
      name: form.name.trim(),
      description: String(form.description ?? '').trim(),
      items: itemsNorm,
      version: form.version,
      status: form.status,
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
      setForm(schemaToForm(selected))
      setDirty(false)
    }
  }

  async function onDelete() {
    if (!selectedKey || mode === 'create') return
    const row = items.find((x) => x.key === selectedKey)
    if (row?.origin === 'builtin') {
      setErr('内置 schema 不可删除，请使用「复制为新建」后编辑副本。')
      return
    }
    if (!window.confirm('将删除该自建内容维度 schema。继续？')) return
    setErr('')
    setNote('')
    const r = await deleteContentDimensionSchema(selectedKey)
    if (!r.ok) {
      setErr(`删除失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已删除。')
    setDirty(false)
    await load()
  }

  const builtinReadOnly = mode === 'browse' && selected?.origin === 'builtin'

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="内容维度 Schema（ContentDimensionSchema）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 套（含内置 + 自建）`}
        modeDescription={modeDescription}
        hint="定义内容向熔炼优先扫描的分析角度；不是 Prompt，也不是结论本身。仅已发布（published）可在定时研究熔炼步骤选用。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">内容维度 Schema</div>
          <div className="mt-1 text-sm text-white/60">
            管理「内容层分析坐标系」：维度、必看标记、引导问题；与熔炼 Prompt 配合使用。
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
            新建 schema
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
            <div className="text-sm font-semibold">Schema 列表</div>
            <div className="text-xs text-white/50">{loading ? '加载中…' : `${items.length} 套`}</div>
          </div>
          <div className="mt-3 space-y-2">
            {items.length === 0 && !loading && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无数据。可点击「新建 schema」。
              </div>
            )}
            {items.map((s) => {
              const active = s.key === selectedKey && mode === 'browse'
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => selectRow(s)}
                  className={[
                    'w-full rounded-lg border p-3 text-left transition',
                    active ? 'border-white/20 bg-white/10' : 'border-white/10 bg-black/20 hover:bg-black/30',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{s.name || s.key}</div>
                      <AssetIdentityMeta
                        assetType="content_dimension_schema"
                        objectKey={s.key}
                        version={s.version}
                        status={s.status}
                        density="compact"
                      />
                      <div className="mt-1 text-[11px] text-white/45">{s.items?.length ?? 0} 维 · {s.domain}</div>
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-white/45">
                      <div>{s.origin === 'builtin' ? '内置' : '自建'}</div>
                      <div className="mt-1 max-w-[7rem] truncate" title={s.updatedAt}>
                        {s.updatedAt?.slice(0, 10) || '—'}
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
                disabled={!selected}
                onClick={() => void onDuplicateFromSelected()}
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
                disabled={loading || builtinReadOnly || (mode === 'browse' && !selectedKey)}
                className="rounded-md bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => void onDelete()}
                disabled={mode === 'create' || !selectedKey || builtinReadOnly}
                className="rounded-md border border-red-400/25 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-100 hover:bg-red-500/15 disabled:opacity-40"
              >
                删除自建
              </button>
            </div>
          </div>

          {mode === 'create' && (
            <p className="mt-2 text-xs text-amber-100/80">新建模式：填写唯一 key 后保存；key 保存后不可改。</p>
          )}
          {builtinReadOnly && (
            <p className="mt-2 text-xs text-cyan-100/80">
              内置 schema 只读；请用「复制为新建」生成可编辑副本（新 key，version=1，状态 draft）。
            </p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">key</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.key}
                readOnly={mode !== 'create'}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, key: e.target.value }))
                  setDirty(true)
                }}
                placeholder="例：my_content_dims_v1"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">name</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.name}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">description</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.description}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, description: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">status</div>
              <select
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.status}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, status: e.target.value as 'draft' | 'published' }))
                  setDirty(true)
                }}
              >
                <option value="draft">draft</option>
                <option value="published">published</option>
              </select>
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">version（整数）</div>
              <input
                type="number"
                min={1}
                step={1}
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.version}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  setForm((f) => ({ ...f, version: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1 }))
                  setDirty(true)
                }}
              />
            </label>
            <div className="text-xs text-white/50 sm:col-span-2">domain 固定为 content_analysis（不可改）。</div>
          </div>

          <div className="mt-6 border-t border-white/10 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">维度 items</div>
              <button
                type="button"
                disabled={builtinReadOnly || form.items.length >= CONTENT_DIMENSION_KEYS.length}
                onClick={addItem}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-white/80 hover:bg-white/10 disabled:opacity-40"
              >
                添加维度
              </button>
            </div>
            <div className="mt-3 space-y-4">
              {form.items.map((it, idx) => (
                <div key={`${it.key}-${idx}`} className="rounded-lg border border-white/10 bg-black/25 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold text-white/70">维度 #{idx + 1}</div>
                    <button
                      type="button"
                      disabled={builtinReadOnly || form.items.length <= 1}
                      onClick={() => removeItem(idx)}
                      className="rounded border border-white/10 px-2 py-0.5 text-[10px] text-white/60 hover:bg-white/5 disabled:opacity-30"
                    >
                      删除此行
                    </button>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="space-y-1">
                      <div className="text-[10px] text-white/55">dimension key</div>
                      <select
                        className="w-full rounded-md border border-white/10 bg-black/35 px-2 py-1.5 text-xs text-white outline-none disabled:opacity-60"
                        value={it.key}
                        disabled={builtinReadOnly}
                        onChange={(e) => {
                          const nk = e.target.value as ContentDimensionKey
                          updateItem(idx, { key: nk })
                        }}
                      >
                        {CONTENT_DIMENSION_KEYS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <div className="text-[10px] text-white/55">sortOrder</div>
                      <input
                        type="number"
                        step={1}
                        className="w-full rounded-md border border-white/10 bg-black/35 px-2 py-1.5 text-xs text-white outline-none disabled:opacity-60"
                        value={it.sortOrder}
                        disabled={builtinReadOnly}
                        onChange={(e) => {
                          const n = Number(e.target.value)
                          updateItem(idx, { sortOrder: Number.isFinite(n) ? Math.floor(n) : 0 })
                        }}
                      />
                    </label>
                    <label className="flex items-center gap-2 sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={it.isRequired}
                        disabled={builtinReadOnly}
                        onChange={(e) => updateItem(idx, { isRequired: e.target.checked })}
                      />
                      <span className="text-xs text-white/70">必关注（isRequired）</span>
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <div className="text-[10px] text-white/55">label</div>
                      <input
                        className="w-full rounded-md border border-white/10 bg-black/35 px-2 py-1.5 text-xs text-white outline-none disabled:opacity-60"
                        value={it.label}
                        disabled={builtinReadOnly}
                        onChange={(e) => updateItem(idx, { label: e.target.value })}
                      />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <div className="text-[10px] text-white/55">description</div>
                      <textarea
                        className="min-h-[56px] w-full rounded-md border border-white/10 bg-black/35 px-2 py-1.5 text-xs text-white outline-none disabled:opacity-60"
                        value={it.description}
                        disabled={builtinReadOnly}
                        onChange={(e) => updateItem(idx, { description: e.target.value })}
                      />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <div className="text-[10px] text-white/55">guidingQuestions（每行一条）</div>
                      <textarea
                        className="min-h-[72px] w-full rounded-md border border-white/10 bg-black/35 px-2 py-1.5 font-mono text-[11px] text-white outline-none disabled:opacity-60"
                        value={(it.guidingQuestions || []).join('\n')}
                        disabled={builtinReadOnly}
                        onChange={(e) => updateItem(idx, { guidingQuestions: linesToArray(e.target.value) })}
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {dirty && !builtinReadOnly && <div className="mt-3 text-xs text-amber-200/80">有未保存修改。</div>}
          {selected && mode === 'browse' && (
            <div className="mt-3 text-[11px] text-white/45">
              origin={selected.origin} · id={selected.id} · createdAt={selected.createdAt} · updatedAt={selected.updatedAt}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
