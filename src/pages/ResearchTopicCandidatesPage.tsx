import { useEffect, useMemo, useState } from 'react'
import type { DraftStatus, ResearchTopicCandidateDraft } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { DRAFT_STATUSES_TOPIC, draftStatusLabelZh, draftStatusSelectLabel } from '../lib/draftStatusLabels'
import { researchTopicCandidateDraftRepo } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'

export function ResearchTopicCandidatesPage(props: { onBackToForge: () => void }) {
  const [items, setItems] = useLocalStorageJsonState<ResearchTopicCandidateDraft[]>(
    researchTopicCandidateDraftRepo.storageKey,
    [],
  )
  const normalizedItems = useMemo(
    () => researchTopicCandidateDraftRepo.normalizeList(items),
    [items],
  )

  useEffect(() => {
    try {
      const same =
        Array.isArray(items) &&
        items.length === normalizedItems.length &&
        items.every(
          (x: any, i: number) =>
            x?.id === normalizedItems[i]?.id && x?.updated_at === normalizedItems[i]?.updated_at,
        )
      if (!same) setItems(normalizedItems)
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedItems])

  const [editingId, setEditingId] = useState<string | null>(null)

  const editing = useMemo(() => {
    if (!editingId) return null
    return normalizedItems.find((x) => x.id === editingId) ?? null
  }, [editingId, normalizedItems])

  useEffect(() => {
    if (normalizedItems.length === 0) {
      setEditingId(null)
      return
    }
    if (editingId === null) {
      setEditingId(normalizedItems[0].id)
      return
    }
    if (!normalizedItems.some((x) => x.id === editingId)) {
      setEditingId(normalizedItems[0].id)
    }
  }, [normalizedItems, editingId])

  const modeDescription = useMemo(() => {
    if (normalizedItems.length === 0) {
      return '当前模式：空库（请在「定时研究」页对 run 手动生成选题候选）'
    }
    if (!editing) return '当前模式：正在同步编辑器…'
    return `当前模式：编辑「${editing.title || '(无标题)'}」`
  }, [normalizedItems.length, editing])

  const remove = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id))
    if (editingId === id) setEditingId(null)
  }

  const startEdit = (id: string) => setEditingId(id)

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="研究选题候选（ResearchTopicCandidateDraft）"
        storageKey={researchTopicCandidateDraftRepo.storageKey}
        totalCount={normalizedItems.length}
        modeDescription={modeDescription}
        hint={
          normalizedItems.length > 1 && editing
            ? `共 ${normalizedItems.length} 条；左侧点选切换。来源 job/run 只读展示。`
            : undefined
        }
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">研究选题候选</div>
          <div className="mt-1 text-sm text-white/60">
            由定时研究 run 手动写入本地；OpenClaw 为真源，此处为候选与摘录，可继续编辑标题与摘要。状态：待处理 /
            已采纳 / 已废弃（暂无正式「选题」库，本轮不升格）。
          </div>
        </div>
        <button
          type="button"
          onClick={props.onBackToForge}
          className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
        >
          返回锻造台
        </button>
      </header>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">选题列表</div>
          <div className="mt-3 space-y-2">
            {normalizedItems.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无选题候选。请到「定时研究」选中带 summary 的 run，点击「生成选题候选」。
              </div>
            )}
            {normalizedItems.map((it) => (
              <div
                key={it.id}
                className={[
                  'rounded-lg border p-3',
                  it.id === editingId ? 'border-cyan-400/35 bg-cyan-500/10' : 'border-white/10 bg-black/20',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(it.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-sm font-semibold">{it.title || '(无标题)'}</div>
                    <div className="mt-0.5 truncate text-xs text-white/50">
                      job {(it.source_job_id || '').slice(0, 8)}
                      {(it.source_job_id || '').length > 8 ? '…' : ''} · run {(it.source_run_id || '').slice(0, 8)}
                      {(it.source_run_id || '').length > 8 ? '…' : ''} · {draftStatusLabelZh(it.status)}（{it.status}）
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(it.id)}
                    className="shrink-0 rounded border border-white/10 px-2 py-1 text-xs text-white/70 hover:bg-white/10"
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">详情与编辑</div>
          <div className="mt-3">
            {!editing && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                请从左侧选择一条选题候选。
              </div>
            )}
            {editing && (
              <TopicEditor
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

function TopicEditor(props: {
  value: ResearchTopicCandidateDraft
  onChange: (next: ResearchTopicCandidateDraft) => void
}) {
  const v = props.value
  const set = (patch: Partial<ResearchTopicCandidateDraft>) => {
    props.onChange({
      ...v,
      ...patch,
      updated_at: new Date().toISOString(),
    })
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-xs text-white/65">
        <div className="font-semibold text-white/80">来源（只读）</div>
        <div className="mt-2 space-y-1 font-mono text-[11px]">
          <div>source_job_id: {v.source_job_id || '—'}</div>
          <div>source_job_name: {v.source_job_name || '—'}</div>
          <div>source_run_id: {v.source_run_id || '—'}</div>
          <div>source_run_at: {v.source_run_at || '—'}</div>
        </div>
        <div className="mt-2 text-white/50">source_excerpt（摘录）</div>
        <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-black/30 p-2 text-[11px] text-white/75">
          {v.source_excerpt || '—'}
        </pre>
        <div className="mt-2 text-white/50">raw_research_text（证据全文）</div>
        <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-black/30 p-2 text-[11px] text-white/70">
          {v.raw_research_text || '—'}
        </pre>
      </div>

      <label className="block space-y-1">
        <span className="text-xs text-white/60">title</span>
        <input
          value={v.title}
          onChange={(e) => set({ title: e.target.value })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs text-white/60">summary</span>
        <textarea
          value={v.summary}
          onChange={(e) => set({ summary: e.target.value })}
          rows={5}
          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs text-white/60">keywords（每行一个）</span>
        <textarea
          value={(v.keywords || []).join('\n')}
          onChange={(e) => {
            const keywords = e.target.value
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean)
            set({ keywords: keywords.length ? keywords : undefined })
          }}
          rows={3}
          className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        />
      </label>

      <label className="block flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center">
        <span className="text-xs text-white/60">status</span>
        <select
          value={v.status}
          onChange={(e) => set({ status: e.target.value as DraftStatus })}
          className="w-full max-w-xs rounded-md border border-white/10 bg-black/30 px-2 py-1 text-sm text-white outline-none sm:w-auto"
        >
          {v.status === 'promoted' && (
            <option value="promoted">{draftStatusSelectLabel('promoted')}（无正式库，可改回）</option>
          )}
          {DRAFT_STATUSES_TOPIC.map((s) => (
            <option key={s} value={s}>
              {draftStatusSelectLabel(s)}
            </option>
          ))}
        </select>
        <span className="text-[11px] text-white/45">
          选题候选仅本地治理；若曾出现 promoted 状态可改回「已采纳」继续编辑。
        </span>
      </label>

      <div className="text-[11px] text-white/40">id: {v.id}</div>
    </div>
  )
}
