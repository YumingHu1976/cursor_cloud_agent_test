import { useEffect, useState } from 'react'
import { ResearchRunContentPanel, type RunBodyView } from '../components/ResearchRunContentPanel'
import { pickResearchRunBodyMarkdown } from '../lib/researchRunContentBody'
import {
  getResearchRunContent,
  listRuns,
  type ResearchRunContentPayload,
} from '../services/research/client'

export function researchRunDetailPath(jobId: string, runId: string) {
  return `/research/jobs/${encodeURIComponent(jobId)}/runs/${encodeURIComponent(runId)}`
}

export function parseResearchRunDetailFromPathname(
  pathname: string,
): { jobId: string; runId: string } | null {
  const p = String(pathname || '').replace(/\/+$/, '') || '/'
  const marker = '/research/jobs/'
  if (!p.startsWith(marker)) return null
  const rest = p.slice(marker.length)
  const idx = rest.indexOf('/runs/')
  if (idx < 0) return null
  const jobSeg = rest.slice(0, idx)
  const runSeg = rest.slice(idx + '/runs/'.length)
  if (!jobSeg || !runSeg || runSeg.includes('/')) return null
  try {
    const jobId = decodeURIComponent(jobSeg).trim()
    const runId = decodeURIComponent(runSeg).trim()
    if (!jobId || !runId) return null
    return { jobId, runId }
  } catch {
    return null
  }
}

export function ResearchRunDetailPage(props: {
  jobId: string
  runId: string
  onBackToJobs: () => void
}) {
  const [view, setView] = useState<RunBodyView>('render')
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<{ code: string; message: string } | null>(null)
  const [payload, setPayload] = useState<ResearchRunContentPayload | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setErr(null)
    setPayload(null)
    setView('render')
    void (async () => {
      // 优先走 runs 列表中的 outputText（OpenClaw run-log 已持久化），避免 /content 依赖 session TTL。
      // 新标签详情页：runs 可能很多，limit 太小会导致找不到当前 run，从而误走 /content（SESSION_MISSING）。
      const rr = await listRuns(props.jobId, 200)
      if (cancelled) return
      if (rr.ok) {
        const found = (rr.data.runs || []).find((x) => x && x.runId === props.runId) || null
        const txt = found && typeof found.outputText === 'string' ? found.outputText.trim() : ''
        if (txt) {
          setLoading(false)
          setPayload({
            ok: true,
            jobId: props.jobId,
            runId: props.runId,
            summary: typeof found?.summary === 'string' ? found.summary : '',
            content: txt,
            contentSource: 'runs.outputText',
            contentLength: txt.length,
          })
          return
        }
      }

      // fallback：旧链路（可能 SESSION_MISSING）
      const r = await getResearchRunContent(props.jobId, props.runId)
      if (cancelled) return
      setLoading(false)
      if (!r.ok) {
        setErr({ code: r.error.code, message: r.error.message })
        return
      }
      setPayload(r.data as ResearchRunContentPayload)
    })()
    return () => {
      cancelled = true
    }
  }, [props.jobId, props.runId])

  const markdown = pickResearchRunBodyMarkdown(payload)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-lg font-semibold">Run 正文详情</div>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-white/55">
            <span>
              <span className="text-white/40">jobId</span>{' '}
              <code className="break-all text-cyan-100/85">{props.jobId}</code>
            </span>
            <span>
              <span className="text-white/40">runId</span>{' '}
              <code className="break-all text-cyan-100/85">{props.runId}</code>
            </span>
          </div>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          onClick={props.onBackToJobs}
        >
          返回定时研究
        </button>
      </div>

      {loading && <div className="text-sm text-white/60">正在加载完整正文…</div>}
      {err && !loading && (
        <div className="rounded-lg border border-red-400/25 bg-red-500/10 p-3 text-sm text-red-200">
          {err.code}: {err.message}
        </div>
      )}

      {!loading && !err && (
        <>
          {typeof payload?.summary === 'string' && payload.summary.trim() ? (
            <div className="rounded-lg border border-white/10 bg-black/25 p-3 text-sm text-white/75">
              <div className="text-xs text-white/45">summary</div>
              <div className="mt-1 whitespace-pre-wrap break-words">{payload.summary}</div>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setView('render')}
              className={[
                'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                view === 'render'
                  ? 'bg-cyan-500/25 text-cyan-100'
                  : 'border border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
              ].join(' ')}
            >
              Markdown 渲染
            </button>
            <button
              type="button"
              onClick={() => setView('raw')}
              className={[
                'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                view === 'raw'
                  ? 'bg-cyan-500/25 text-cyan-100'
                  : 'border border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
              ].join(' ')}
            >
              Raw Markdown
            </button>
          </div>
          <ResearchRunContentPanel view={view} markdown={markdown} variant="page" />
        </>
      )}
    </div>
  )
}
