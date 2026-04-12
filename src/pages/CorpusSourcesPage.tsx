import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import type { CorpusSource } from '../domain/corpusSource'
import {
  createCorpusSource,
  deleteCorpusSource,
  duplicateCorpusSource,
  listCorpusSources,
  updateCorpusSource,
} from '../services/research/client'

const STORAGE_HINT = 'server/data/corpusSources.json（自建；仅 kind=local_folder）'

type EditorMode = 'browse' | 'create'

function linesToGlobs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function globsToLines(arr: string[] | undefined): string {
  return (arr && arr.length ? arr : []).join('\n')
}

type FormShape = Omit<CorpusSource, 'id' | 'origin' | 'createdAt' | 'updatedAt' | 'includeGlobs' | 'excludeGlobs'> & {
  includeGlobsText: string
  excludeGlobsText: string
}

function emptyForm(): FormShape {
  return {
    key: '',
    name: '',
    description: '',
    kind: 'local_folder',
    rootPath: '',
    includeGlobsText: '**/*.md\n**/*.txt',
    excludeGlobsText: '',
    maxFiles: 80,
    status: 'draft',
    version: 1,
  }
}

function rowToForm(s: CorpusSource): FormShape {
  return {
    key: s.key,
    name: s.name,
    description: s.description || '',
    kind: 'local_folder',
    rootPath: s.rootPath,
    includeGlobsText: globsToLines(s.includeGlobs),
    excludeGlobsText: globsToLines(s.excludeGlobs),
    maxFiles: typeof s.maxFiles === 'number' && Number.isFinite(s.maxFiles) ? s.maxFiles : 80,
    status: s.status,
    version: s.version,
  }
}

export function CorpusSourcesPage(props: { onBackToForge: () => void; onOpenResearch?: () => void }) {
  const [items, setItems] = useState<CorpusSource[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [mode, setMode] = useState<EditorMode>('browse')
  const [form, setForm] = useState<FormShape>(emptyForm())
  const [dirty, setDirty] = useState(false)
  const guardCreateRef = useRef(false)

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listCorpusSources()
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
    if (row) setForm(rowToForm(row))
  }, [items, selectedKey, mode, dirty])

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步服务端 CorpusSource…'
    if (mode === 'create') return '当前模式：新建语料来源'
    if (!selected) return items.length ? '请选择左侧条目' : '库为空，可新建'
    return `当前模式：编辑「${selected.name || selected.key}」`
  }, [loading, mode, selected, items.length])

  function selectRow(s: CorpusSource) {
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(s.key)
    setForm(rowToForm(s))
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
    const r = await duplicateCorpusSource(selected.key)
    if (!r.ok) {
      setErr(`复制失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(`已复制为新语料来源（key=${r.data.corpusSource.key}）。`)
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(r.data.corpusSource.key)
    await load()
  }

  async function onSave() {
    setErr('')
    setNote('')
    const includeGlobs = linesToGlobs(form.includeGlobsText)
    const excludeGlobs = linesToGlobs(form.excludeGlobsText)
    if (mode === 'create') {
      const r = await createCorpusSource({
        key: form.key.trim(),
        name: form.name.trim(),
        description: String(form.description ?? '').trim(),
        kind: 'local_folder',
        rootPath: form.rootPath.trim(),
        includeGlobs: includeGlobs.length ? includeGlobs : undefined,
        excludeGlobs: excludeGlobs.length ? excludeGlobs : undefined,
        maxFiles: form.maxFiles,
        status: form.status,
        version: form.version,
      })
      if (!r.ok) {
        setErr(`保存失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setNote('已创建语料来源。')
      guardCreateRef.current = false
      setMode('browse')
      setSelectedKey(r.data.corpusSource.key)
      await load()
      return
    }
    if (!selectedKey) return
    const r = await updateCorpusSource(selectedKey, {
      name: form.name.trim(),
      description: String(form.description ?? '').trim(),
      rootPath: form.rootPath.trim(),
      includeGlobs: includeGlobs.length ? includeGlobs : [],
      excludeGlobs: excludeGlobs.length ? excludeGlobs : [],
      maxFiles: form.maxFiles,
      status: form.status,
      version: form.version,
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
      setForm(rowToForm(selected))
      setDirty(false)
    }
  }

  async function onDelete() {
    if (!selectedKey || mode === 'create') return
    if (!window.confirm('将删除该语料来源记录（不删除磁盘目录）。继续？')) return
    setErr('')
    setNote('')
    const r = await deleteCorpusSource(selectedKey)
    if (!r.ok) {
      setErr(`删除失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已删除。')
    setDirty(false)
    await load()
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="语料来源（CorpusSource）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 条`}
        modeDescription={modeDescription}
        hint="原矿供给来源资产：声明从哪个目录、按哪些 glob 读文件；不等于 prompt、不等于熔炼结果。仅已发布（published）可在查询接口与熔矿链路中使用。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">语料来源</div>
          <div className="mt-1 text-sm text-white/60">
            最小本地目录接入：rootPath 须为服务端可访问的已存在目录；保存时会规范为绝对路径。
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
            新建来源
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
            <div className="text-sm font-semibold">列表</div>
            <div className="text-xs text-white/50">{loading ? '加载中…' : `${items.length} 条`}</div>
          </div>
          <div className="mt-3 space-y-2">
            {items.length === 0 && !loading && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无数据。可点击「新建来源」添加 CorpusSource。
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
                        assetType="corpus_source"
                        objectKey={p.key}
                        version={p.version}
                        status={p.status}
                        density="compact"
                      />
                      <div className="mt-1 line-clamp-2 font-mono text-[10px] text-white/40">{p.rootPath}</div>
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-white/45">
                      <div>{p.kind}</div>
                      <div className={p.status === 'published' ? 'text-emerald-200/80' : 'text-amber-200/80'}>
                        {p.status}
                      </div>
                      <div>v{p.version}</div>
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
                onClick={() => void onDuplicateFromSelected()}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/80 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                复制为新来源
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
                onClick={() => void onDelete()}
                disabled={mode === 'create' || !selectedKey}
                className="rounded-md border border-red-400/25 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-100 hover:bg-red-500/15 disabled:opacity-40"
              >
                删除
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
                placeholder="例：my_notes_corpus"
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
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">rootPath（服务端目录，须已存在）</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-white outline-none focus:border-white/20"
                value={form.rootPath}
                onChange={(e) => {
                  setForm((f) => ({ ...f, rootPath: e.target.value }))
                  setDirty(true)
                }}
                placeholder="例：D:\notes 或 /home/me/corpus"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">includeGlobs（每行一条，相对 rootPath）</div>
              <textarea
                className="min-h-[72px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-white outline-none focus:border-white/20"
                value={form.includeGlobsText}
                onChange={(e) => {
                  setForm((f) => ({ ...f, includeGlobsText: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">excludeGlobs（可选，每行一条）</div>
              <textarea
                className="min-h-[56px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs text-white outline-none focus:border-white/20"
                value={form.excludeGlobsText}
                onChange={(e) => {
                  setForm((f) => ({ ...f, excludeGlobsText: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">maxFiles（遍历上限）</div>
              <input
                type="number"
                min={1}
                max={500}
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.maxFiles}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  setForm((f) => ({ ...f, maxFiles: Number.isFinite(n) ? n : f.maxFiles }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">version</div>
              <input
                type="number"
                min={1}
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.version}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  setForm((f) => ({ ...f, version: Number.isFinite(n) ? Math.max(1, Math.floor(n)) : f.version }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">status</div>
              <select
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                value={form.status}
                onChange={(e) => {
                  const v = e.target.value === 'published' ? 'published' : 'draft'
                  setForm((f) => ({ ...f, status: v }))
                  setDirty(true)
                }}
              >
                <option value="draft">draft</option>
                <option value="published">published</option>
              </select>
            </label>
          </div>
          {dirty && <div className="mt-3 text-xs text-amber-200/80">有未保存修改。</div>}
          {selected && mode === 'browse' && (
            <div className="mt-3 text-[11px] text-white/45">
              id={selected.id} · createdAt={selected.createdAt} · updatedAt={selected.updatedAt}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
