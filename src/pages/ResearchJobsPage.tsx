import { useEffect, useMemo, useState } from 'react'
import {
  createJob,
  cronStatus,
  deleteJob,
  listJobs,
  listRuns,
  patchJob,
  runJob,
  type ResearchJob,
  type ResearchRunItem,
} from '../services/research/client'

function mapAdminRunRow(x: unknown): ResearchRunItem {
  const r = x && typeof x === 'object' ? (x as Record<string, unknown>) : {}
  const id = String(r.id ?? r.runId ?? r.run_id ?? '').trim()
  const started =
    typeof r.startedAt === 'string'
      ? r.startedAt
      : typeof r.started_at === 'string'
        ? r.started_at
        : null
  const finished =
    typeof r.finishedAt === 'string'
      ? r.finishedAt
      : typeof r.finished_at === 'string'
        ? r.finished_at
        : null
  const dur =
    typeof r.durationMs === 'number'
      ? r.durationMs
      : typeof r.duration_ms === 'number'
        ? r.duration_ms
        : null
  const summary = typeof r.summary === 'string' ? r.summary : ''
  return {
    runId: id,
    status: String(r.status ?? '').trim(),
    startedAt: started,
    finishedAt: finished,
    durationMs: dur,
    summary,
  }
}

export function ResearchJobsPage(props: { onBackToForge: () => void }) {
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState<ResearchJob[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const selected = useMemo(
    () => items.find((x) => x.id === selectedId) || null,
    [items, selectedId],
  )

  const [runsLoading, setRunsLoading] = useState(false)
  const [runs, setRuns] = useState<ResearchRunItem[]>([])
  const [runsNote, setRunsNote] = useState<string>('')

  const latestRunFromList = useMemo(() => {
    const row = runs[0]
    if (!row || !row.runId) return null
    return {
      lastRunId: row.runId,
      lastRunAt: row.startedAt || '-',
      lastRunStatus: row.status || '-',
    }
  }, [runs])

  const [err, setErr] = useState<string>('')
  const [note, setNote] = useState<string>('')

  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('AI 产品与战略研究（按小时）')
  const [scheduleType, setScheduleType] = useState<'cron' | 'every' | 'at'>('cron')
  const [scheduleValue, setScheduleValue] = useState('0 * * * *')
  const [timezone, setTimezone] = useState('Asia/Shanghai')

  async function refresh() {
    setLoading(true)
    setErr('')
    setNote('')
    try {
      const r = await listJobs()
      if (!r.ok) {
        setErr(`刷新任务列表失败：${r.error.code}: ${r.error.message}`)
        setItems([])
        return
      }
      setErr('')
      setItems(r.data.items || [])
      const first = r.data.items?.[0]?.id || ''
      setSelectedId((cur) => cur || first)
    } finally {
      setLoading(false)
    }
  }

  async function onCronStatus() {
    setErr('')
    setNote('')
    const r = await cronStatus()
    if (!r.ok) return setErr(`Cron 状态失败：${r.error.code}: ${r.error.message}`)
    setErr('')
    const d = r.data as Record<string, unknown> | null
    const line =
      d && typeof d.preview === 'string'
        ? d.preview
        : d && typeof d === 'object'
          ? JSON.stringify(d).slice(0, 500)
          : String(d ?? '')
    setNote(`cron status: ${line || '(empty)'}`)
  }

  async function refreshRuns(jobId: string) {
    if (!jobId) return
    setRunsLoading(true)
    setRuns([])
    setRunsNote('')
    try {
      const r = await listRuns(jobId, 10)
      if (!r.ok) {
        setErr(`刷新 runs 失败：${r.error.code}: ${r.error.message}`)
        setRunsNote('')
        return
      }
      setErr('')
      const raw = (r.data as { runs?: unknown[] })?.runs
      const arr = Array.isArray(raw) ? raw : []
      setRuns(arr.map((row) => mapAdminRunRow(row)))
      setRunsNote('')
    } finally {
      setRunsLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  useEffect(() => {
    if (selectedId) refreshRuns(selectedId)
  }, [selectedId])

  async function onCreate() {
    setErr('')
    setNote('')
    const r = await createJob({ name, scheduleType, scheduleValue, timezone })
    if (!r.ok) return setErr(`创建任务失败：${r.error.code}: ${r.error.message}`)
    setNote(r.data.note || '已创建。')
    setCreateOpen(false)
    await refresh()
  }

  async function onToggleEnabled(job: ResearchJob) {
    setErr('')
    const r = await patchJob(job.id, { enabled: !job.enabled })
    if (!r.ok) return setErr(`更新任务失败：${r.error.code}: ${r.error.message}`)
    await refresh()
  }

  async function onRun(job: ResearchJob) {
    setErr('')
    setNote('')
    const r = await runJob(job.id)
    if (!r.ok) return setErr(`手动运行失败：${r.error.code}: ${r.error.message}`)
    const triggered = Boolean(r.data.triggered)
    const accepted = Boolean(r.data.accepted)
    const upstreamOk = Boolean(r.data.upstreamOk)
    if (triggered || accepted || upstreamOk) {
      setErr('')
    }
    if (triggered) {
      setNote('已触发（运行已受理）。约 1.5 秒后自动刷新 runs…')
    } else {
      setNote('调用已返回，但未确认受理（请点「刷新 runs」或检查 upstream）。')
    }
    await refresh()
    window.setTimeout(() => {
      void refreshRuns(job.id)
    }, 1500)
  }

  async function onDelete(job: ResearchJob) {
    setErr('')
    setNote('')
    const r = await deleteJob(job.id)
    if (!r.ok) return setErr(`删除任务失败：${r.error.code}: ${r.error.message}`)
    setNote('已删除。')
    setSelectedId('')
    await refresh()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-lg font-semibold">OpenClaw 定时资讯研究任务控制台 v1</div>
          <div className="mt-1 text-sm text-white/60">
            控制面只做 Cron 管理与 runs 查询（v1 不启用 webhook，不暴露 prompt/raw CLI）。
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            onClick={props.onBackToForge}
          >
            返回锻造台
          </button>
          <button
            type="button"
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            onClick={() => onCronStatus()}
          >
            Cron 状态
          </button>
          <button
            type="button"
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            onClick={() => refresh()}
            disabled={loading}
          >
            刷新
          </button>
          <button
            type="button"
            className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15"
            onClick={() => setCreateOpen(true)}
          >
            新建任务
          </button>
        </div>
      </div>

      {(err || note) && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm">
          {err && <div className="text-red-300">{err}</div>}
          {note && <div className="text-emerald-200">{note}</div>}
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-[minmax(0,35%)_minmax(0,65%)]">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-semibold">任务列表</div>
            <div className="text-xs text-white/50">{loading ? '加载中…' : `${items.length} 条`}</div>
          </div>
          <div className="mt-3 space-y-2">
            {items.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无任务。点击右上角「新建任务」创建一条。
              </div>
            )}
            {items.map((it) => {
              const active = it.id === selectedId
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setSelectedId(it.id)}
                  className={[
                    'w-full rounded-lg border p-3 text-left transition',
                    active ? 'border-white/20 bg-white/10' : 'border-white/10 bg-black/20 hover:bg-black/30',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{it.name}</div>
                      <div className="mt-1 truncate text-xs text-white/60">
                        {it.scheduleType}:{it.scheduleValue} · {it.timezone}
                      </div>
                    </div>
                    <div className="shrink-0 text-xs">
                      <span
                        className={[
                          'rounded-full px-2 py-1',
                          it.enabled ? 'bg-emerald-500/15 text-emerald-200' : 'bg-white/10 text-white/60',
                        ].join(' ')}
                      >
                        {it.enabled ? '启用' : '停用'}
                      </span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <details
            open={createOpen}
            onToggle={(e) => setCreateOpen((e.target as HTMLDetailsElement).open)}
            className="rounded-xl border border-white/10 bg-black/10 p-4"
          >
            <summary className="cursor-pointer text-sm font-semibold text-white/80">
              新建任务（固定模板：AI 产品与战略研究）
            </summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <div className="text-xs text-white/60">名称</div>
                <input
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <div className="text-xs text-white/60">时区</div>
                <input
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <div className="text-xs text-white/60">scheduleType</div>
                <select
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={scheduleType}
                  onChange={(e) => setScheduleType(e.target.value as 'cron' | 'every' | 'at')}
                >
                  <option value="cron">cron</option>
                  <option value="every">every</option>
                  <option value="at">at</option>
                </select>
              </label>
              <label className="space-y-1">
                <div className="text-xs text-white/60">
                  scheduleValue（cron 例：0 * * * *；every 例：1h；at 例：2026-04-10T10:00:00+08:00）
                </div>
                <input
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={scheduleValue}
                  onChange={(e) => setScheduleValue(e.target.value)}
                />
              </label>
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                onClick={() => setCreateOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15"
                onClick={() => onCreate()}
              >
                创建
              </button>
            </div>
          </details>

          {!selected && (
            <div className="mt-4 rounded-md border border-dashed border-white/10 bg-black/20 p-6 text-sm text-white/60">
              请选择左侧任务查看详情与 runs。
            </div>
          )}

          {selected && (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold">任务详情</div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                      onClick={() => onToggleEnabled(selected)}
                    >
                      {selected.enabled ? '停用' : '启用'}
                    </button>
                    <button
                      type="button"
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15"
                      onClick={() => onRun(selected)}
                    >
                      手动运行一次
                    </button>
                    <button
                      type="button"
                      className="rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2 text-sm text-red-200 hover:bg-red-500/15"
                      onClick={() => onDelete(selected)}
                    >
                      删除
                    </button>
                  </div>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Field label="id" value={selected.id} />
                  <Field label="openclawJobId" value={selected.openclawJobId || '(unknown)'} />
                  <Field label="presetKey" value={selected.presetKey} />
                  <Field label="enabled" value={String(selected.enabled)} />
                  <Field label="schedule" value={`${selected.scheduleType}:${selected.scheduleValue}`} />
                  <Field label="timezone" value={selected.timezone} />
                  <Field
                    label="lastRunId"
                    value={latestRunFromList ? latestRunFromList.lastRunId : selected.lastRunId || '-'}
                  />
                  <Field
                    label="lastRunAt"
                    value={latestRunFromList ? latestRunFromList.lastRunAt : selected.lastRunAt || '-'}
                  />
                  <Field
                    label="lastRunStatus"
                    value={
                      latestRunFromList ? latestRunFromList.lastRunStatus : selected.lastRunStatus || '-'
                    }
                  />
                </div>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm font-semibold">最近 runs（最多 10 条）</div>
                  <button
                    type="button"
                    className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                    onClick={() => refreshRuns(selected.id)}
                    disabled={runsLoading}
                  >
                    刷新 runs
                  </button>
                </div>
                {runsNote && <div className="mt-2 text-xs text-white/60">{runsNote}</div>}
                <div className="mt-3 space-y-2">
                  {runsLoading && (
                    <div className="text-sm text-white/60">加载中…</div>
                  )}
                  {!runsLoading && runs.length === 0 && (
                    <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                      暂无可展示的 runs（或 OpenClaw 输出暂不可结构化解析）。
                    </div>
                  )}
                  {runs.map((r, idx) => (
                    <div
                      key={r.runId || `run-${idx}`}
                      className="rounded-lg border border-white/10 bg-black/20 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm font-semibold">{r.runId || '(no id)'}</div>
                        <div className="text-xs text-white/60">{r.status || '-'}</div>
                      </div>
                      {(r.startedAt || r.finishedAt) && (
                        <div className="mt-1 text-xs text-white/60">
                          {r.startedAt || '-'} → {r.finishedAt || '-'}
                        </div>
                      )}
                      {r.durationMs != null && (
                        <div className="mt-1 text-xs text-white/60">durationMs: {String(r.durationMs)}</div>
                      )}
                      {r.summary && (
                        <div className="mt-2 whitespace-pre-wrap text-sm text-white/80">
                          {r.summary}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function Field(props: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/10 px-3 py-2">
      <div className="text-xs text-white/50">{props.label}</div>
      <div className="mt-1 truncate text-sm text-white/80" title={props.value}>
        {props.value}
      </div>
    </div>
  )
}

