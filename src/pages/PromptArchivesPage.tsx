import { useEffect, useMemo, useRef, useState } from 'react'
import type { PromptArchive } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  promptArchiveRepo,
  refinementDraftRepo,
  type RefinementDraftV1,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'

export function PromptArchivesPage(props: {
  onBackToForge: () => void
  onOpenDetail: (archiveId: string) => void
  onOpenRefinement: () => void
}) {
  const [items, setItems] = useLocalStorageJsonState<PromptArchive[]>(
    promptArchiveRepo.storageKey,
    [],
  )
  const [draft, setDraft] = useLocalStorageJsonState<RefinementDraftV1>(
    refinementDraftRepo.storageKey,
    { selectedArchiveIds: [] },
  )

  const [editingId, setEditingId] = useState<string | null>(null)
  const guardNewEditorIdRef = useRef<string | null>(null)
  const [titleQ, setTitleQ] = useState('')
  const [categoryQ, setCategoryQ] = useState('')
  const [tagQ, setTagQ] = useState('')

  const editing = useMemo(() => {
    if (!editingId) return null
    return items.find((x) => x.id === editingId) ?? null
  }, [editingId, items])

  useEffect(() => {
    const guard = guardNewEditorIdRef.current
    if (guard && editingId === guard && items.some((x) => x.id === guard)) {
      return
    }
    if (guard && (editingId !== guard || !items.some((x) => x.id === guard))) {
      guardNewEditorIdRef.current = null
    }
    if (items.length === 0) {
      setEditingId(null)
      return
    }
    if (editingId === null) {
      setEditingId(items[0].id)
      return
    }
    const exists = items.some((x) => x.id === editingId)
    if (!exists) setEditingId(items[0].id)
  }, [items, editingId])

  const modeDescription = useMemo(() => {
    if (items.length === 0) return '当前模式：新建（库为空，可点击「新建档案」）'
    if (!editing) return '当前模式：正在同步编辑器…'
    return `当前模式：编辑「${editing.title || '(无标题)'}」`
  }, [items.length, editing])

  const listHint =
    items.length > 1 && editing
      ? `提示：若过滤后列表变化，仍可在左侧点「编辑」切换（全库共 ${items.length} 条）。`
      : undefined

  const filtered = useMemo(() => {
    const t = titleQ.trim().toLowerCase()
    const c = categoryQ.trim().toLowerCase()
    const tg = tagQ.trim().toLowerCase()
    return items.filter((it) => {
      if (t && !(it.title || '').toLowerCase().includes(t)) return false
      if (c && !(it.category || '').toLowerCase().includes(c)) return false
      if (tg) {
        const tags = (it.tags || []).map((x) => x.toLowerCase())
        if (!tags.some((x) => x.includes(tg))) return false
      }
      return true
    })
  }, [items, titleQ, categoryQ, tagQ])

  const startCreate = () => {
    const created = promptArchiveRepo.createEmpty()
    guardNewEditorIdRef.current = created.id
    setItems((prev) => [created, ...prev])
    setEditingId(created.id)
  }

  const startEditArchive = (id: string) => {
    guardNewEditorIdRef.current = null
    setEditingId(id)
  }

  const remove = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id))
    if (editingId === id) setEditingId(null)
    setDraft((prev) => ({
      selectedArchiveIds: prev.selectedArchiveIds.filter((x) => x !== id),
    }))
  }

  const toggleRefinement = (id: string) => {
    setDraft((prev) => {
      const set = new Set(prev.selectedArchiveIds)
      if (set.has(id)) set.delete(id)
      else set.add(id)
      return { selectedArchiveIds: Array.from(set) }
    })
  }

  const selectedSet = useMemo(
    () => new Set(draft.selectedArchiveIds),
    [draft.selectedArchiveIds],
  )

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="Prompt 档案库（PromptArchive）"
        storageKey={promptArchiveRepo.storageKey}
        totalCount={items.length}
        modeDescription={modeDescription}
        hint={listHint}
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Prompt 档案库</div>
          <div className="mt-1 text-sm text-white/60">
            本地沉淀原始 Prompt；可进入详情做结构拆解，并参与单维提炼
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={props.onOpenRefinement}
            disabled={draft.selectedArchiveIds.length === 0}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            单维提炼台（已选 {draft.selectedArchiveIds.length}）
          </button>
          <button
            type="button"
            onClick={startCreate}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
          >
            新建档案
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">过滤</div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1">
            <span className="text-xs text-white/60">标题包含</span>
            <input
              value={titleQ}
              onChange={(e) => setTitleQ(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              placeholder="子串匹配"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-white/60">类别包含</span>
            <input
              value={categoryQ}
              onChange={(e) => setCategoryQ(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-white/60">标签包含</span>
            <input
              value={tagQ}
              onChange={(e) => setTagQ(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              placeholder="任一标签"
            />
          </label>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">档案列表</div>
          <div className="mt-3 space-y-2">
            {filtered.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                {items.length === 0
                  ? '暂无档案。点击「新建档案」。'
                  : '无匹配项，请调整过滤条件。'}
              </div>
            )}
            {filtered.map((it) => (
              <div
                key={it.id}
                className="rounded-lg border border-white/10 bg-black/20 p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <label className="flex min-w-0 cursor-pointer items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0"
                      checked={selectedSet.has(it.id)}
                      onChange={() => toggleRefinement(it.id)}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {it.title || '(无标题)'}
                      </div>
                      <div className="mt-0.5 text-xs text-white/55">
                        来源：{it.source || '—'} · 类别：{it.category || '—'} · 更新：
                        {it.updated_at.slice(0, 19).replace('T', ' ')}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-white/45">
                        标签：{(it.tags || []).join(', ') || '—'}
                      </div>
                    </div>
                  </label>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => props.onOpenDetail(it.id)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                    >
                      详情
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditArchive(it.id)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(it.id)}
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
          <div className="text-sm font-semibold">编辑器</div>
          <div className="mt-3">
            {!editing && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                选择一条档案编辑，或新建。
              </div>
            )}
            {editing && (
              <ArchiveEditor
                value={editing}
                onChange={(next) =>
                  setItems((prev) => prev.map((x) => (x.id === next.id ? next : x)))
                }
              />
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

function ArchiveEditor(props: {
  value: PromptArchive
  onChange: (next: PromptArchive) => void
}) {
  const v = props.value
  const set = (patch: Partial<PromptArchive>) => {
    props.onChange({
      ...v,
      ...patch,
      updated_at: new Date().toISOString(),
    })
  }

  return (
    <div className="space-y-4">
      <label className="block space-y-2">
        <div className="text-xs text-white/70">标题</div>
        <input
          value={v.title}
          onChange={(e) => set({ title: e.target.value })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>
      <label className="block space-y-2">
        <div className="text-xs text-white/70">来源</div>
        <input
          value={v.source}
          onChange={(e) => set({ source: e.target.value })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
          placeholder="如：对话导出 / 项目 A"
        />
      </label>
      <label className="block space-y-2">
        <div className="text-xs text-white/70">类别</div>
        <input
          value={v.category}
          onChange={(e) => set({ category: e.target.value })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>
      <label className="block space-y-2">
        <div className="text-xs text-white/70">标签（每行一个）</div>
        <textarea
          value={(v.tags || []).join('\n')}
          onChange={(e) =>
            set({
              tags: e.target.value
                .split('\n')
                .map((x) => x.trim())
                .filter(Boolean),
            })
          }
          rows={3}
          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>
      <label className="block space-y-2">
        <div className="text-xs text-white/70">原始 Prompt 全文（raw_text）</div>
        <textarea
          value={v.raw_text}
          onChange={(e) => set({ raw_text: e.target.value })}
          rows={10}
          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none font-mono text-xs"
        />
      </label>
      <label className="block space-y-2">
        <div className="text-xs text-white/70">备注（notes）</div>
        <textarea
          value={v.notes}
          onChange={(e) => set({ notes: e.target.value })}
          rows={3}
          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>
      <div className="text-xs text-white/50">
        id: {v.id} · created_at: {v.created_at} · updated_at: {v.updated_at}
      </div>
    </div>
  )
}
