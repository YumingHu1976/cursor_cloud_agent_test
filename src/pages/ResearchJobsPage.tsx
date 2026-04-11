import { useEffect, useMemo, useState } from 'react'
import type {
  ResearchTopicCandidateDraft,
  RuleCandidateDraft,
  TemplateCandidateDraft,
} from '../domain/models'
import {
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  templateCandidateDraftRepo,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import {
  buildResearchTopicCandidateDraft,
  buildRuleCandidateDraftFromResearch,
  buildTemplateCandidateDraftFromResearch,
} from '../services/research/researchCandidateIngest'
import {
  findDuplicateResearchRuleDraft,
  findDuplicateResearchTemplateDraft,
  findDuplicateResearchTopicDraft,
  readResearchTopicCandidateDraftsFromStorage,
  readRuleCandidateDraftsFromStorage,
  readTemplateCandidateDraftsFromStorage,
} from '../lib/researchCandidateDedupe'
import {
  createJob,
  cronStatus,
  deleteJob,
  listJobs,
  listResearchPresets,
  listRuns,
  patchJob,
  runJob,
  type ResearchJob,
  type ResearchPresetMeta,
  type ResearchRunItem,
} from '../services/research/client'

/** 用于将 runs 统一为「最新在前」，避免依赖上游数组顺序假设。 */
function runSortKeyMs(r: ResearchRunItem): number {
  const s = r.startedAt || r.finishedAt || ''
  if (!s) return 0
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : 0
}

function sortRunsLatestFirst(list: ResearchRunItem[]): ResearchRunItem[] {
  return [...list].sort((a, b) => {
    const da = runSortKeyMs(a)
    const db = runSortKeyMs(b)
    if (db !== da) return db - da
    return String(b.runId || '').localeCompare(String(a.runId || ''))
  })
}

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

export function ResearchJobsPage(props: {
  onBackToForge: () => void
  onOpenAssets?: () => void
  onOpenMiningPresets?: () => void
  onOpenDimensionRefinement?: () => void
  onOpenResearchTopicCandidates?: () => void
}) {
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
  const [runSubmittingId, setRunSubmittingId] = useState<string | null>(null)
  const [selectedRunId, setSelectedRunId] = useState<string>('')

  const [, setRuleDrafts] = useLocalStorageJsonState<RuleCandidateDraft[]>(
    ruleCandidateDraftRepo.storageKey,
    [],
  )
  const [, setTemplateDrafts] = useLocalStorageJsonState<TemplateCandidateDraft[]>(
    templateCandidateDraftRepo.storageKey,
    [],
  )
  const [, setTopicDrafts] = useLocalStorageJsonState<ResearchTopicCandidateDraft[]>(
    researchTopicCandidateDraftRepo.storageKey,
    [],
  )

  const runsSorted = useMemo(() => sortRunsLatestFirst(runs), [runs])

  useEffect(() => {
    if (!runsSorted.length) {
      setSelectedRunId('')
      return
    }
    const exists = runsSorted.some((r) => r.runId === selectedRunId)
    if (!selectedRunId || !exists) {
      setSelectedRunId(runsSorted[0]?.runId || '')
    }
  }, [runsSorted, selectedRunId])

  const activeRun = useMemo(
    () => runsSorted.find((r) => r.runId === selectedRunId) || null,
    [runsSorted, selectedRunId],
  )

  const canManualIngest = Boolean(
    selected && activeRun?.runId && String(activeRun.summary || '').trim().length > 0,
  )

  const latestRunFromList = useMemo(() => {
    const row = runsSorted[0]
    if (!row || !row.runId) return null
    const at = row.startedAt || row.finishedAt || '-'
    return {
      lastRunId: row.runId,
      lastRunAt: at,
      lastRunStatus: row.status || '-',
    }
  }, [runsSorted])

  const [err, setErr] = useState<string>('')
  const [note, setNote] = useState<string>('')
  const [followUp, setFollowUp] = useState<null | 'rule' | 'template' | 'topic'>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [presetMetas, setPresetMetas] = useState<ResearchPresetMeta[]>([])
  const [presetsBusy, setPresetsBusy] = useState(true)
  const [presetsErr, setPresetsErr] = useState('')
  const [selectedPresetKey, setSelectedPresetKey] = useState('')
  const [name, setName] = useState('')
  const [scheduleType, setScheduleType] = useState<'cron' | 'every' | 'at'>('cron')
  const [scheduleValue, setScheduleValue] = useState('')
  const [timezone, setTimezone] = useState('Asia/Shanghai')

  const selectedPreset = useMemo(
    () => presetMetas.find((x) => x.key === selectedPresetKey) || null,
    [presetMetas, selectedPresetKey],
  )

  function applyPresetDefaults(key: string, list: ResearchPresetMeta[]) {
    const p = list.find((x) => x.key === key)
    if (!p) return
    setName(p.name)
    setScheduleType('cron')
    setScheduleValue(p.defaultCron)
    setTimezone(p.defaultTimezone)
  }

  useEffect(() => {
    let cancel = false
    void (async () => {
      setPresetsBusy(true)
      setPresetsErr('')
      const r = await listResearchPresets()
      if (cancel) return
      setPresetsBusy(false)
      if (!r.ok) {
        setPresetMetas([])
        setPresetsErr(`加载研究模板失败：${r.error.code}: ${r.error.message}`)
        return
      }
      const items = (r.data.items || []).filter((x) => x.enabled !== false)
      setPresetMetas(items)
      const first = items[0]
      if (!first) {
        setPresetsErr('未返回任何研究模板（items 为空）。')
        return
      }
      const initialKey = first.key
      setSelectedPresetKey(initialKey)
      applyPresetDefaults(initialKey, items)
    })()
    return () => {
      cancel = true
    }
  }, [])

  function ingestResearchTopic() {
    if (!selected || !activeRun || !canManualIngest) return
    const dup = findDuplicateResearchTopicDraft(
      readResearchTopicCandidateDraftsFromStorage(),
      selected.id,
      activeRun.runId,
    )
    if (dup) {
      setErr('')
      setFollowUp(null)
      setNote('该研究 run 的选题候选已存在。')
      return
    }
    const row = buildResearchTopicCandidateDraft(selected, activeRun)
    setTopicDrafts((prev) => [row, ...researchTopicCandidateDraftRepo.normalizeList(prev)])
    setErr('')
    setFollowUp('topic')
    setNote(
      `已写入本地 ResearchTopicCandidateDraft（id=${row.id}）。OpenClaw 仍为真源；可在「研究选题候选」页或资产总览查看来源 job/run。`,
    )
  }

  function ingestRuleDraft() {
    if (!selected || !activeRun || !canManualIngest) return
    const dup = findDuplicateResearchRuleDraft(
      readRuleCandidateDraftsFromStorage(),
      selected.id,
      activeRun.runId,
    )
    if (dup) {
      setErr('')
      setFollowUp(null)
      setNote('该研究 run 的规则候选已存在。')
      return
    }
    const row = buildRuleCandidateDraftFromResearch(selected, activeRun)
    setRuleDrafts((prev) => [row, ...ruleCandidateDraftRepo.normalizeList(prev)])
    setErr('')
    setFollowUp('rule')
    setNote(
      `已写入本地 RuleCandidateDraft（id=${row.id}）。source_refinement_id 为研究手动占位；可在单维提炼台继续精修。`,
    )
  }

  function ingestTemplateDraft() {
    if (!selected || !activeRun || !canManualIngest) return
    const dup = findDuplicateResearchTemplateDraft(
      readTemplateCandidateDraftsFromStorage(),
      selected.id,
      activeRun.runId,
    )
    if (dup) {
      setErr('')
      setFollowUp(null)
      setNote('该研究 run 的模板候选已存在。')
      return
    }
    const row = buildTemplateCandidateDraftFromResearch(selected, activeRun)
    setTemplateDrafts((prev) => [row, ...templateCandidateDraftRepo.normalizeList(prev)])
    setErr('')
    setFollowUp('template')
    setNote(
      `已写入本地 TemplateCandidateDraft（id=${row.id}）。可在单维提炼台继续精修模板草案。`,
    )
  }

  async function refresh() {
    setLoading(true)
    setErr('')
    setNote('')
    setFollowUp(null)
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
    setFollowUp(null)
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
    // 新一轮拉取前先清掉顶部历史错误，避免「已成功但仍红字」的错觉；不在请求前清空 runs，减少闪烁。
    setErr('')
    setRunsLoading(true)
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
    setFollowUp(null)
    if (!selectedPresetKey.trim()) return setErr('请先选择研究模板（presetKey）。')
    const r = await createJob({
      presetKey: selectedPresetKey,
      name,
      scheduleType,
      scheduleValue,
      timezone,
    })
    if (!r.ok) return setErr(`创建任务失败：${r.error.code}: ${r.error.message}`)
    setNote(r.data.note || '已创建。')
    setCreateOpen(false)
    await refresh()
  }

  async function onToggleEnabled(job: ResearchJob) {
    setErr('')
    setNote('')
    setFollowUp(null)
    const r = await patchJob(job.id, { enabled: !job.enabled })
    if (!r.ok) return setErr(`更新任务失败：${r.error.code}: ${r.error.message}`)
    await refresh()
  }

  async function onRun(job: ResearchJob) {
    setErr('')
    setFollowUp(null)
    setNote('正在提交手动运行…')
    setRunSubmittingId(job.id)
    try {
      const r = await runJob(job.id)
      if (!r.ok) {
        setNote('')
        setFollowUp(null)
        setErr(`手动运行失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setErr('')
      const triggered = Boolean(r.data.triggered)
      const accepted = Boolean(r.data.accepted)
      const upstreamOk = Boolean(r.data.upstreamOk)
      const rid = String(r.data.runId || '').trim()
      const bits = [
        `triggered=${triggered}`,
        `accepted=${accepted}`,
        `upstreamOk=${upstreamOk}`,
        rid ? `runId=${rid}` : null,
      ].filter(Boolean)
      setNote(
        triggered || accepted || upstreamOk
          ? `已受理（${bits.join(' · ')}）。约 1.5 秒后自动刷新 runs 与任务列表…`
          : `调用已返回（${bits.join(' · ')}）。约 1.5 秒后仍会尝试刷新 runs；若仍无新 run 请点「刷新 runs」。`,
      )
      await refresh()
      window.setTimeout(() => {
        void (async () => {
          await refreshRuns(job.id)
          await refresh()
          setErr('')
          setNote('runs 与任务列表已自动刷新。')
        })()
      }, 1500)
    } finally {
      setRunSubmittingId(null)
    }
  }

  async function onDelete(job: ResearchJob) {
    setErr('')
    setNote('')
    setFollowUp(null)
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
          {props.onOpenMiningPresets && (
            <button
              type="button"
              className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-sm text-cyan-100 hover:bg-cyan-500/15"
              onClick={() => props.onOpenMiningPresets?.()}
            >
              挖矿模板库
            </button>
          )}
        </div>
      </div>

      {(err || note || (!err && followUp)) && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm">
          {err && <div className="text-red-300">{err}</div>}
          {note && <div className="text-emerald-200">{note}</div>}
          {!err && followUp && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
              {followUp === 'rule' && props.onOpenDimensionRefinement && (
                <button
                  type="button"
                  onClick={() => props.onOpenDimensionRefinement?.()}
                  className="rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往单维提炼台查看规则草案
                </button>
              )}
              {followUp === 'template' && props.onOpenDimensionRefinement && (
                <button
                  type="button"
                  onClick={() => props.onOpenDimensionRefinement?.()}
                  className="rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往单维提炼台查看模板草案
                </button>
              )}
              {followUp === 'topic' && props.onOpenResearchTopicCandidates && (
                <button
                  type="button"
                  onClick={() => props.onOpenResearchTopicCandidates?.()}
                  className="rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往选题候选页查看
                </button>
              )}
            </div>
          )}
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
              新建任务（仅选 MiningPreset / presetKey；完整 prompt 在「挖矿模板库」编辑）
            </summary>
            {presetsErr && <div className="mt-3 text-xs text-red-300">{presetsErr}</div>}
            {presetsBusy && !presetsErr && (
              <div className="mt-3 text-xs text-white/50">正在加载研究模板…</div>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 sm:col-span-2">
                <div className="text-xs text-white/60">研究模板（presetKey）</div>
                <select
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-50"
                  value={selectedPresetKey}
                  disabled={presetsBusy || !presetMetas.length}
                  onChange={(e) => {
                    const k = e.target.value
                    setSelectedPresetKey(k)
                    applyPresetDefaults(k, presetMetas)
                  }}
                >
                  {presetMetas.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {selectedPreset && (
                  <div className="mt-1 text-[11px] leading-relaxed text-white/50">{selectedPreset.description}</div>
                )}
              </label>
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
                className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => onCreate()}
                disabled={presetsBusy || Boolean(presetsErr) || !selectedPresetKey.trim()}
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
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => onRun(selected)}
                      disabled={runSubmittingId === selected.id}
                    >
                      {runSubmittingId === selected.id ? '提交中…' : '手动运行一次'}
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
                    label="lastRunId（runs 最新优先）"
                    value={latestRunFromList ? latestRunFromList.lastRunId : selected.lastRunId || '-'}
                  />
                  <Field
                    label="lastRunAt（runs 最新优先）"
                    value={latestRunFromList ? latestRunFromList.lastRunAt : selected.lastRunAt || '-'}
                  />
                  <Field
                    label="lastRunStatus（runs 最新优先）"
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

                <div className="mt-4 rounded-lg border border-white/10 bg-black/25 p-3">
                  <div className="text-xs font-semibold text-white/85">手动写入本地候选（非自动）</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                    以当前<strong>选中 run</strong>的 <code className="text-white/70">summary</code>{' '}
                    为输入；写入 localStorage 候选层并保留 job/run 证据。无 summary 文本时不可写入候选。
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!canManualIngest}
                      onClick={ingestResearchTopic}
                      className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      生成选题候选
                    </button>
                    <button
                      type="button"
                      disabled={!canManualIngest}
                      onClick={ingestRuleDraft}
                      className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      生成规则候选
                    </button>
                    <button
                      type="button"
                      disabled={!canManualIngest}
                      onClick={ingestTemplateDraft}
                      className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      生成模板候选
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                    {props.onOpenAssets && (
                      <button
                        type="button"
                        onClick={props.onOpenAssets}
                        className="text-cyan-200/90 underline decoration-cyan-500/40 hover:text-cyan-100"
                      >
                        打开资产总览
                      </button>
                    )}
                    {props.onOpenDimensionRefinement && (
                      <button
                        type="button"
                        onClick={props.onOpenDimensionRefinement}
                        className="text-cyan-200/90 underline decoration-cyan-500/40 hover:text-cyan-100"
                      >
                        打开单维提炼台（规则/模板草案）
                      </button>
                    )}
                    {props.onOpenResearchTopicCandidates && (
                      <button
                        type="button"
                        onClick={props.onOpenResearchTopicCandidates}
                        className="text-cyan-200/90 underline decoration-cyan-500/40 hover:text-cyan-100"
                      >
                        打开研究选题候选页
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 space-y-2">
                  {runsLoading && (
                    <div className="text-sm text-white/60">加载中…</div>
                  )}
                  {!runsLoading && runs.length === 0 && (
                    <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                      暂无可展示的 runs（或 OpenClaw 输出暂不可结构化解析）。
                    </div>
                  )}
                  {runsSorted.map((r, idx) => (
                    <button
                      key={r.runId || `run-${idx}`}
                      type="button"
                      onClick={() => setSelectedRunId(r.runId)}
                      className={[
                        'w-full rounded-lg border p-3 text-left transition',
                        r.runId && r.runId === selectedRunId
                          ? 'border-cyan-400/35 bg-cyan-500/10'
                          : 'border-white/10 bg-black/20 hover:bg-black/30',
                      ].join(' ')}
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
                    </button>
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

