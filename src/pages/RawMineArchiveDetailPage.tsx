import { useCallback, useEffect, useMemo, useState } from 'react'
import { RawMineArchiveCandidateActions } from '../components/RawMineArchiveCandidateActions'
import { ResearchRunContentPanel, type RunBodyView } from '../components/ResearchRunContentPanel'
import type { RawMineArchive, RawMineArchiveStatus } from '../domain/models'
import { getRawMineArchive, updateRawMineArchive } from '../services/research/client'

const STATUSES: RawMineArchiveStatus[] = ['raw', 'reviewed', 'used']

function statusLabel(s: string) {
  if (s === 'raw') return '原始'
  if (s === 'reviewed') return '已浏览'
  if (s === 'used') return '已使用'
  return s
}

export function RawMineArchiveDetailPage(props: {
  archiveId: string
  onBackToList: () => void
  onBackToForge: () => void
  onOpenResearchTopicCandidates?: () => void
  onOpenDimensionRefinement?: () => void
}) {
  const [archive, setArchive] = useState<RawMineArchive | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editStatus, setEditStatus] = useState<RawMineArchiveStatus>('raw')
  const [saving, setSaving] = useState(false)
  const [mdView, setMdView] = useState<RunBodyView>('render')
  const [metaTab, setMetaTab] = useState<'markdown' | 'json'>('markdown')

  const load = useCallback(async () => {
    const id = String(props.archiveId || '').trim()
    if (!id) {
      setErr('缺少档案 id')
      setArchive(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setErr('')
    const r = await getRawMineArchive(id)
    setLoading(false)
    if (!r.ok) {
      setArchive(null)
      setErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    const a = r.data.archive
    setArchive(a)
    setEditTitle(a.title)
    setEditStatus(a.status)
    setMdView('render')
    setMetaTab('markdown')
  }, [props.archiveId])

  useEffect(() => {
    void load()
  }, [load])

  const jsonPretty = useMemo(() => {
    if (!archive) return ''
    try {
      return JSON.stringify(archive.derivedJson ?? {}, null, 2)
    } catch {
      return '{}'
    }
  }, [archive])

  async function onSaveMeta() {
    if (!archive) return
    setSaving(true)
    setErr('')
    const r = await updateRawMineArchive(archive.id, {
      title: editTitle.trim() || archive.title,
      status: editStatus,
    })
    setSaving(false)
    if (!r.ok) {
      setErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    setArchive(r.data.archive)
  }

  return (
    <div className="flex min-h-0 flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-lg font-semibold">原矿档案 · 深读</div>
          <div className="mt-1 break-all font-mono text-[11px] text-white/45">{props.archiveId}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => props.onBackToList()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回原矿档案库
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

      {loading && <div className="text-sm text-white/60">加载中…</div>}
      {err && !loading && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{err}</div>}

      {archive && !loading && (
        <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="space-y-4 rounded-xl border border-white/10 bg-white/5 p-4 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto">
            <div>
              <div className="text-xs font-semibold text-white/55">标题</div>
              <input
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/25"
              />
            </div>
            <label className="block space-y-1">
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
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSaveMeta()}
              className="w-full rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-50"
            >
              {saving ? '保存中…' : '保存标题与状态'}
            </button>

            <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-xs text-white/65">
              <div>
                <span className="text-white/40">presetKey</span> {archive.presetKey}
              </div>
              <div className="mt-1 font-mono break-all">
                <span className="text-white/40">jobId</span> {archive.jobId}
              </div>
              <div className="mt-1 font-mono break-all">
                <span className="text-white/40">runId</span> {archive.runId}
              </div>
              {archive.source ? (
                <div className="mt-1 font-mono break-all">
                  <span className="text-white/40">source</span> {archive.source}
                </div>
              ) : null}
              {archive.rawFilePath ? (
                <div className="mt-1 font-mono break-all">
                  <span className="text-white/40">rawFilePath</span> {archive.rawFilePath}
                </div>
              ) : null}
              {archive.sessionKey ? (
                <div className="mt-1 font-mono break-all">
                  <span className="text-white/40">sessionKey</span> {archive.sessionKey}
                </div>
              ) : null}
            </div>

            <RawMineArchiveCandidateActions
              archive={archive}
              archiveKey={archive.id}
              onOpenResearchTopicCandidates={props.onOpenResearchTopicCandidates}
              onOpenDimensionRefinement={props.onOpenDimensionRefinement}
            />
          </div>

          <div className="flex min-h-0 flex-col gap-3 rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
              <button
                type="button"
                onClick={() => setMetaTab('markdown')}
                className={[
                  'rounded-md px-3 py-1.5 text-xs font-semibold',
                  metaTab === 'markdown' ? 'bg-cyan-500/25 text-cyan-100' : 'bg-white/5 text-white/70 hover:bg-white/10',
                ].join(' ')}
              >
                Markdown 正文
              </button>
              <button
                type="button"
                onClick={() => setMetaTab('json')}
                className={[
                  'rounded-md px-3 py-1.5 text-xs font-semibold',
                  metaTab === 'json' ? 'bg-cyan-500/25 text-cyan-100' : 'bg-white/5 text-white/70 hover:bg-white/10',
                ].join(' ')}
              >
                派生 JSON
              </button>
            </div>

            {metaTab === 'markdown' && (
              <div className="flex min-h-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setMdView('render')}
                    className={[
                      'rounded-md px-2.5 py-1 text-xs',
                      mdView === 'render' ? 'bg-cyan-500/20 text-cyan-100' : 'border border-white/10 text-white/65',
                    ].join(' ')}
                  >
                    Markdown 渲染
                  </button>
                  <button
                    type="button"
                    onClick={() => setMdView('raw')}
                    className={[
                      'rounded-md px-2.5 py-1 text-xs',
                      mdView === 'raw' ? 'bg-cyan-500/20 text-cyan-100' : 'border border-white/10 text-white/65',
                    ].join(' ')}
                  >
                    Raw Markdown
                  </button>
                </div>
                <div className="min-h-0 flex-1">
                  <ResearchRunContentPanel variant="page" view={mdView} markdown={archive.rawMarkdown || ''} />
                </div>
              </div>
            )}

            {metaTab === 'json' && (
              <pre className="max-h-[min(calc(100dvh-10rem),1200px)] min-h-[min(40dvh,480px)] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-4 font-mono text-[11px] leading-relaxed text-emerald-100/90">
                {jsonPretty}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
