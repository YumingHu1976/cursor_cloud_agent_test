import { useCallback, useEffect, useMemo, useState } from 'react'
import { RawMineArchiveCandidateActions } from '../components/RawMineArchiveCandidateActions'
import type { RawMineArchive, RawMineArchiveListItem, RawMineArchiveStatus } from '../domain/models'
import { rawMineArchiveDetailPath } from '../lib/rawMineArchiveUrl'
import { getRawMineArchive, listRawMineArchives, updateRawMineArchive } from '../services/research/client'

const STATUSES: RawMineArchiveStatus[] = ['raw', 'reviewed', 'used']

function statusLabel(s: string) {
  if (s === 'raw') return '原始'
  if (s === 'reviewed') return '已浏览'
  if (s === 'used') return '已使用'
  return s
}

function absoluteDetailUrl(archiveId: string) {
  if (typeof window === 'undefined') return rawMineArchiveDetailPath(archiveId)
  return `${window.location.origin}${rawMineArchiveDetailPath(archiveId)}`
}

export function RawMineArchivesPage(props: {
  onBackToForge: () => void
  onOpenResearchTopicCandidates?: () => void
  onOpenDimensionRefinement?: () => void
  onOpenDetail: (archiveId: string) => void
}) {
  const [items, setItems] = useState<RawMineArchiveListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [selectedId, setSelectedId] = useState<string>('')
  const [detail, setDetail] = useState<RawMineArchive | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailErr, setDetailErr] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editStatus, setEditStatus] = useState<RawMineArchiveStatus>('raw')
  const [saving, setSaving] = useState(false)

  const refreshList = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listRawMineArchives()
    setLoading(false)
    if (!r.ok) {
      setErr(`${r.error.code}: ${r.error.message}`)
      setItems([])
      return
    }
    const list = r.data.items || []
    setItems(list)
    setErr('')
  }, [])

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  useEffect(() => {
    if (!items.length) {
      setSelectedId('')
      return
    }
    if (!selectedId || !items.some((x) => x.id === selectedId)) {
      setSelectedId(items[0].id)
    }
  }, [items, selectedId])

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null)
      return
    }
    setDetailLoading(true)
    setDetailErr('')
    const r = await getRawMineArchive(id)
    setDetailLoading(false)
    if (!r.ok) {
      setDetail(null)
      setDetailErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    const a = r.data.archive
    setDetail(a)
    setEditTitle(a.title)
    setEditStatus(a.status)
  }, [])

  useEffect(() => {
    void loadDetail(selectedId)
  }, [selectedId, loadDetail])

  async function onSaveMeta() {
    if (!detail) return
    setSaving(true)
    setDetailErr('')
    const r = await updateRawMineArchive(detail.id, {
      title: editTitle.trim() || detail.title,
      status: editStatus,
    })
    setSaving(false)
    if (!r.ok) {
      setDetailErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    setDetail(r.data.archive)
    await refreshList()
  }

  const jsonPreview = useMemo(() => {
    if (!detail) return ''
    try {
      const s = JSON.stringify(detail.derivedJson ?? {}, null, 2)
      return s.length > 2400 ? `${s.slice(0, 2400)}…` : s
    } catch {
      return '{}'
    }
  }, [detail])

  const mdPreview = useMemo(() => {
    const raw = String(detail?.rawMarkdown || '')
    if (!raw) return ''
    return raw.length > 1400 ? `${raw.slice(0, 1400)}…` : raw
  }, [detail])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-lg font-semibold">原矿档案库</div>
          <div className="mt-1 text-sm text-white/60">
            RawMineArchive：完整 run Markdown 本地真源 + 派生 JSON。长文请在「深读页」阅读（当前页仅快速预览）。
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void refreshList()}
            disabled={loading}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50"
          >
            刷新
          </button>
          <button
            type="button"
            onClick={() => props.onBackToForge()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
        </div>
      </div>

      {err && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{err}</div>}

      <section className="grid gap-4 lg:grid-cols-[minmax(0,34%)_minmax(0,66%)]">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold text-white/90">档案列表</div>
          <div className="mt-1 text-xs text-white/45">{loading ? '加载中…' : `${items.length} 条`}</div>
          <div className="mt-3 max-h-[min(72vh,780px)] space-y-2 overflow-y-auto">
            {!loading && items.length === 0 && (
              <div className="rounded-lg border border-dashed border-white/15 bg-black/20 p-4 text-sm text-white/55">
                暂无归档。请在「定时研究」页对某次 run 点击「归档为原矿」。
              </div>
            )}
            {items.map((it) => {
              const active = it.id === selectedId
              return (
                <div
                  key={it.id}
                  className={[
                    'rounded-lg border p-3 transition',
                    active ? 'border-cyan-400/35 bg-cyan-500/10' : 'border-white/10 bg-black/25',
                  ].join(' ')}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(it.id)}
                    className="w-full rounded-md text-left transition hover:bg-white/5"
                  >
                    <div className="text-sm font-semibold text-white/90 line-clamp-2">{it.title}</div>
                    <div className="mt-1 text-[11px] text-white/45">
                      {it.presetKey} · {it.status}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-white/50">
                      job {it.jobId.slice(0, 10)}… / run {it.runId.slice(0, 12)}…
                    </div>
                    {it.source || it.rawFilePath ? (
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-white/45">
                        {it.source ? (
                          <span className="rounded border border-white/10 bg-black/20 px-1.5 py-0.5">
                            <span className="text-white/35">source</span> {it.source}
                          </span>
                        ) : null}
                        {it.rawFilePath ? (
                          <span className="truncate font-mono text-white/40" title={it.rawFilePath}>
                            file: {String(it.rawFilePath).split('/').slice(-3).join('/')}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="mt-1 text-[10px] text-white/40">
                      {it.createdAt} → {it.updatedAt}
                    </div>
                  </button>
                  <div className="mt-2 flex flex-wrap gap-2 border-t border-white/10 pt-2">
                    <button
                      type="button"
                      onClick={() => props.onOpenDetail(it.id)}
                      className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-2 py-1 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-500/25"
                    >
                      打开深读页
                    </button>
                    <a
                      href={absoluteDetailUrl(it.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white/80 hover:bg-white/10"
                    >
                      新标签深读
                    </a>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="min-h-0 rounded-xl border border-white/10 bg-white/5 p-4">
          {!selectedId && <div className="text-sm text-white/55">请选择左侧一条档案。</div>}
          {selectedId && detailLoading && <div className="text-sm text-white/60">加载详情…</div>}
          {detailErr && <div className="text-sm text-red-300">{detailErr}</div>}
          {detail && !detailLoading && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">详情（侧栏）</div>
                  <div className="mt-1 break-all font-mono text-[11px] text-white/50">{detail.id}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => props.onOpenDetail(detail.id)}
                    className="rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                  >
                    打开深读页
                  </button>
                  <a
                    href={absoluteDetailUrl(detail.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/90 hover:bg-white/15"
                  >
                    新标签深读
                  </a>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-xs text-white/55">标题</span>
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/25"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-white/55">状态</span>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as RawMineArchiveStatus)}
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/25"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusLabel(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void onSaveMeta()}
                    className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {saving ? '保存中…' : '保存标题与状态'}
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-xs text-white/65">
                <div>
                  <span className="text-white/40">presetKey</span> {detail.presetKey}
                </div>
                <div className="mt-1 font-mono break-all">
                  <span className="text-white/40">jobId</span> {detail.jobId}
                </div>
                <div className="mt-1 font-mono break-all">
                  <span className="text-white/40">runId</span> {detail.runId}
                </div>
                {detail.source ? (
                  <div className="mt-1 font-mono break-all">
                    <span className="text-white/40">source</span> {detail.source}
                  </div>
                ) : null}
                {detail.rawFilePath ? (
                  <div className="mt-1 font-mono break-all">
                    <span className="text-white/40">rawFilePath</span> {detail.rawFilePath}
                  </div>
                ) : null}
                {detail.sessionKey ? (
                  <div className="mt-1 font-mono break-all">
                    <span className="text-white/40">sessionKey</span> {detail.sessionKey}
                  </div>
                ) : null}
              </div>

              <RawMineArchiveCandidateActions
                archive={detail}
                archiveKey={detail.id}
                onOpenResearchTopicCandidates={props.onOpenResearchTopicCandidates}
                onOpenDimensionRefinement={props.onOpenDimensionRefinement}
              />

              <div className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-3">
                <div className="text-xs font-semibold text-amber-100/90">Markdown 快速预览（非主阅读）</div>
                <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-white/55">
                  {mdPreview || '（空）'}
                </pre>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                <div className="text-xs font-semibold text-white/80">派生 JSON 预览（截断）</div>
                <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-emerald-100/80">
                  {jsonPreview || '{}'}
                </pre>
                <p className="mt-2 text-[10px] text-white/40">完整 JSON 请在深读页查看。</p>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
