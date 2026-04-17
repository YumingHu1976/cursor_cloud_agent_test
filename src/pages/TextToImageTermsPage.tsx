import { useEffect, useMemo, useRef, useState } from 'react'
import type { PromptDimensionTerm, TextToImagePromptDimension } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { promptDimensionTermRepo, TEXT_TO_IMAGE_DIMENSIONS, normalizePromptTermName, promptTermScore } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { textToImageDimensionLabel } from '../services/textToImage/dimensions'

type ViewMode = 'tree' | 'kanban'

export function TextToImageTermsPage(props: { onBackToForge: () => void }) {
  const [items, setItems] = useLocalStorageJsonState<PromptDimensionTerm[]>(
    promptDimensionTermRepo.storageKey,
    [],
  )
  const normalizedItems = useMemo(() => promptDimensionTermRepo.normalizeList(items), [items])

  useEffect(() => {
    try {
      const same =
        Array.isArray(items) &&
        items.length === normalizedItems.length &&
        items.every((x: any, i: number) => x?.id === normalizedItems[i]?.id && x?.updated_at === normalizedItems[i]?.updated_at)
      if (!same) setItems(normalizedItems)
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedItems])

  const [dimension, setDimension] = useState<TextToImagePromptDimension | 'all'>('all')
  const [q, setQ] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>('tree')

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return normalizedItems
      .filter((t) => (dimension === 'all' ? true : t.dimension === dimension))
      .filter((t) => (qq ? t.name.toLowerCase().includes(qq) : true))
      .sort(
        (a, b) =>
          (b.active ? 1 : 0) - (a.active ? 1 : 0) ||
          (promptTermScore(b.weight, b.usage_count) - promptTermScore(a.weight, a.usage_count)) ||
          a.name.localeCompare(b.name),
      )
  }, [normalizedItems, dimension, q])

  const [editingId, setEditingId] = useState<string | null>(null)
  const guardNewEditorIdRef = useRef<string | null>(null)

  const editing = useMemo(() => {
    if (!editingId) return null
    return normalizedItems.find((x) => x.id === editingId) ?? null
  }, [editingId, normalizedItems])

  useEffect(() => {
    const guard = guardNewEditorIdRef.current
    if (guard && editingId === guard && normalizedItems.some((x) => x.id === guard)) return
    if (guard && (editingId !== guard || !normalizedItems.some((x) => x.id === guard))) {
      guardNewEditorIdRef.current = null
    }
    if (normalizedItems.length === 0) {
      setEditingId(null)
      return
    }
    if (editingId === null) setEditingId(normalizedItems[0].id)
    else if (!normalizedItems.some((x) => x.id === editingId)) setEditingId(normalizedItems[0].id)
  }, [normalizedItems, editingId])

  const startCreate = () => {
    const dim = dimension === 'all' ? 'subject' : dimension
    const created = promptDimensionTermRepo.createEmpty(dim)
    guardNewEditorIdRef.current = created.id
    setItems((prev) => [created, ...prev])
    setEditingId(created.id)
  }

  const remove = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id))
    if (editingId === id) setEditingId(null)
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="文生图提示词库（prompt.dimension.term）"
        storageKey={promptDimensionTermRepo.storageKey}
        totalCount={normalizedItems.length}
        modeDescription={`当前模式：${viewMode === 'tree' ? 'tree（列表+表单）' : 'kanban（卡片）'}`}
        hint="维度固定为 7 类；同维度 + name 应在入库流程中保持唯一。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">提示词库管理</div>
          <div className="mt-1 text-sm text-white/60">
            维度化提示词库（7 维）：筛选、启停、权重、使用次数、来源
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
            onClick={startCreate}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
          >
            新建提示词
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dimension}
            onChange={(e) => setDimension(e.target.value as any)}
            className="rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
          >
            <option value="all">全部维度</option>
            {TEXT_TO_IMAGE_DIMENSIONS.map((d) => (
              <option key={d} value={d}>
                {textToImageDimensionLabel(d)}
              </option>
            ))}
          </select>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索 name…"
            className="min-w-[220px] flex-1 rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
          />
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={[
                'rounded-md border px-2.5 py-1',
                viewMode === 'tree'
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
              ].join(' ')}
            >
              tree
            </button>
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={[
                'rounded-md border px-2.5 py-1',
                viewMode === 'kanban'
                  ? 'border-white/20 bg-white/10 text-white'
                  : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
              ].join(' ')}
            >
              kanban
            </button>
          </div>
        </div>
      </section>

      {viewMode === 'kanban' && (
        <section className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setEditingId(t.id)}
              className="rounded-xl border border-white/10 bg-black/20 p-4 text-left hover:border-white/20"
              title="点击进入编辑"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">
                    {t.name || '(空)'}
                  </div>
                  <div className="mt-1 truncate text-xs text-white/60">
                    {textToImageDimensionLabel(t.dimension)}
                  </div>
                </div>
                <div className="shrink-0 text-[11px] text-white/55">
                  {t.active ? '启用' : '停用'}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-[11px] text-white/60">
                <div>权重：{t.weight}</div>
                <div>使用：{t.usage_count}</div>
                <div className="truncate">来源：{t.source}</div>
              </div>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-white/10 bg-black/20 p-6 text-sm text-white/60 md:col-span-2 lg:col-span-3">
              没有匹配的提示词。你可以点击“新建提示词”添加。
            </div>
          )}
        </section>
      )}

      {viewMode === 'tree' && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-sm font-semibold">列表（tree）</div>
            <div className="mt-3 space-y-2">
              {filtered.length === 0 && (
                <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                  没有匹配的提示词。你可以点击“新建提示词”添加。
                </div>
              )}
              {filtered.map((t) => (
                <div key={t.id} className="rounded-lg border border-white/10 bg-black/20 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{t.name || '(空)'}</div>
                      <div className="mt-0.5 truncate text-xs text-white/60">
                        {textToImageDimensionLabel(t.dimension)} · weight {t.weight} · usage {t.usage_count} · {t.active ? 'active' : 'inactive'} · {t.source}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setEditingId(t.id)}
                        className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(t.id)}
                        className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-sm font-semibold">表单（form）</div>
            <div className="mt-3">
              {!editing && (
                <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                  请选择一条提示词进行编辑，或新建一条提示词。
                </div>
              )}
              {editing && (
                <TermEditor
                  value={editing}
                  onChange={(next) => setItems((prev) => prev.map((x) => (x.id === next.id ? next : x)))}
                />
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

function TermEditor(props: { value: PromptDimensionTerm; onChange: (next: PromptDimensionTerm) => void }) {
  const v = props.value
  const set = (patch: Partial<PromptDimensionTerm>) => {
    props.onChange({ ...v, ...patch, updated_at: new Date().toISOString() })
  }

  return (
    <div className="space-y-4">
      <label className="block space-y-2">
        <div className="text-xs text-white/70">维度（dimension）</div>
        <select
          value={v.dimension}
          onChange={(e) => set({ dimension: e.target.value as any })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        >
          {TEXT_TO_IMAGE_DIMENSIONS.map((d) => (
            <option key={d} value={d}>
              {textToImageDimensionLabel(d)}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-2">
        <div className="text-xs text-white/70">内容（name）</div>
        <input
          value={v.name}
          onChange={(e) => set({ name: normalizePromptTermName(e.target.value) })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
          placeholder="例如：cinematic style / low angle shot / masterpiece"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-2">
          <div className="text-xs text-white/70">权重（weight）</div>
          <input
            value={String(v.weight)}
            onChange={(e) => set({ weight: Number(e.target.value) })}
            className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            inputMode="decimal"
          />
        </label>

        <label className="block space-y-2">
          <div className="text-xs text-white/70">使用次数（usage_count）</div>
          <input
            value={String(v.usage_count)}
            onChange={(e) => set({ usage_count: Number(e.target.value) })}
            className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            inputMode="numeric"
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-2">
          <div className="text-xs text-white/70">来源（source）</div>
          <select
            value={v.source}
            onChange={(e) => set({ source: e.target.value as any })}
            className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
          >
            <option value="manual">manual</option>
            <option value="ai_split">ai_split</option>
            <option value="ai_generate">ai_generate</option>
            <option value="ai_enhance">ai_enhance</option>
          </select>
        </label>

        <label className="flex items-center justify-between gap-3 rounded-md border border-white/10 bg-black/20 px-3 py-2">
          <div className="text-xs text-white/70">启用（active）</div>
          <input
            type="checkbox"
            checked={!!v.active}
            onChange={(e) => set({ active: e.target.checked })}
            className="h-4 w-4"
          />
        </label>
      </div>

      <div className="text-xs text-white/50">
        id: {v.id} · created_at: {v.created_at} · updated_at: {v.updated_at}
      </div>
    </div>
  )
}

