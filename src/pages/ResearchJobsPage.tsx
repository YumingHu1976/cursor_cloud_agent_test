import { useEffect, useMemo, useState } from 'react'
import type {
  ResearchTopicCandidateDraft,
  RuleCandidateDraft,
  TemplateCandidateDraft,
} from '../domain/models'
import { SMELT_ANALYSIS_LAYER_LABELS, type SmeltPromptProfile } from '../domain/smeltPromptProfile'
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
import { ResearchRunContentPanel, type RunBodyView } from '../components/ResearchRunContentPanel'
import { researchRunDetailPath } from './ResearchRunDetailPage'
import {
  createJob,
  createRawMineArchive,
  cronStatus,
  deleteJob,
  getRemoteRawMdContent,
  getResearchRunContent,
  listJobs,
  listRemoteRawMdFiles,
  listResearchPresets,
  listRuns,
  listSmeltPromptProfiles,
  patchJob,
  postSmeltDrafts,
  postSmeltExecutions,
  runJob,
  type SmeltDraftsResult,
  type SmeltExecutionResult,
  type RemoteRawMdContentPayload,
  type RemoteRawMdFileRow,
  type RemoteRawMdListPayload,
  type ResearchJob,
  type ResearchPresetMeta,
  type ResearchRunContentPayload,
  type ResearchRunItem,
} from '../services/research/client'

const SMELT_PROFILE_LS_PREFIX = 'storyforge.lab.smeltPromptProfileKey.byJob.'

function runContentCacheKey(jobId: string, runId: string) {
  return `${jobId}::${runId}`
}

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

/** OpenClaw `/api/cron/jobs/:id/runs` 单条 runs 常见 id 字段（透传 JSON，命名不统一）。 */
function pickRunIdFromAdminRunRow(r: Record<string, unknown>): string {
  const nested =
    r.run && typeof r.run === 'object' && !Array.isArray(r.run)
      ? (r.run as Record<string, unknown>)
      : null
  const candidates: unknown[] = [
    r.id,
    r.runId,
    r.run_id,
    r.executionId,
    r.execution_id,
    r.executionID,
    r.sessionId,
    r.session_id,
    nested?.id,
    nested?.runId,
    nested?.run_id,
    r.taskId,
    r.task_id,
  ]
  for (const v of candidates) {
    if (typeof v === 'string') {
      const t = v.trim()
      if (t) return t
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      const t = String(v).trim()
      if (t) return t
    }
  }
  return ''
}

function mapAdminRunRow(x: unknown): ResearchRunItem {
  const r = x && typeof x === 'object' ? (x as Record<string, unknown>) : {}
  const id = pickRunIdFromAdminRunRow(r)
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

function formatRemoteBytes(n: unknown): string {
  const x = typeof n === 'number' && Number.isFinite(n) ? n : 0
  if (x < 1024) return `${x} B`
  if (x < 1024 * 1024) return `${(x / 1024).toFixed(1)} KB`
  return `${(x / (1024 * 1024)).toFixed(2)} MB`
}

function remoteFilesFromPayload(d: RemoteRawMdListPayload | null): RemoteRawMdFileRow[] {
  const files = d?.files
  if (!Array.isArray(files)) return []
  const out: RemoteRawMdFileRow[] = []
  for (const x of files) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    const id = typeof o.id === 'string' ? o.id.trim() : ''
    if (!id) continue
    out.push({
      id,
      name: typeof o.name === 'string' ? o.name : id,
      relativePath: typeof o.relativePath === 'string' ? o.relativePath : id,
      size: typeof o.size === 'number' && Number.isFinite(o.size) ? o.size : 0,
      modifiedAt: typeof o.modifiedAt === 'string' ? o.modifiedAt : '',
    })
  }
  return out
}

export function ResearchJobsPage(props: {
  onBackToForge: () => void
  onOpenAssets?: () => void
  onOpenMiningPresets?: () => void
  onOpenSmeltPromptProfiles?: () => void
  onOpenDimensionRefinement?: () => void
  onOpenResearchTopicCandidates?: () => void
  onOpenRawMineArchives?: () => void
  onOpenRunDetail?: (jobId: string, runId: string) => void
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
  const [runBodyView, setRunBodyView] = useState<RunBodyView>('render')
  const [runContentByKey, setRunContentByKey] = useState<Record<string, ResearchRunContentPayload>>({})
  const [runContentLoading, setRunContentLoading] = useState(false)
  const [runContentErr, setRunContentErr] = useState<{
    code: string
    message: string
    details?: unknown
  } | null>(null)
  const [rawArchiveBusy, setRawArchiveBusy] = useState(false)

  /** 远端原矿（OpenClaw Admin 磁盘）浏览：仅内存状态，不做熔炼持久化 */
  const [remoteRawOpen, setRemoteRawOpen] = useState(false)
  const [remoteRawLoading, setRemoteRawLoading] = useState(false)
  const [remoteRawErr, setRemoteRawErr] = useState('')
  const [remoteRawList, setRemoteRawList] = useState<RemoteRawMdListPayload | null>(null)
  const [remoteCheckedIds, setRemoteCheckedIds] = useState<Set<string>>(() => new Set())
  const [smeltDraftBusy, setSmeltDraftBusy] = useState(false)
  const [smeltDraftPanel, setSmeltDraftPanel] = useState<
    | { kind: 'ok'; data: SmeltDraftsResult }
    | { kind: 'err'; code: string; message: string; failedFileId?: string; step?: string }
    | null
  >(null)
  const [smeltExecBusy, setSmeltExecBusy] = useState(false)
  const [smeltExecPanel, setSmeltExecPanel] = useState<
    | { kind: 'ok'; data: SmeltExecutionResult }
    | {
        kind: 'err'
        code: string
        message: string
        step?: string
        failedFileId?: string
        modelTextPreview?: string
      }
    | null
  >(null)
  const [smeltExecMdView, setSmeltExecMdView] = useState<RunBodyView>('render')
  const [smeltProfiles, setSmeltProfiles] = useState<SmeltPromptProfile[]>([])
  const [smeltProfilesLoading, setSmeltProfilesLoading] = useState(false)
  const [smeltProfileKey, setSmeltProfileKey] = useState('')
  const [remotePreviewId, setRemotePreviewId] = useState<string | null>(null)
  const [remotePreviewLoading, setRemotePreviewLoading] = useState(false)
  const [remotePreviewErr, setRemotePreviewErr] = useState('')
  const [remotePreviewPayload, setRemotePreviewPayload] = useState<RemoteRawMdContentPayload | null>(null)
  const [remoteMdView, setRemoteMdView] = useState<RunBodyView>('render')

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

  const selectedSmeltProfile = useMemo(
    () => smeltProfiles.find((p) => p.key === smeltProfileKey) || null,
    [smeltProfiles, smeltProfileKey],
  )

  useEffect(() => {
    if (!selectedId) {
      setSmeltProfiles([])
      setSmeltProfileKey('')
      return
    }
    setSmeltProfiles([])
    let cancelled = false
    setSmeltProfilesLoading(true)
    void (async () => {
      const r = await listSmeltPromptProfiles()
      if (cancelled) return
      setSmeltProfilesLoading(false)
      if (!r.ok) {
        setSmeltProfiles([])
        setSmeltProfileKey('')
        return
      }
      const published = (r.data.items || []).filter((p) => p.status === 'published')
      setSmeltProfiles(published)
      const lsKey = `${SMELT_PROFILE_LS_PREFIX}${selectedId}`
      try {
        const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(lsKey) : null
        const pick = saved && published.some((p) => p.key === saved) ? saved : published[0]?.key || ''
        setSmeltProfileKey(pick)
        if (typeof localStorage !== 'undefined' && pick && saved !== pick) {
          localStorage.setItem(lsKey, pick)
        }
      } catch {
        const pick = published[0]?.key || ''
        setSmeltProfileKey(pick)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId])

  /** 列表刷新后：当前 key 若不在已发布列表中（例如曾记住的配方被改回 draft），回退到首个已发布并写回 localStorage */
  useEffect(() => {
    if (!selectedId || smeltProfilesLoading) return
    if (smeltProfiles.length === 0) {
      if (smeltProfileKey) setSmeltProfileKey('')
      return
    }
    if (!smeltProfileKey || !smeltProfiles.some((p) => p.key === smeltProfileKey)) {
      const pick = smeltProfiles[0].key
      setSmeltProfileKey(pick)
      try {
        localStorage.setItem(`${SMELT_PROFILE_LS_PREFIX}${selectedId}`, pick)
      } catch {
        /* ignore */
      }
    }
  }, [selectedId, smeltProfiles, smeltProfilesLoading, smeltProfileKey])

  useEffect(() => {
    setRemoteRawOpen(false)
    setRemoteRawLoading(false)
    setRemoteRawErr('')
    setRemoteRawList(null)
    setRemoteCheckedIds(new Set())
    setSmeltDraftBusy(false)
    setSmeltDraftPanel(null)
    setSmeltExecBusy(false)
    setSmeltExecPanel(null)
    setRemotePreviewId(null)
    setRemotePreviewLoading(false)
    setRemotePreviewErr('')
    setRemotePreviewPayload(null)
    setRemoteMdView('render')
  }, [selectedId])

  useEffect(() => {
    if (!remoteRawOpen || !selected) {
      if (!remoteRawOpen) {
        setRemoteRawLoading(false)
      }
      return
    }
    let cancelled = false
    setRemoteRawLoading(true)
    setRemoteRawErr('')
    void (async () => {
      const r = await listRemoteRawMdFiles(selected.id)
      if (cancelled) return
      setRemoteRawLoading(false)
      if (!r.ok) {
        setRemoteRawErr(`${r.error.code}: ${r.error.message}`)
        setRemoteRawList(null)
        return
      }
      setRemoteRawList(r.data as RemoteRawMdListPayload)
      setRemoteRawErr('')
    })()
    return () => {
      cancelled = true
    }
  }, [remoteRawOpen, selected?.id])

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

  const canOpenRunDetail = Boolean(selected?.id && selectedRunId)

  const runContentKey =
    selected && selectedRunId ? runContentCacheKey(selected.id, selectedRunId) : ''
  const loadedRunContent = runContentKey ? runContentByKey[runContentKey] : undefined

  useEffect(() => {
    setRunBodyView('render')
  }, [selectedRunId])

  useEffect(() => {
    if (!selectedId || !selectedRunId) {
      setRunContentLoading(false)
      setRunContentErr(null)
      return
    }
    const ck = runContentCacheKey(selectedId, selectedRunId)
    if (runContentByKey[ck]) {
      setRunContentLoading(false)
      setRunContentErr(null)
      return
    }
    let cancelled = false
    setRunContentLoading(true)
    setRunContentErr(null)
    void (async () => {
      const r = await getResearchRunContent(selectedId, selectedRunId)
      if (cancelled) return
      setRunContentLoading(false)
      if (!r.ok) {
        setRunContentErr(r.error)
        return
      }
      setRunContentByKey((prev) => ({ ...prev, [ck]: r.data as ResearchRunContentPayload }))
      setRunContentErr(null)
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, selectedRunId, runContentByKey])

  /** 列表里的轻量摘要（runs 接口） */
  const activeRunSummary = useMemo(
    () => String(activeRun?.summary ?? '').trim(),
    [activeRun],
  )

  /** 按需接口已缓存的完整正文（与当前选中 run 对齐） */
  const activeRunFullContent = useMemo(() => {
    if (!selectedId || !activeRun?.runId) return ''
    const ck = runContentCacheKey(selectedId, activeRun.runId)
    return String(runContentByKey[ck]?.content ?? '').trim()
  }, [selectedId, activeRun?.runId, runContentByKey])

  /** 写入候选统一正文：优先完整 content，否则回退 summary */
  const activeRunSourceText = useMemo(() => {
    if (activeRunFullContent) return activeRunFullContent
    return activeRunSummary
  }, [activeRunFullContent, activeRunSummary])

  const runForIngest = useMemo((): ResearchRunItem | null => {
    if (!activeRun) return null
    return { ...activeRun, summary: activeRunSourceText }
  }, [activeRun, activeRunSourceText])

  const canManualIngest = Boolean(
    selected && activeRun?.runId && activeRunSourceText.length > 0,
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
  const [followUp, setFollowUp] = useState<null | 'rule' | 'template' | 'topic' | 'rawMine'>(null)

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
    if (!selected || !activeRun || !runForIngest || !canManualIngest) return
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
    const row = buildResearchTopicCandidateDraft(selected, runForIngest)
    setTopicDrafts((prev) => [row, ...researchTopicCandidateDraftRepo.normalizeList(prev)])
    setErr('')
    setFollowUp('topic')
    setNote(
      `已写入本地 ResearchTopicCandidateDraft（id=${row.id}）。OpenClaw 仍为真源；可在「研究选题候选」页或资产总览查看来源 job/run。`,
    )
  }

  function ingestRuleDraft() {
    if (!selected || !activeRun || !runForIngest || !canManualIngest) return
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
    const row = buildRuleCandidateDraftFromResearch(selected, runForIngest)
    setRuleDrafts((prev) => [row, ...ruleCandidateDraftRepo.normalizeList(prev)])
    setErr('')
    setFollowUp('rule')
    setNote(
      `已写入本地 RuleCandidateDraft（id=${row.id}）。source_refinement_id 为研究手动占位；可在单维提炼台继续精修。`,
    )
  }

  function ingestTemplateDraft() {
    if (!selected || !activeRun || !runForIngest || !canManualIngest) return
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
    const row = buildTemplateCandidateDraftFromResearch(selected, runForIngest)
    setTemplateDrafts((prev) => [row, ...templateCandidateDraftRepo.normalizeList(prev)])
    setErr('')
    setFollowUp('template')
    setNote(
      `已写入本地 TemplateCandidateDraft（id=${row.id}）。可在单维提炼台继续精修模板草案。`,
    )
  }

  async function onArchiveRawMine() {
    if (!selected || !activeRun || !canManualIngest) return
    setErr('')
    setFollowUp(null)
    setRawArchiveBusy(true)
    try {
      const sessionKey =
        loadedRunContent && loadedRunContent.sessionKey != null
          ? String(loadedRunContent.sessionKey).trim()
          : undefined
      const sourceSummary =
        (activeRun.summary && String(activeRun.summary).trim()) ||
        (loadedRunContent && typeof loadedRunContent.summary === 'string' ? loadedRunContent.summary.trim() : '') ||
        undefined
      const r = await createRawMineArchive({
        presetKey: selected.presetKey,
        jobId: selected.id,
        runId: activeRun.runId,
        ...(sessionKey ? { sessionKey } : {}),
        ...(sourceSummary ? { sourceSummary } : {}),
        rawMarkdown: activeRunSourceText,
        sourceMeta: {
          contentSource: loadedRunContent?.contentSource,
          contentLength:
            typeof loadedRunContent?.contentLength === 'number' ? loadedRunContent.contentLength : undefined,
        },
      })
      if (!r.ok) {
        if (r.error.code === 'raw_mine_duplicate') {
          setFollowUp(null)
          setNote('该 run 已归档为原矿（同一 jobId + runId 不重复创建）。')
          return
        }
        setNote('')
        setErr(`归档失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setErr('')
      setNote(
        `已归档为原矿（id=${r.data.archive.id}）。Markdown 真源与派生 JSON 已写入服务端 server/data/rawMineArchives.json。`,
      )
      if (props.onOpenRawMineArchives) {
        setFollowUp('rawMine')
      }
    } finally {
      setRawArchiveBusy(false)
    }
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

      <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.07] px-3 py-2.5 text-sm leading-relaxed text-cyan-50/95">
        <span className="font-semibold text-cyan-200/95">当前位置：</span>
        你已在<strong className="text-white/90"> 定时研究 </strong>（主实验页）。请先<strong className="text-white/90">选任务</strong>，再按下方「本页操作顺序」向下游推进。
      </div>

      <div className="rounded-xl border border-white/10 bg-black/25 p-4">
        <div className="text-sm font-semibold text-white/90">本页操作顺序（下一步做什么）</div>
        <p className="mt-1 text-[11px] text-white/45">按编号在屏幕上从上到下完成即可；右侧 runs 与正文区在选中任务后出现。</p>
        <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2 text-[11px] leading-relaxed text-amber-50/90">
          <span className="font-semibold text-amber-100/95">原矿熔炼（显式三步）：</span>
          在下方「原矿 / 熔炼」区先勾选远端原矿，再选择当前使用的<strong className="text-white/90"> 已发布熔炼 Prompt</strong>
          （SmeltPromptProfile：决定 analysisLayer 与输出边界），最后执行「开始熔矿 / 生成熔炼草案」。同一批原矿可按不同配方重熔，得到不同口径的草案。本次结果会附带所用配方的
          <strong className="text-white/85"> name / key / version / analysisLayer</strong> 及
          <strong className="text-white/85"> 轻量 snapshot</strong>（与结果区展示一致），便于复盘「这次是按什么工艺熔出来的」。
        </div>
        <ol className="mt-3 grid list-none gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <li className="rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="text-xs font-semibold text-white/80">
              <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-[10px]">
                1
              </span>
              选任务
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/50">左侧列表点一条 job；无任务时先「新建任务」。</p>
          </li>
          <li className="rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="text-xs font-semibold text-white/80">
              <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-[10px]">
                2
              </span>
              看 runs / 正文
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/50">选 run → 右侧加载 Markdown；可打开详情页深读。</p>
          </li>
          <li className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3">
            <div className="text-xs font-semibold text-cyan-100">
              <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-cyan-500/25 text-[10px] text-cyan-50">
                3
              </span>
              远端原矿
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-cyan-100/65">
              点上方「<strong className="text-cyan-50">第 2 步 · 查看远端原矿</strong>」→ 列目录、读 md（Admin 真源）。
            </p>
          </li>
          <li className="rounded-lg border border-white/10 bg-black/30 p-3">
            <div className="text-xs font-semibold text-white/80">
              <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/10 text-[10px]">
                4
              </span>
              归档 / 候选
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/50">runs 区上方：先归档（第 3 步），再生成候选（第 4 步）。</p>
          </li>
        </ol>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
          <span className="self-center text-[11px] text-white/40">链路上其它页：</span>
          {props.onOpenMiningPresets && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenMiningPresets?.()}
            >
              挖矿模板库
            </button>
          )}
          {props.onOpenSmeltPromptProfiles && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenSmeltPromptProfiles?.()}
            >
              熔炼 Prompt
            </button>
          )}
          {props.onOpenRawMineArchives && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenRawMineArchives?.()}
            >
              原矿档案库
            </button>
          )}
          {props.onOpenResearchTopicCandidates && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenResearchTopicCandidates?.()}
            >
              研究选题候选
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
              {followUp === 'rawMine' && props.onOpenRawMineArchives && (
                <button
                  type="button"
                  onClick={() => props.onOpenRawMineArchives?.()}
                  className="rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往原矿档案库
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

              <div className="rounded-xl border border-cyan-500/35 bg-gradient-to-br from-cyan-500/10 to-black/30 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-200/75">第 2 步</div>
                    <div className="mt-0.5 text-sm font-semibold text-white">正文与远端原矿</div>
                    <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-white/48">
                      与下方 run 正文并列使用；展开后浏览 Admin 目录中的 .md。
                    </p>
                  </div>
                  <button
                    type="button"
                    title="列出 OpenClaw Admin 上该任务安全目录内的 .md，并可选中预览正文（与本地 RawMineArchive 无关）"
                    className={[
                      'shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold transition',
                      remoteRawOpen
                        ? 'border border-amber-400/40 bg-amber-500/20 text-amber-50 hover:bg-amber-500/30'
                        : 'border border-cyan-400/50 bg-cyan-500/25 text-cyan-50 shadow-[0_0_0_1px_rgba(34,211,238,0.15)] hover:bg-cyan-500/35',
                    ].join(' ')}
                    onClick={() => {
                      setRemoteRawOpen((o) => {
                        const next = !o
                        if (!next) {
                          setRemotePreviewId(null)
                          setRemotePreviewPayload(null)
                          setRemotePreviewErr('')
                          setRemotePreviewLoading(false)
                        }
                        return next
                      })
                    }}
                  >
                    {remoteRawOpen ? '收起远端原矿' : '查看远端原矿'}
                  </button>
                </div>
              </div>

              {remoteRawOpen && selected && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm font-semibold text-amber-100/95">远端原矿（OpenClaw Admin）</div>
                    <button
                      type="button"
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10"
                      onClick={() => {
                        if (!selected) return
                        setRemoteRawLoading(true)
                        setRemoteRawErr('')
                        void (async () => {
                          const r = await listRemoteRawMdFiles(selected.id)
                          setRemoteRawLoading(false)
                          if (!r.ok) {
                            setRemoteRawErr(`${r.error.code}: ${r.error.message}`)
                            setRemoteRawList(null)
                            return
                          }
                          setRemoteRawList(r.data as RemoteRawMdListPayload)
                          setRemoteRawErr('')
                        })()
                      }}
                      disabled={remoteRawLoading}
                    >
                      刷新列表
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/45">
                    数据源为 Admin 远端目录，与本地 RawMineArchive 归档无关；多选仅保存在当前页内存。
                  </p>
                  {typeof remoteRawList?.folderSource === 'string' && remoteRawList.folderSource.trim() ? (
                    <div className="mt-2 text-[11px] text-white/50">
                      <span className="text-white/35">folderSource</span> {remoteRawList.folderSource}
                    </div>
                  ) : null}
                  {remoteRawList?.folderIsFallback === true ? (
                    <div className="mt-1 rounded border border-amber-400/20 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-100/90">
                      目录来源为推导值（fallback）
                    </div>
                  ) : null}
                  {remoteRawLoading && <div className="mt-3 text-sm text-white/55">加载文件列表中…</div>}
                  {remoteRawErr && !remoteRawLoading && (
                    <div className="mt-3 text-sm text-red-300">{remoteRawErr}</div>
                  )}
                  {!remoteRawLoading && !remoteRawErr && remoteRawList && (
                    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,44%)_minmax(0,56%)]">
                      <div className="min-h-0 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-white/70">
                            文件（{remoteFilesFromPayload(remoteRawList).length}）
                          </div>
                          <button
                            type="button"
                            className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white/75 hover:bg-white/10"
                            onClick={() => {
                              const ids = remoteFilesFromPayload(remoteRawList).map((f) => f.id)
                              setRemoteCheckedIds(new Set(ids))
                            }}
                          >
                            全选当前列表
                          </button>
                        </div>
                        <div className="max-h-[min(52vh,520px)] space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-black/25 p-2">
                          {remoteFilesFromPayload(remoteRawList).length === 0 ? (
                            <div className="p-3 text-sm text-white/50">当前目录下暂无 .md 文件。</div>
                          ) : (
                            remoteFilesFromPayload(remoteRawList).map((f) => {
                              const active = remotePreviewId === f.id
                              return (
                                <div
                                  key={f.id}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => {
                                    if (!selected) return
                                    setRemotePreviewId(f.id)
                                    setRemotePreviewErr('')
                                    setRemotePreviewPayload(null)
                                    setRemoteMdView('render')
                                    setRemotePreviewLoading(true)
                                    void (async () => {
                                      const r = await getRemoteRawMdContent(selected.id, f.id)
                                      setRemotePreviewLoading(false)
                                      if (!r.ok) {
                                        setRemotePreviewErr(`${r.error.code}: ${r.error.message}`)
                                        return
                                      }
                                      setRemotePreviewPayload(r.data as RemoteRawMdContentPayload)
                                    })()
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      ;(e.currentTarget as HTMLDivElement).click()
                                    }
                                  }}
                                  className={[
                                    'flex cursor-pointer items-start gap-2 rounded-md border p-2 text-left text-sm transition',
                                    active ? 'border-amber-400/40 bg-amber-500/15' : 'border-white/10 bg-black/20 hover:bg-black/35',
                                  ].join(' ')}
                                >
                                  <input
                                    type="checkbox"
                                    className="mt-1 shrink-0"
                                    checked={remoteCheckedIds.has(f.id)}
                                    onChange={() => {
                                      setRemoteCheckedIds((prev) => {
                                        const next = new Set(prev)
                                        if (next.has(f.id)) next.delete(f.id)
                                        else next.add(f.id)
                                        return next
                                      })
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-medium text-white/90">{f.name || f.id}</div>
                                    <div className="mt-0.5 text-[11px] text-white/45">
                                      {formatRemoteBytes(f.size)} · {f.modifiedAt || '—'}
                                    </div>
                                  </div>
                                </div>
                              )
                            })
                          )}
                        </div>
                        <div className="mt-3 rounded-lg border border-cyan-500/25 bg-cyan-950/20 px-3 py-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-white/40">熔炼 Prompt</div>
                          <div className="mt-1 text-[11px] text-cyan-100/90">
                            当前：
                            <span className="font-medium text-white">
                              {smeltProfilesLoading ? '加载中…' : selectedSmeltProfile?.name || '—'}
                            </span>
                            {selectedSmeltProfile ? (
                              <>
                                <span className="mx-1 text-white/35">·</span>
                                <span className="font-mono text-white/65">{selectedSmeltProfile.key}</span>
                                <span className="mx-1 text-white/35">·</span>
                                v{selectedSmeltProfile.version}
                                <span className="mx-1 text-white/35">·</span>
                                {SMELT_ANALYSIS_LAYER_LABELS[selectedSmeltProfile.analysisLayer] ||
                                  selectedSmeltProfile.analysisLayer}
                              </>
                            ) : null}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <select
                              className="min-w-[12rem] flex-1 rounded-md border border-white/15 bg-black/35 px-2 py-1.5 text-[11px] text-white outline-none focus:border-cyan-400/40"
                              value={smeltProfileKey}
                              disabled={smeltProfilesLoading || smeltProfiles.length === 0}
                              onChange={(e) => {
                                const k = e.target.value
                                setSmeltProfileKey(k)
                                if (selectedId && k) {
                                  try {
                                    localStorage.setItem(`${SMELT_PROFILE_LS_PREFIX}${selectedId}`, k)
                                  } catch {
                                    /* ignore */
                                  }
                                }
                              }}
                            >
                              {smeltProfiles.length === 0 ? (
                                <option value="">暂无已发布配方</option>
                              ) : (
                                smeltProfiles.map((p) => (
                                  <option key={p.key} value={p.key}>
                                    {p.name} ({p.key})
                                  </option>
                                ))
                              )}
                            </select>
                            {props.onOpenSmeltPromptProfiles ? (
                              <button
                                type="button"
                                onClick={() => props.onOpenSmeltPromptProfiles?.()}
                                className="shrink-0 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/75 hover:bg-white/10"
                              >
                                管理熔炼 Prompt
                              </button>
                            ) : null}
                          </div>
                          {!smeltProfilesLoading && smeltProfiles.length === 0 ? (
                            <p className="mt-1 text-[10px] text-amber-200/90">
                              没有已发布（published）的熔炼配方。请先到「熔炼 Prompt 管理」发布一条配方。
                            </p>
                          ) : null}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-400/25 bg-violet-950/25 px-3 py-2">
                          <div className="text-[11px] text-violet-100/85">
                            第 3 步 · 已选 <span className="font-semibold text-violet-50">{remoteCheckedIds.size}</span>{' '}
                            个文件
                          </div>
                          <button
                            type="button"
                            disabled={remoteCheckedIds.size === 0 || smeltDraftBusy}
                            className={[
                              'rounded-md px-3 py-1.5 text-xs font-semibold transition',
                              remoteCheckedIds.size === 0 || smeltDraftBusy
                                ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                : 'border border-violet-400/40 bg-violet-500/25 text-violet-50 hover:bg-violet-500/35',
                            ].join(' ')}
                            onClick={() => {
                              if (!selected || remoteCheckedIds.size === 0 || smeltDraftBusy) return
                              setSmeltDraftPanel(null)
                              setSmeltExecPanel(null)
                              setSmeltDraftBusy(true)
                              const ids = Array.from(remoteCheckedIds)
                              void (async () => {
                                const r = await postSmeltDrafts(selected.id, ids)
                                setSmeltDraftBusy(false)
                                if (!r.ok) {
                                  const det =
                                    r.error.details && typeof r.error.details === 'object'
                                      ? (r.error.details as Record<string, unknown>)
                                      : null
                                  const failedFileId =
                                    det && typeof det.failedFileId === 'string' ? det.failedFileId : undefined
                                  const step = det && typeof det.step === 'string' ? det.step : undefined
                                  setSmeltDraftPanel({
                                    kind: 'err',
                                    code: r.error.code,
                                    message: r.error.message,
                                    failedFileId,
                                    step,
                                  })
                                  return
                                }
                                setSmeltExecPanel(null)
                                setSmeltDraftPanel({ kind: 'ok', data: r.data })
                              })()
                            }}
                          >
                            {smeltDraftBusy ? '提交中…' : '开始熔矿'}
                          </button>
                        </div>
                        {smeltDraftPanel?.kind === 'ok' ? (
                          <div className="mt-2 space-y-2 rounded-lg border border-emerald-400/30 bg-emerald-950/25 p-3 text-[11px] leading-relaxed text-emerald-100/95">
                            <div className="font-semibold text-emerald-50/95">{smeltDraftPanel.data.message}</div>
                            <div className="text-white/75">
                              jobId <span className="font-mono text-emerald-100/90">{smeltDraftPanel.data.jobId}</span>
                              {' · '}
                              已读取 <span className="font-semibold text-white/90">{smeltDraftPanel.data.selectedCount}</span> 个
                              文件 · 合并正文总长{' '}
                              <span className="font-semibold text-white/90">{smeltDraftPanel.data.totalContentLength}</span> 字符
                            </div>
                            <ul className="list-inside list-disc space-y-0.5 text-white/70">
                              {smeltDraftPanel.data.resolvedFiles.map((f) => (
                                <li key={f.fileId}>
                                  <span className="text-white/85">{f.name}</span>{' '}
                                  <span className="text-white/45">({f.contentLength})</span>
                                </li>
                              ))}
                            </ul>
                            {typeof smeltDraftPanel.data.folderSource === 'string' &&
                            smeltDraftPanel.data.folderSource.trim() ? (
                              <div className="text-[10px] text-white/45">
                                folderSource <span className="text-white/55">{smeltDraftPanel.data.folderSource}</span>
                                {smeltDraftPanel.data.folderIsFallback === true ? (
                                  <span className="ml-2 text-amber-200/80">（fallback）</span>
                                ) : null}
                              </div>
                            ) : null}
                            {smeltDraftPanel.data.combinedContentOmitted === true ? (
                              <div className="rounded border border-amber-400/25 bg-amber-950/20 px-2 py-1 text-[10px] text-amber-100/90">
                                合并正文过长，响应中未附带全文（combinedContent 为 null，见 combinedContentOmitted）。
                              </div>
                            ) : null}
                            <div>
                              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-white/40">
                                combinedPreview
                              </div>
                              <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-white/10 bg-black/35 p-2 font-mono text-[10px] text-white/80">
                                {smeltDraftPanel.data.combinedPreview || '（空）'}
                              </pre>
                            </div>
                            <button
                              type="button"
                              disabled={smeltExecBusy || !smeltProfileKey || smeltProfiles.length === 0}
                              className={[
                                'mt-1 w-full rounded-md px-3 py-2 text-xs font-semibold transition',
                                smeltExecBusy || !smeltProfileKey || smeltProfiles.length === 0
                                  ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                  : 'border border-indigo-400/35 bg-indigo-500/20 text-indigo-100 hover:bg-indigo-500/30',
                              ].join(' ')}
                              onClick={() => {
                                if (
                                  !selected ||
                                  smeltDraftPanel.kind !== 'ok' ||
                                  smeltExecBusy ||
                                  !smeltProfileKey
                                )
                                  return
                                const ids = smeltDraftPanel.data.resolvedFiles.map((f) => f.fileId)
                                setSmeltExecPanel(null)
                                setSmeltExecBusy(true)
                                void (async () => {
                                  const r = await postSmeltExecutions(selected.id, {
                                    selectedFileIds: ids,
                                    smeltPromptProfileKey: smeltProfileKey,
                                  })
                                  setSmeltExecBusy(false)
                                  if (!r.ok) {
                                    const det =
                                      r.error.details && typeof r.error.details === 'object'
                                        ? (r.error.details as Record<string, unknown>)
                                        : null
                                    const failedFileId =
                                      det && typeof det.failedFileId === 'string' ? det.failedFileId : undefined
                                    const step = det && typeof det.step === 'string' ? det.step : undefined
                                    const modelTextPreview =
                                      det && typeof det.modelTextPreview === 'string'
                                        ? det.modelTextPreview
                                        : undefined
                                    setSmeltExecPanel({
                                      kind: 'err',
                                      code: r.error.code,
                                      message: r.error.message,
                                      step,
                                      failedFileId,
                                      modelTextPreview,
                                    })
                                    return
                                  }
                                  setSmeltExecMdView('render')
                                  setSmeltExecPanel({ kind: 'ok', data: r.data })
                                })()
                              }}
                            >
                              {smeltExecBusy ? '生成熔炼草案中…' : '生成熔炼草案'}
                            </button>
                          </div>
                        ) : null}
                        {smeltExecPanel?.kind === 'ok' ? (
                          <div className="mt-2 space-y-2 rounded-lg border border-indigo-400/30 bg-indigo-950/25 p-3 text-[11px] leading-relaxed text-indigo-100/95">
                            <div className="font-semibold text-indigo-50/95">{smeltExecPanel.data.message}</div>
                            <div className="rounded-md border border-white/10 bg-black/25 px-2 py-1.5 text-[10px] text-white/75">
                              <div>
                                熔炼配方{' '}
                                <span className="font-medium text-white">{smeltExecPanel.data.smeltPromptProfileName}</span>
                              </div>
                              <div className="mt-0.5 font-mono text-white/55">
                                key={smeltExecPanel.data.smeltPromptProfileKey} · v
                                {smeltExecPanel.data.smeltPromptProfileVersion} ·{' '}
                                {SMELT_ANALYSIS_LAYER_LABELS[smeltExecPanel.data.smeltAnalysisLayer] ||
                                  smeltExecPanel.data.smeltAnalysisLayer}
                              </div>
                              {smeltExecPanel.data.smeltPromptProfileSnapshot ? (
                                <div className="mt-1 text-[9px] text-white/40">
                                  执行时口径快照已随结果返回（focus{' '}
                                  {smeltExecPanel.data.smeltPromptProfileSnapshot.focusInstructions?.length ?? 0} 条 ·
                                  forbidden{' '}
                                  {smeltExecPanel.data.smeltPromptProfileSnapshot.forbiddenInstructions?.length ?? 0}{' '}
                                  条）
                                </div>
                              ) : null}
                            </div>
                            <div className="text-white/70">
                              共性 <span className="font-semibold text-white/90">{smeltExecPanel.data.commonPatterns.length}</span>
                              {' · '}
                              prompt 缺口 <span className="font-semibold text-white/90">{smeltExecPanel.data.promptGapHints.length}</span>
                              {' · '}
                              深挖问题{' '}
                              <span className="font-semibold text-white/90">{smeltExecPanel.data.nextMiningQuestions.length}</span>
                            </div>
                            {smeltExecPanel.data.commonPatterns.length > 0 ? (
                              <div>
                                <div className="mb-0.5 text-[10px] font-semibold text-white/45">commonPatterns</div>
                                <ul className="list-inside list-disc space-y-0.5 text-white/75">
                                  {smeltExecPanel.data.commonPatterns.map((t, i) => (
                                    <li key={`cp-${i}`}>{t}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            {smeltExecPanel.data.promptGapHints.length > 0 ? (
                              <div>
                                <div className="mb-0.5 text-[10px] font-semibold text-white/45">promptGapHints</div>
                                <ul className="list-inside list-disc space-y-0.5 text-white/75">
                                  {smeltExecPanel.data.promptGapHints.map((t, i) => (
                                    <li key={`pg-${i}`}>{t}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            {smeltExecPanel.data.nextMiningQuestions.length > 0 ? (
                              <div>
                                <div className="mb-0.5 text-[10px] font-semibold text-white/45">nextMiningQuestions</div>
                                <ul className="list-inside list-disc space-y-0.5 text-white/75">
                                  {smeltExecPanel.data.nextMiningQuestions.map((t, i) => (
                                    <li key={`nq-${i}`}>{t}</li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                            <div>
                              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-white/40">
                                smeltMarkdown
                              </div>
                              <div className="mb-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSmeltExecMdView('render')}
                                  className={[
                                    'rounded-md px-2 py-1 text-[10px] font-semibold',
                                    smeltExecMdView === 'render'
                                      ? 'bg-cyan-500/25 text-cyan-100'
                                      : 'border border-white/15 bg-white/5 text-white/65 hover:bg-white/10',
                                  ].join(' ')}
                                >
                                  渲染
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSmeltExecMdView('raw')}
                                  className={[
                                    'rounded-md px-2 py-1 text-[10px] font-semibold',
                                    smeltExecMdView === 'raw'
                                      ? 'bg-cyan-500/25 text-cyan-100'
                                      : 'border border-white/15 bg-white/5 text-white/65 hover:bg-white/10',
                                  ].join(' ')}
                                >
                                  Raw
                                </button>
                              </div>
                              <div className="max-h-48 min-h-0 overflow-y-auto rounded-md border border-white/10 bg-black/35 p-2">
                                <ResearchRunContentPanel
                                  view={smeltExecMdView}
                                  markdown={smeltExecPanel.data.smeltMarkdown}
                                />
                              </div>
                            </div>
                          </div>
                        ) : null}
                        {smeltExecPanel?.kind === 'err' ? (
                          <div className="mt-2 space-y-1 rounded-lg border border-red-400/30 bg-red-950/25 p-3 text-[11px] leading-relaxed text-red-100/95">
                            <div className="font-semibold text-red-50/95">{smeltExecPanel.code}</div>
                            {smeltExecPanel.step ? (
                              <div className="text-[10px] text-red-200/85">步骤：{smeltExecPanel.step}</div>
                            ) : null}
                            <div className="text-red-100/90">{smeltExecPanel.message}</div>
                            {smeltExecPanel.failedFileId ? (
                              <div className="text-[10px] text-red-200/90">
                                失败 fileId：<span className="font-mono">{smeltExecPanel.failedFileId}</span>
                              </div>
                            ) : null}
                            {smeltExecPanel.modelTextPreview ? (
                              <div>
                                <div className="mb-0.5 text-[10px] text-white/45">模型输出片段（解析失败时）</div>
                                <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap break-words rounded border border-white/10 bg-black/40 p-2 font-mono text-[9px] text-white/70">
                                  {smeltExecPanel.modelTextPreview}
                                </pre>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        {smeltDraftPanel?.kind === 'err' ? (
                          <div className="mt-2 space-y-1 rounded-lg border border-red-400/30 bg-red-950/25 p-3 text-[11px] leading-relaxed text-red-100/95">
                            <div className="font-semibold text-red-50/95">{smeltDraftPanel.code}</div>
                            {smeltDraftPanel.step ? (
                              <div className="text-[10px] text-red-200/85">步骤：{smeltDraftPanel.step}</div>
                            ) : null}
                            <div className="text-red-100/90">{smeltDraftPanel.message}</div>
                            {smeltDraftPanel.failedFileId ? (
                              <div className="text-[10px] text-red-200/90">
                                失败 fileId：<span className="font-mono">{smeltDraftPanel.failedFileId}</span>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                      <div className="min-h-0 rounded-lg border border-white/10 bg-black/20 p-3">
                        <div className="text-xs font-semibold text-white/75">正文预览</div>
                        {!remotePreviewId && (
                          <div className="mt-2 text-sm text-white/45">点击左侧文件加载 Markdown。</div>
                        )}
                        {remotePreviewId && remotePreviewLoading && (
                          <div className="mt-2 text-sm text-white/55">加载正文中…</div>
                        )}
                        {remotePreviewErr && !remotePreviewLoading && (
                          <div className="mt-2 text-sm text-red-300">{remotePreviewErr}</div>
                        )}
                        {remotePreviewId && !remotePreviewLoading && !remotePreviewErr && remotePreviewPayload && (
                          <>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => setRemoteMdView('render')}
                                className={[
                                  'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                                  remoteMdView === 'render'
                                    ? 'bg-cyan-500/25 text-cyan-100'
                                    : 'border border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
                                ].join(' ')}
                              >
                                Markdown 渲染
                              </button>
                              <button
                                type="button"
                                onClick={() => setRemoteMdView('raw')}
                                className={[
                                  'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                                  remoteMdView === 'raw'
                                    ? 'bg-cyan-500/25 text-cyan-100'
                                    : 'border border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
                                ].join(' ')}
                              >
                                Raw
                              </button>
                            </div>
                            <div className="mt-3 min-h-0">
                              <ResearchRunContentPanel
                                view={remoteMdView}
                                markdown={String(remotePreviewPayload.content ?? '')}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-white/40">第 1 步</div>
                    <div className="text-sm font-semibold text-white/90">最近 runs（最多 10 条）</div>
                  </div>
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
                  <p className="text-[11px] leading-relaxed text-white/45">
                    以下动作均依赖当前<strong className="text-white/65">选中 run</strong>的可用文本：右侧已加载完整正文则优先{' '}
                    <code className="text-white/55">content</code>，否则用列表 <code className="text-white/55">summary</code>。
                  </p>
                  {activeRun && canManualIngest && (
                    <p className="mt-1 text-[11px] text-cyan-200/70">
                      当前可用约 {activeRunSourceText.length} 字
                      {activeRunFullContent ? '（完整 content）' : '（列表 summary）'}
                    </p>
                  )}

                  <div className="mt-4 rounded-md border border-amber-400/25 bg-amber-500/[0.08] p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/80">第 3 步</div>
                    <div className="mt-0.5 text-xs font-semibold text-amber-100">沉淀为原矿（本地归档）</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                      写入 <code className="text-white/55">rawMineArchives.json</code>，含 Markdown 与派生 JSON；同 job+run 不重复。
                    </p>
                    <div className="mt-2">
                      <button
                        type="button"
                        disabled={!canManualIngest || rawArchiveBusy}
                        onClick={() => void onArchiveRawMine()}
                        className="rounded-lg border border-amber-400/40 bg-amber-500/25 px-4 py-2 text-sm font-semibold text-amber-50 hover:bg-amber-500/35 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {rawArchiveBusy ? '归档中…' : '归档为原矿'}
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 rounded-md border border-white/10 bg-black/30 p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-white/40">第 4 步</div>
                    <div className="mt-0.5 text-xs font-semibold text-white/75">从当前结果派生候选（非自动）</div>
                    <p className="mt-1 text-[11px] leading-relaxed text-white/42">
                      后续动作，与「归档」独立；三者皆写入本地草稿。
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!canManualIngest}
                        onClick={ingestResearchTopic}
                        className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/75 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        生成选题候选
                      </button>
                      <button
                        type="button"
                        disabled={!canManualIngest}
                        onClick={ingestRuleDraft}
                        className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/75 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        生成规则候选
                      </button>
                      <button
                        type="button"
                        disabled={!canManualIngest}
                        onClick={ingestTemplateDraft}
                        className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/75 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        生成模板候选
                      </button>
                    </div>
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
                    {props.onOpenRawMineArchives && (
                      <button
                        type="button"
                        onClick={props.onOpenRawMineArchives}
                        className="text-cyan-200/90 underline decoration-cyan-500/40 hover:text-cyan-100"
                      >
                        打开原矿档案库
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,42%)_minmax(0,58%)]">
                  <div className="space-y-2">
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
                          <div className="min-w-0 truncate text-sm font-semibold">{r.runId || '—'}</div>
                          <div className="shrink-0 text-xs text-white/60">{r.status || '-'}</div>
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
                          <div
                            className="mt-2 line-clamp-4 whitespace-pre-wrap break-words text-sm text-white/75"
                            title={r.summary}
                          >
                            {r.summary}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>

                  <div className="min-h-0 rounded-lg border border-white/10 bg-black/20 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-medium uppercase tracking-wide text-white/35">与 run 同步</div>
                        <div className="text-xs font-semibold text-white/85">Run 正文（按需加载）</div>
                        <div className="mt-0.5 text-[10px] text-white/40">可与上方「第 2 步」远端 md 对照阅读</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!canOpenRunDetail}
                          onClick={() => {
                            if (!selected || !selectedRunId || !props.onOpenRunDetail) return
                            props.onOpenRunDetail(selected.id, selectedRunId)
                          }}
                          className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          打开详情
                        </button>
                        {canOpenRunDetail && selected ? (
                          <a
                            href={researchRunDetailPath(selected.id, selectedRunId)}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10"
                          >
                            新标签打开
                          </a>
                        ) : (
                          <span className="cursor-not-allowed rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/40">
                            新标签打开
                          </span>
                        )}
                      </div>
                    </div>
                    {!selectedRunId && (
                      <div className="mt-2 text-sm text-white/50">点击左侧一条 run 查看完整正文。</div>
                    )}
                    {selectedRunId && (
                      <>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <span className="text-[11px] text-white/45">runId</span>
                          <code className="truncate text-[11px] text-cyan-100/90">{selectedRunId}</code>
                        </div>
                        {loadedRunContent && (
                          <div className="mt-2 space-y-1 text-[11px] leading-relaxed text-white/50">
                            {loadedRunContent.sessionKey != null && loadedRunContent.sessionKey !== '' && (
                              <div>
                                <span className="text-white/40">sessionKey</span>{' '}
                                <code className="text-white/65">{String(loadedRunContent.sessionKey)}</code>
                              </div>
                            )}
                            {loadedRunContent.contentSource != null && loadedRunContent.contentSource !== '' && (
                              <div>
                                <span className="text-white/40">contentSource</span>{' '}
                                <code className="text-white/65">{String(loadedRunContent.contentSource)}</code>
                              </div>
                            )}
                            {typeof loadedRunContent.contentLength === 'number' && (
                              <div>
                                <span className="text-white/40">contentLength</span>{' '}
                                {loadedRunContent.contentLength}
                              </div>
                            )}
                            {typeof loadedRunContent.ts === 'number' && (
                              <div>
                                <span className="text-white/40">ts</span> {loadedRunContent.ts}
                              </div>
                            )}
                            {typeof loadedRunContent.summary === 'string' && loadedRunContent.summary.trim() && (
                              <div className="border-t border-white/10 pt-2 text-white/60">
                                <span className="text-white/40">summary（接口）</span>
                                <div className="mt-1 whitespace-pre-wrap text-white/75">{loadedRunContent.summary}</div>
                              </div>
                            )}
                          </div>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setRunBodyView('render')}
                            className={[
                              'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                              runBodyView === 'render'
                                ? 'bg-cyan-500/25 text-cyan-100'
                                : 'border border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
                            ].join(' ')}
                          >
                            Markdown 渲染
                          </button>
                          <button
                            type="button"
                            onClick={() => setRunBodyView('raw')}
                            className={[
                              'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                              runBodyView === 'raw'
                                ? 'bg-cyan-500/25 text-cyan-100'
                                : 'border border-white/15 bg-white/5 text-white/70 hover:bg-white/10',
                            ].join(' ')}
                          >
                            Raw Markdown
                          </button>
                        </div>
                        {runContentLoading && (
                          <div className="mt-3 text-sm text-white/60">正在加载完整正文…</div>
                        )}
                        {runContentErr && !runContentLoading && (
                          <div className="mt-3 rounded-lg border border-red-400/25 bg-red-500/10 p-3 text-sm text-red-200">
                            <div>
                              {runContentErr.code}: {runContentErr.message}
                            </div>
                            {runContentErr.details !== undefined && (
                              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-red-100/85">
                                {typeof runContentErr.details === 'string'
                                  ? runContentErr.details
                                  : JSON.stringify(runContentErr.details, null, 2)}
                              </pre>
                            )}
                          </div>
                        )}
                        {!runContentLoading && !runContentErr && loadedRunContent && (
                          <div className="mt-3 min-h-0">
                            <ResearchRunContentPanel
                              view={runBodyView}
                              markdown={String(loadedRunContent.content ?? '')}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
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

