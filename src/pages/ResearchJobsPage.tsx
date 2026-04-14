import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ResearchTopicCandidateDraft,
  RuleCandidateDraft,
  TemplateCandidateDraft,
} from '../domain/models'
import type { ContentDimensionSchema } from '../domain/contentDimensionSchema'
import type {
  MiningPromptRefinementProfile,
  MiningPromptRefinementResult,
} from '../domain/miningPromptRefinementProfile'
import type { MiningPromptCandidate } from '../domain/miningPromptCandidate'
import type { EvaluationBenchmarkSet } from '../domain/evaluationBenchmarkSet'
import type { CorpusQueryItem } from '../domain/corpusSource'
import type { MiningPromptBenchmarkRun } from '../domain/miningPromptBenchmarkRun'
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
import { openMiningPresetDetailInNewTab } from '../lib/miningPresetDeepLink'
import { getResearchJobScheduleDisplay } from '../lib/researchJobScheduleDisplay'
import { pickResearchRunBodyMarkdown } from '../lib/researchRunContentBody'
import { deriveResearchJobsWorkflowSuggestion } from '../lib/researchWorkflowSuggestions'
import {
  isResearchSaveDirFormatValid,
  slugifyResearchSaveDirFromName,
} from '../lib/researchSaveDir'
import { ResearchRunContentPanel, type RunBodyView } from '../components/ResearchRunContentPanel'
import { researchRunDetailPath } from './ResearchRunDetailPage'
import {
  createJob,
  createMiningPromptCandidate,
  createRawMineArchive,
  cronStatus,
  deleteJob,
  getMiningPromptBenchmarkRun,
  getMiningPromptCandidate,
  getIngestAudit,
  getIngestReceipt,
  getRemoteRawMdContent,
  getResearchRunContent,
  getLocalRawMdContent,
  listCorpusSources,
  listEvaluationBenchmarkSets,
  listJobs,
  listMiningPresets,
  listLocalRawMdFiles,
  migrateLocalRawToPrimary,
  listRemoteRawMdFiles,
  listResearchPresets,
  listRuns,
  listContentDimensionSchemas,
  listMiningPromptRefinementProfiles,
  listSmeltPromptProfiles,
  archiveMiningPromptCandidate,
  createMiningPresetDraftFromCandidate,
  markMiningPromptCandidateAsCandidate,
  patchJob,
  postMiningPromptBenchmarkRun,
  postMiningPromptRefinement,
  publishMiningPromptCandidate,
  postSmeltDrafts,
  postSmeltExecutions,
  queryCorpusSource,
  runJob,
  type CorpusSource,
  type MiningPreset,
  type SmeltDraftsResult,
  type SmeltExecutionResult,
  type SmeltInputPayload,
  type RemoteRawMdContentPayload,
  type RemoteRawMdFileRow,
  type RemoteRawMdListPayload,
  type LocalRawMdListPayload,
  type ResearchJob,
  type ResearchPresetMeta,
  type IngestAuditPayload,
  type IngestReceiptPayload,
  type ResearchRunContentPayload,
  type ResearchRunItem,
} from '../services/research/client'

const SMELT_PROFILE_LS_PREFIX = 'storyforge.lab.smeltPromptProfileKey.byJob.'
const CDS_SCHEMA_LS_PREFIX = 'storyforge.lab.contentDimensionSchemaKey.byJob.'
const REFINEMENT_PROFILE_LS_PREFIX = 'storyforge.lab.miningPromptRefinementProfileKey.byJob.'
const MINING_PROMPT_CANDIDATE_LS_PREFIX = 'storyforge.lab.miningPromptCandidateKey.byJob.'

/** 调试源（OpenClaw Admin 原矿）勾选 + 语料勾选合计上限（与 server/researchApi.mjs 一致） */
const SMELT_COMBINED_MAX_FILES = 20
const SMELT_PICK_LIMIT_HINT = `OpenClaw 调试原矿与语料文件合计最多 ${SMELT_COMBINED_MAX_FILES} 条。`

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

function remoteFilesFromPayload(d: RemoteRawMdListPayload | LocalRawMdListPayload | null): RemoteRawMdFileRow[] {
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
  onOpenContentDimensionSchemas?: () => void
  onOpenMiningPromptRefinementProfiles?: () => void
  onOpenMiningPromptRefinementConsole?: () => void
  onOpenMiningPromptCandidates?: () => void
  onOpenEvaluationBenchmarkSets?: () => void
  onOpenCorpusSources?: () => void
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

  /** 原矿/预览等异步完成时对照：丢弃切换任务后迟到的响应，避免串任务 UI */
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId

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

  /** OpenClaw Admin 原矿浏览（调试）：仅内存状态，不做熔炼持久化 */
  const [remoteRawOpen, setRemoteRawOpen] = useState(false)
  const [remoteRawLoading, setRemoteRawLoading] = useState(false)
  const [remoteRawErr, setRemoteRawErr] = useState('')
  const [remoteRawList, setRemoteRawList] = useState<RemoteRawMdListPayload | null>(null)
  const [localIngestAudit, setLocalIngestAudit] = useState<IngestAuditPayload | null>(null)
  const [localIngestAuditLoading, setLocalIngestAuditLoading] = useState(false)
  const [localIngestAuditErr, setLocalIngestAuditErr] = useState('')
  const [localIngestReceipt, setLocalIngestReceipt] = useState<IngestReceiptPayload | null>(null)
  const [localIngestReceiptLoading, setLocalIngestReceiptLoading] = useState(false)
  const [localIngestReceiptErr, setLocalIngestReceiptErr] = useState('')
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
  const [cdsSchemas, setCdsSchemas] = useState<ContentDimensionSchema[]>([])
  const [cdsSchemasLoading, setCdsSchemasLoading] = useState(false)
  const [cdsSchemaKey, setCdsSchemaKey] = useState('')
  const [refinementProfiles, setRefinementProfiles] = useState<MiningPromptRefinementProfile[]>([])
  const [refinementProfilesLoading, setRefinementProfilesLoading] = useState(false)
  const [refinementProfileKey, setRefinementProfileKey] = useState('')
  const [refinementBusy, setRefinementBusy] = useState(false)
  const [refinementPanel, setRefinementPanel] = useState<
    | { kind: 'ok'; data: MiningPromptRefinementResult }
    | { kind: 'err'; code: string; message: string; modelTextPreview?: string }
    | null
  >(null)
  const [refinementMdView, setRefinementMdView] = useState<RunBodyView>('render')
  const [publishedBenchmarkSets, setPublishedBenchmarkSets] = useState<EvaluationBenchmarkSet[]>([])
  const [benchmarkSetKeyPick, setBenchmarkSetKeyPick] = useState('')
  const [linkedCandidate, setLinkedCandidate] = useState<MiningPromptCandidate | null>(null)
  const [linkedCandidateLoading, setLinkedCandidateLoading] = useState(false)
  const [saveCandidateBusy, setSaveCandidateBusy] = useState(false)
  const [benchmarkRunBusy, setBenchmarkRunBusy] = useState(false)
  const [gateBusy, setGateBusy] = useState(false)
  const [miningPresetDraftBusy, setMiningPresetDraftBusy] = useState(false)
  const [lastBenchmarkRun, setLastBenchmarkRun] = useState<MiningPromptBenchmarkRun | null>(null)
  const [remotePreviewId, setRemotePreviewId] = useState<string | null>(null)
  const [remotePreviewLoading, setRemotePreviewLoading] = useState(false)
  const [remotePreviewErr, setRemotePreviewErr] = useState('')
  const [remotePreviewPayload, setRemotePreviewPayload] = useState<RemoteRawMdContentPayload | null>(null)
  const [remoteMdView, setRemoteMdView] = useState<RunBodyView>('render')
  const [rawMineSource, setRawMineSource] = useState<'local' | 'admin'>('local')
  /** 原矿真源自动刷新窗口：用于 ingest 异步落盘后自动可见（无需用户“恢复/刷新”） */
  const [rawMineAutoRefreshUntilMs, setRawMineAutoRefreshUntilMs] = useState<number>(0)
  const [rawMineMigrateBusy, setRawMineMigrateBusy] = useState(false)

  const [miningPresetsAll, setMiningPresetsAll] = useState<MiningPreset[]>([])
  const [miningPresetsListLoadOk, setMiningPresetsListLoadOk] = useState(false)
  const [corpusSourcesAll, setCorpusSourcesAll] = useState<CorpusSource[]>([])
  const [corpusSourceKeyPick, setCorpusSourceKeyPick] = useState('')
  const [corpusQueryText, setCorpusQueryText] = useState('')
  const [corpusQueryBusy, setCorpusQueryBusy] = useState(false)
  const [corpusQueryErr, setCorpusQueryErr] = useState('')
  const [corpusQueryItems, setCorpusQueryItems] = useState<CorpusQueryItem[]>([])
  const [corpusCheckedPaths, setCorpusCheckedPaths] = useState<Set<string>>(() => new Set())
  const [smeltDraftCorpusAttach, setSmeltDraftCorpusAttach] = useState<{
    corpusSourceKey: string
    relativePaths: string[]
  } | null>(null)
  const [filePickLimitErr, setFilePickLimitErr] = useState('')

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

  const selectedCdsSchema = useMemo(
    () => cdsSchemas.find((s) => s.key === cdsSchemaKey) || null,
    [cdsSchemas, cdsSchemaKey],
  )

  const selectedRefinementProfile = useMemo(
    () => refinementProfiles.find((p) => p.key === refinementProfileKey) || null,
    [refinementProfiles, refinementProfileKey],
  )

  const corpusPublished = useMemo(
    () => corpusSourcesAll.filter((c) => c.status === 'published'),
    [corpusSourcesAll],
  )

  const selectedMiningPreset = useMemo(() => {
    if (!selected?.presetKey) return null
    return miningPresetsAll.find((p) => p.key === selected.presetKey) || null
  }, [miningPresetsAll, selected?.presetKey])

  const selectedScheduleDisplay = useMemo(
    () =>
      selected
        ? getResearchJobScheduleDisplay({
            scheduleType: selected.scheduleType,
            scheduleValue: selected.scheduleValue,
            timezone: selected.timezone,
          })
        : null,
    [selected?.id, selected?.scheduleType, selected?.scheduleValue, selected?.timezone],
  )

  /** Admin 列表若带 jobId，则与当前选中任务比对，避免迟到的列表响应串任务 */
  const remoteRawListMatchesJob = useMemo(() => {
    if (!remoteRawList || !selected) return true
    const j = String(remoteRawList.jobId ?? '').trim()
    return !j || j === selected.id
  }, [remoteRawList, selected?.id])

  const smeltFilePickTotal = remoteCheckedIds.size + corpusCheckedPaths.size

  const oreSmeltAnchorRef = useRef<HTMLDivElement | null>(null)
  const smeltDraftBtnRef = useRef<HTMLButtonElement | null>(null)
  const smeltExecBtnRef = useRef<HTMLButtonElement | null>(null)
  const refinementBtnRef = useRef<HTMLButtonElement | null>(null)
  const saveCandidateBtnRef = useRef<HTMLButtonElement | null>(null)
  const benchmarkBtnRef = useRef<HTMLButtonElement | null>(null)
  const markCandidateBtnRef = useRef<HTMLButtonElement | null>(null)
  const publishBtnRef = useRef<HTMLButtonElement | null>(null)
  const presetDraftBtnRef = useRef<HTMLButtonElement | null>(null)

  const publishedCandidateHasPresetDraft = useMemo(() => {
    if (!linkedCandidate || linkedCandidate.status !== 'published') return false
    if (!miningPresetsListLoadOk) return false
    const ck = String(linkedCandidate.key || '').trim()
    if (!ck) return false
    return miningPresetsAll.some((p) => String(p.sourceMiningPromptCandidateKey || '').trim() === ck)
  }, [linkedCandidate, miningPresetsAll, miningPresetsListLoadOk])

  const researchWorkflowSuggestion = useMemo(
    () =>
      deriveResearchJobsWorkflowSuggestion({
        hasJob: !!selected,
        inputTotal: smeltFilePickTotal,
        smeltDraftOk: smeltDraftPanel?.kind === 'ok',
        smeltDraftBusy,
        smeltExecOk: smeltExecPanel?.kind === 'ok',
        smeltExecBusy,
        refinementOk: refinementPanel?.kind === 'ok',
        refinementBusy,
        linkedCandidate,
        linkedCandidateLoading,
        saveCandidateBusy,
        benchmarkRunBusy,
        gateBusy,
        miningPresetDraftBusy,
        smeltProfileKey,
        cdsSchemaKey,
        refinementProfileKey,
        hasSmeltProfiles: smeltProfiles.length > 0,
        hasCdsSchemas: cdsSchemas.length > 0,
        hasRefinementProfiles: refinementProfiles.length > 0,
        refinementBaselineReady:
          !!selected?.presetKey && !!String(selectedMiningPreset?.prompt || '').trim(),
        hasOpenMiningPresets: !!props.onOpenMiningPresets,
        publishedCandidateHasPresetDraft,
      }),
    [
      selected,
      smeltFilePickTotal,
      smeltDraftPanel,
      smeltDraftBusy,
      smeltExecPanel,
      smeltExecBusy,
      refinementPanel,
      refinementBusy,
      linkedCandidate,
      linkedCandidateLoading,
      saveCandidateBusy,
      benchmarkRunBusy,
      gateBusy,
      miningPresetDraftBusy,
      smeltProfileKey,
      cdsSchemaKey,
      refinementProfileKey,
      smeltProfiles.length,
      cdsSchemas.length,
      refinementProfiles.length,
      selected?.presetKey,
      selectedMiningPreset?.prompt,
      props.onOpenMiningPresets,
      publishedCandidateHasPresetDraft,
    ],
  )

  const runResearchWorkflowPrimary = useCallback(() => {
    const a = researchWorkflowSuggestion.primaryAction
    const scrollToOreSmelt = () => {
      setRemoteRawOpen(true)
      const tryScroll = () => {
        oreSmeltAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(tryScroll)
      })
    }
    switch (a) {
      case 'scroll_ore_smelt':
        scrollToOreSmelt()
        return
      case 'click_smelt_draft':
        smeltDraftBtnRef.current?.click()
        return
      case 'click_smelt_exec':
        smeltExecBtnRef.current?.click()
        return
      case 'click_refinement':
        refinementBtnRef.current?.click()
        return
      case 'click_save_candidate':
        saveCandidateBtnRef.current?.click()
        return
      case 'click_benchmark':
        benchmarkBtnRef.current?.click()
        return
      case 'click_mark_candidate':
        markCandidateBtnRef.current?.click()
        return
      case 'click_publish_candidate':
        publishBtnRef.current?.click()
        return
      case 'click_create_preset_draft':
        presetDraftBtnRef.current?.click()
        return
      case 'open_mining_presets':
        props.onOpenMiningPresets?.()
        return
      case 'open_mining_candidates':
        props.onOpenMiningPromptCandidates?.()
        return
      default:
        return
    }
  }, [
    researchWorkflowSuggestion.primaryAction,
    props.onOpenMiningPresets,
    props.onOpenMiningPromptCandidates,
  ])

  const runResearchWorkflowSecondary = useCallback(() => {
    const s = researchWorkflowSuggestion.secondary
    if (!s) return
    if (s.action === 'open_mining_presets') props.onOpenMiningPresets?.()
    if (s.action === 'open_mining_candidates') props.onOpenMiningPromptCandidates?.()
  }, [
    researchWorkflowSuggestion.secondary,
    props.onOpenMiningPresets,
    props.onOpenMiningPromptCandidates,
  ])

  const refreshLinkedCandidate = useCallback(async () => {
    if (!selectedId) {
      setLinkedCandidate(null)
      setLastBenchmarkRun(null)
      return
    }
    let savedKey = ''
    try {
      savedKey = localStorage.getItem(`${MINING_PROMPT_CANDIDATE_LS_PREFIX}${selectedId}`)?.trim() || ''
    } catch {
      savedKey = ''
    }
    if (!savedKey) {
      setLinkedCandidate(null)
      setLastBenchmarkRun(null)
      return
    }
    setLinkedCandidateLoading(true)
    const r = await getMiningPromptCandidate(savedKey)
    setLinkedCandidateLoading(false)
    if (!r.ok) {
      setLinkedCandidate(null)
      setLastBenchmarkRun(null)
      return
    }
    const c = r.data.candidate
    setLinkedCandidate(c)
    if (c.latestBenchmarkRunId) {
      const br = await getMiningPromptBenchmarkRun(c.latestBenchmarkRunId)
      if (br.ok) setLastBenchmarkRun(br.data.run)
      else setLastBenchmarkRun(null)
    } else {
      setLastBenchmarkRun(null)
    }
  }, [selectedId])

  useEffect(() => {
    void refreshLinkedCandidate()
  }, [refreshLinkedCandidate])

  const refreshMiningPresetsAll = useCallback(async () => {
    const pm = await listMiningPresets()
    if (pm.ok) {
      setMiningPresetsAll(pm.data.items || [])
      setMiningPresetsListLoadOk(true)
    } else {
      setMiningPresetsAll([])
      setMiningPresetsListLoadOk(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const r = await listEvaluationBenchmarkSets()
      if (cancelled || !r.ok) return
      const pub = (r.data.items || []).filter((x) => x.status === 'published')
      setPublishedBenchmarkSets(pub)
      setBenchmarkSetKeyPick((cur) => {
        if (cur && pub.some((x) => x.key === cur)) return cur
        const baseline = pub.find((x) => x.key === 'content_mining_benchmark_baseline_v1')
        return baseline?.key || pub[0]?.key || ''
      })
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!selectedId) {
      setSmeltProfiles([])
      setSmeltProfileKey('')
      setCdsSchemas([])
      setCdsSchemaKey('')
      setRefinementProfiles([])
      setRefinementProfileKey('')
      setRefinementPanel(null)
      return
    }
    setRefinementPanel(null)
    setSmeltProfiles([])
    setCdsSchemas([])
    setRefinementProfiles([])
    let cancelled = false
    setSmeltProfilesLoading(true)
    setCdsSchemasLoading(true)
    setRefinementProfilesLoading(true)
    void (async () => {
      const [rSmelt, rCds, rRef] = await Promise.all([
        listSmeltPromptProfiles(),
        listContentDimensionSchemas(),
        listMiningPromptRefinementProfiles(),
      ])
      if (cancelled) return
      setSmeltProfilesLoading(false)
      setCdsSchemasLoading(false)
      setRefinementProfilesLoading(false)
      if (!rSmelt.ok) {
        setSmeltProfiles([])
        setSmeltProfileKey('')
      } else {
        const published = (rSmelt.data.items || []).filter((p) => p.status === 'published')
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
      }
      if (!rCds.ok) {
        setCdsSchemas([])
        setCdsSchemaKey('')
      } else {
        const publishedCds = (rCds.data.items || []).filter((s) => s.status === 'published')
        setCdsSchemas(publishedCds)
        const lsCds = `${CDS_SCHEMA_LS_PREFIX}${selectedId}`
        try {
          const savedCds = typeof localStorage !== 'undefined' ? localStorage.getItem(lsCds) : null
          const pickCds =
            savedCds && publishedCds.some((s) => s.key === savedCds) ? savedCds : publishedCds[0]?.key || ''
          setCdsSchemaKey(pickCds)
          if (typeof localStorage !== 'undefined' && pickCds && savedCds !== pickCds) {
            localStorage.setItem(lsCds, pickCds)
          }
        } catch {
          const pickCds = publishedCds[0]?.key || ''
          setCdsSchemaKey(pickCds)
        }
      }
      if (!rRef.ok) {
        setRefinementProfiles([])
        setRefinementProfileKey('')
      } else {
        const publishedRef = (rRef.data.items || []).filter((p) => p.status === 'published')
        setRefinementProfiles(publishedRef)
        const lsRef = `${REFINEMENT_PROFILE_LS_PREFIX}${selectedId}`
        try {
          const savedRef = typeof localStorage !== 'undefined' ? localStorage.getItem(lsRef) : null
          const pickRef =
            savedRef && publishedRef.some((p) => p.key === savedRef) ? savedRef : publishedRef[0]?.key || ''
          setRefinementProfileKey(pickRef)
          if (typeof localStorage !== 'undefined' && pickRef && savedRef !== pickRef) {
            localStorage.setItem(lsRef, pickRef)
          }
        } catch {
          const pickRef = publishedRef[0]?.key || ''
          setRefinementProfileKey(pickRef)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId])

  /** 列表刷新后：当前 key 若不在已发布列表中，回退到首个已发布并写回 localStorage */
  useEffect(() => {
    if (!selectedId || smeltProfilesLoading || cdsSchemasLoading || refinementProfilesLoading) return
    if (smeltProfiles.length === 0) {
      if (smeltProfileKey) setSmeltProfileKey('')
    } else if (!smeltProfileKey || !smeltProfiles.some((p) => p.key === smeltProfileKey)) {
      const pick = smeltProfiles[0].key
      setSmeltProfileKey(pick)
      try {
        localStorage.setItem(`${SMELT_PROFILE_LS_PREFIX}${selectedId}`, pick)
      } catch {
        /* ignore */
      }
    }
    if (cdsSchemas.length === 0) {
      if (cdsSchemaKey) setCdsSchemaKey('')
    } else if (!cdsSchemaKey || !cdsSchemas.some((s) => s.key === cdsSchemaKey)) {
      const pick = cdsSchemas[0].key
      setCdsSchemaKey(pick)
      try {
        localStorage.setItem(`${CDS_SCHEMA_LS_PREFIX}${selectedId}`, pick)
      } catch {
        /* ignore */
      }
    }
    if (refinementProfiles.length === 0) {
      if (refinementProfileKey) setRefinementProfileKey('')
    } else if (!refinementProfileKey || !refinementProfiles.some((p) => p.key === refinementProfileKey)) {
      const pick = refinementProfiles[0].key
      setRefinementProfileKey(pick)
      try {
        localStorage.setItem(`${REFINEMENT_PROFILE_LS_PREFIX}${selectedId}`, pick)
      } catch {
        /* ignore */
      }
    }
  }, [
    selectedId,
    smeltProfiles,
    smeltProfilesLoading,
    smeltProfileKey,
    cdsSchemas,
    cdsSchemasLoading,
    cdsSchemaKey,
    refinementProfiles,
    refinementProfilesLoading,
    refinementProfileKey,
  ])

  useEffect(() => {
    setRemoteRawOpen(false)
    setRemoteRawLoading(false)
    setRemoteRawErr('')
    setRemoteRawList(null)
    setLocalIngestAudit(null)
    setLocalIngestAuditLoading(false)
    setLocalIngestAuditErr('')
    setLocalIngestReceipt(null)
    setLocalIngestReceiptLoading(false)
    setLocalIngestReceiptErr('')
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
    setCorpusQueryText('')
    setCorpusQueryErr('')
    setCorpusQueryItems([])
    setCorpusQueryBusy(false)
    setCorpusCheckedPaths(new Set())
    setSmeltDraftCorpusAttach(null)
    setFilePickLimitErr('')
  }, [selectedId])

  const lastIngestAuditFetchedJobIdRef = useRef<string>('')
  const lastIngestReceiptFetchedJobIdRef = useRef<string>('')
  useEffect(() => {
    // 条件：本地真源列表为空时，自动拉一次 ingest 审计，辅助判断“写到哪了 vs 扫到哪了”
    if (!remoteRawOpen) return
    if (rawMineSource !== 'local') return
    if (!selected) return
    if (!remoteRawList) return
    if (!remoteRawListMatchesJob) return
    const fileCount = remoteFilesFromPayload(remoteRawList).length
    if (fileCount > 0) return

    const jobId = selected.id
    if (lastIngestAuditFetchedJobIdRef.current !== jobId) {
      lastIngestAuditFetchedJobIdRef.current = jobId
      setLocalIngestAuditLoading(true)
      setLocalIngestAuditErr('')
      setLocalIngestAudit(null)
      void (async () => {
        const r = await getIngestAudit(jobId)
        if (selectedIdRef.current !== jobId) return
        setLocalIngestAuditLoading(false)
        if (!r.ok) {
          setLocalIngestAuditErr(`${r.error.code}: ${r.error.message}`)
          return
        }
        setLocalIngestAudit(r.data as IngestAuditPayload)
      })()
    }

    if (lastIngestReceiptFetchedJobIdRef.current === jobId) return
    lastIngestReceiptFetchedJobIdRef.current = jobId
    setLocalIngestReceiptLoading(true)
    setLocalIngestReceiptErr('')
    setLocalIngestReceipt(null)
    void (async () => {
      const r = await getIngestReceipt(jobId)
      if (selectedIdRef.current !== jobId) return
      setLocalIngestReceiptLoading(false)
      if (!r.ok) {
        setLocalIngestReceiptErr(`${r.error.code}: ${r.error.message}`)
        return
      }
      setLocalIngestReceipt(r.data as IngestReceiptPayload)
    })()
  }, [remoteRawOpen, rawMineSource, selected?.id, remoteRawList, remoteRawListMatchesJob])

  async function refreshRawMineList(jobId: string) {
    setRemoteRawLoading(true)
    setRemoteRawErr('')
    const src = rawMineSource
    try {
      const r = src === 'admin' ? await listRemoteRawMdFiles(jobId) : await listLocalRawMdFiles(jobId)
      if (selectedIdRef.current !== jobId) return
      if (!r.ok) {
        setRemoteRawErr(`${r.error.code}: ${r.error.message}`)
        setRemoteRawList(null)
        return
      }
      setRemoteRawList(r.data as RemoteRawMdListPayload)
      setRemoteRawErr('')
    } finally {
      if (selectedIdRef.current === jobId) setRemoteRawLoading(false)
    }
  }

  useEffect(() => {
    if (!remoteRawOpen || !selected) {
      if (!remoteRawOpen) {
        setRemoteRawLoading(false)
      }
      return
    }
    const jobId = selected.id
    let cancelled = false
    void (async () => {
      await refreshRawMineList(jobId)
      if (cancelled) return
      if (selectedIdRef.current !== jobId) return
    })()
    return () => {
      cancelled = true
    }
  }, [remoteRawOpen, selected?.id, rawMineSource])

  useEffect(() => {
    if (!remoteRawOpen || !selected) return
    if (rawMineSource !== 'local') return
    const jobId = selected.id
    const until = rawMineAutoRefreshUntilMs
    if (!until || Date.now() > until) return
    let cancelled = false
    const timer = window.setInterval(() => {
      if (cancelled) return
      if (selectedIdRef.current !== jobId) return
      if (!remoteRawOpen) return
      if (rawMineSource !== 'local') return
      if (Date.now() > until) return
      void refreshRawMineList(jobId)
    }, 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [remoteRawOpen, selected?.id, rawMineSource, rawMineAutoRefreshUntilMs])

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
    return pickResearchRunBodyMarkdown(runContentByKey[ck]).trim()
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

  const [presetMetas, setPresetMetas] = useState<ResearchPresetMeta[]>([])
  const [presetsBusy, setPresetsBusy] = useState(true)
  const [presetsErr, setPresetsErr] = useState('')
  const [selectedPresetKey, setSelectedPresetKey] = useState('')
  const [name, setName] = useState('')
  const [saveDir, setSaveDir] = useState('')
  const [saveDirDraft, setSaveDirDraft] = useState('')
  const [saveDirBusy, setSaveDirBusy] = useState(false)
  const [scheduleType, setScheduleType] = useState<'cron' | 'every' | 'at'>('cron')
  const [scheduleValue, setScheduleValue] = useState('')
  const [timezone, setTimezone] = useState('Asia/Shanghai')
  const [createBusy, setCreateBusy] = useState(false)
  /** 「复制为新任务」后展示在新建表单顶部的轻提示（非编辑老任务） */
  const [newJobCopyBanner, setNewJobCopyBanner] = useState<null | {
    sourceId: string
    sourceName: string
    warnings: string[]
  }>(null)

  /** 与任务详情卡「执行频率」同口径：复用 getResearchJobScheduleDisplay */
  const newJobScheduleDisplay = useMemo(
    () =>
      getResearchJobScheduleDisplay({
        scheduleType,
        scheduleValue,
        timezone,
      }),
    [scheduleType, scheduleValue, timezone],
  )

  const scheduleValueFieldLabel =
    scheduleType === 'cron' ? 'Cron 表达式' : scheduleType === 'every' ? '执行间隔' : '执行时间'

  const scheduleTypeHelp =
    scheduleType === 'cron'
      ? 'Cron 当前为最小支持子集（仅 min hour * * * 且 min/hour 为数字或 *）；建议优先使用 every。'
      : scheduleType === 'every'
        ? '适合按固定间隔重复执行。填写数字 + 单位，例如 1m、30m、1h。'
        : '适合只触发一次的任务。请填写带时区偏移的完整时间，例如 2026-04-10T10:00:00+08:00。'

  const selectedPreset = useMemo(
    () => presetMetas.find((x) => x.key === selectedPresetKey) || null,
    [presetMetas, selectedPresetKey],
  )

  function applyPresetDefaults(key: string, list: ResearchPresetMeta[]) {
    const p = list.find((x) => x.key === key)
    if (!p) return
    setName(p.name)
    setSaveDir(slugifyResearchSaveDirFromName(p.name))
    setScheduleType('cron')
    setScheduleValue(p.defaultCron)
    setTimezone(p.defaultTimezone)
  }

  /** 将当前选中任务预填到右侧「新建任务」表单并进入新建态（不调后端 clone）。 */
  function applyCopiedJobToNewForm(job: ResearchJob) {
    const baseLabel = (job.name || '').trim() || job.id
    const nextName = `${baseLabel}-副本`
    const pk = (job.presetKey || '').trim()
    setSelectedPresetKey(pk || selectedPresetKey)
    setName(nextName)
    setScheduleType(job.scheduleType)
    setScheduleValue(job.scheduleValue)
    setTimezone((job.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai')
    const existingSd = (job.saveDir || '').trim()
    if (existingSd) {
      setSaveDir(existingSd)
    } else {
      const slug = slugifyResearchSaveDirFromName(nextName)
      setSaveDir(slug)
    }
    const warnings: string[] = []
    if (pk && !presetMetas.some((p) => p.key === pk)) {
      warnings.push('原任务的 presetKey 不在当前可用模板列表中，请在下拉里改选后再创建。')
    }
    const effectiveSaveDir = existingSd || slugifyResearchSaveDirFromName(nextName)
    if (!effectiveSaveDir) {
      warnings.push('未能自动生成 saveDir（名称多为中文时），请手动填写「保存目录」后再创建。')
    }
    setNewJobCopyBanner({
      sourceId: job.id,
      sourceName: baseLabel,
      warnings,
    })
    setSelectedId('')
    setErr('')
    setNote('')
    setFollowUp(null)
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
        setNote('')
        setErr(`归档失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setErr('')
      const rw = r.data.remoteRawMdWrite
      const lw = (r.data as any).localRawMdWrite as
        | { ok: true; saveDir?: string; filename?: string; relativeFilePath?: string }
        | undefined
      let remoteLine = ''
      if (rw?.ok === true) {
        remoteLine =
          `\n\n远端写入成功：\n` +
          `- filename: ${rw.filename}\n` +
          `- folderSource: ${rw.folderSource ?? '—'}\n` +
          `- folderIsFallback: ${rw.folderIsFallback ? 'true' : 'false'}\n` +
          `- folderPath: ${rw.folderPath ?? '—'}`
      } else if (rw && rw.ok === false) {
        const st =
          rw.error?.details && typeof rw.error.details === 'object' && 'status' in rw.error.details
            ? Number((rw.error.details as { status?: unknown }).status)
            : NaN
        const stText = Number.isFinite(st) ? `（HTTP ${st}）` : ''
        remoteLine =
          `\n\n远端写入失败${stText}：\n` +
          `- error.code: ${rw.error?.code ?? 'unknown'}\n` +
          `- error.message: ${rw.error?.message ?? ''}\n` +
          `（本地归档仍有效；可检查 Admin 与 OPENCLAW_ADMIN_* 配置后重试归档。）`
      }
      setNote(
        `${r.data.duplicate === true ? '已存在本地原矿档案（已覆盖更新），已尝试补写远端 .md。' : '已归档为原矿（写入本地真源目录）。'}（id=${r.data.archive.id}）。` +
          `${lw?.relativeFilePath ? `\n\n本地真源写入：\n- file: ${lw.relativeFilePath}\n- saveDir: ${lw.saveDir ?? ''}` : ''}` +
          `\n\n本地档案已更新：server/data/rawMineArchives.json。${remoteLine}`.trim(),
      )
      // 归档成功后立刻刷新本地原矿列表：让“图2”立即出现 .md
      if (remoteRawOpen && rawMineSource === 'local') {
        void refreshRawMineList(selected.id)
      }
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
      const list = r.data.items || []
      setItems(list)
      // 仅保留仍存在的选中项；不自动选中首条，以便右侧默认进入「新建任务」模式
      setSelectedId((cur) => (cur && list.some((x) => x.id === cur) ? cur : ''))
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
    let cancelled = false
    void (async () => {
      await refreshMiningPresetsAll()
      if (cancelled) return
      const cs = await listCorpusSources()
      if (cancelled) return
      if (cs.ok) setCorpusSourcesAll(cs.data.items || [])
      else setCorpusSourcesAll([])
    })()
    return () => {
      cancelled = true
    }
  }, [refreshMiningPresetsAll])

  useEffect(() => {
    if (!selectedId) {
      setCorpusSourceKeyPick('')
      return
    }
    if (corpusPublished.length === 0) {
      setCorpusSourceKeyPick('')
      return
    }
    const def = selectedMiningPreset?.defaultCorpusSourceKey?.trim()
    if (def && corpusPublished.some((c) => c.key === def)) {
      setCorpusSourceKeyPick(def)
      return
    }
    setCorpusSourceKeyPick((cur) =>
      cur && corpusPublished.some((c) => c.key === cur) ? cur : corpusPublished[0].key,
    )
  }, [selectedId, corpusPublished, selectedMiningPreset?.defaultCorpusSourceKey])

  useEffect(() => {
    if (selectedId) refreshRuns(selectedId)
  }, [selectedId])

  useEffect(() => {
    if (!selected) return
    setSaveDirDraft((selected.saveDir || '').trim())
  }, [selected?.id, selected?.saveDir])

  async function onCreate() {
    setErr('')
    setNote('')
    setFollowUp(null)
    if (!selectedPresetKey.trim()) return setErr('请先选择研究模板（presetKey）。')
    const nm = name.trim()
    if (!nm) return setErr('name 不能为空。')
    const sv = scheduleValue.trim()
    if (!sv) return setErr('scheduleValue 不能为空。')
    const tz = timezone.trim() || 'Asia/Shanghai'

    setCreateBusy(true)
    setNote('正在创建任务…')
    try {
      const r = await createJob({
        presetKey: selectedPresetKey,
        name: nm,
        ...(saveDir.trim() ? { saveDir: saveDir.trim() } : {}),
        scheduleType,
        scheduleValue: sv,
        timezone: tz,
      })
      if (!r.ok) {
        setNote('')
        return setErr(`创建任务失败：${r.error.code}: ${r.error.message}`)
      }
      setNewJobCopyBanner(null)
      setErr('')
      setNote(r.data.note || '已创建。')
      const newId = r.data.job?.id?.trim() || ''
      await refresh()
      if (newId) setSelectedId(newId)
    } finally {
      setCreateBusy(false)
    }
  }

  async function onToggleEnabled(job: ResearchJob) {
    setErr('')
    setNote('')
    setFollowUp(null)
    const r = await patchJob(job.id, { enabled: !job.enabled })
    if (!r.ok) return setErr(`更新任务失败：${r.error.code}: ${r.error.message}`)
    await refresh()
  }

  async function onSaveSaveDir() {
    if (!selected) return
    setErr('')
    setNote('')
    setFollowUp(null)
    const next = saveDirDraft.trim().toLowerCase()
    if (!isResearchSaveDirFormatValid(next)) {
      return setErr(
        '保存目录格式无效：须为目录分组标识（小写英文、数字、_、-），不能含 /、\\、.. 或服务器绝对路径。',
      )
    }
    setSaveDirBusy(true)
    try {
      const r = await patchJob(selected.id, { saveDir: next })
      if (!r.ok) return setErr(`更新保存目录失败：${r.error.code}: ${r.error.message}`)
      setNote('已更新保存目录（saveDir）；执行层目录由 OpenClaw Admin 解析为安全路径。')
      await refresh()
    } finally {
      setSaveDirBusy(false)
    }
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
      // 原矿主链路为 OpenClaw push → ingest 异步落盘；为避免用户误解为“需要手动恢复/刷新”，开启一段短期自动刷新窗口
      if (remoteRawOpen && rawMineSource === 'local') {
        setRawMineAutoRefreshUntilMs(Date.now() + 2 * 60_000)
        void refreshRawMineList(job.id)
      }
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
            onClick={() => {
              setSelectedId('')
              setErr('')
              setNote('')
              setFollowUp(null)
            }}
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
          {props.onOpenCorpusSources && (
            <button
              type="button"
              className="rounded-lg border border-teal-500/25 bg-teal-500/10 px-3 py-2 text-sm text-teal-100 hover:bg-teal-500/15"
              onClick={() => props.onOpenCorpusSources?.()}
            >
              语料来源
            </button>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.07] px-3 py-2.5 text-sm leading-relaxed text-cyan-50/95">
        <span className="font-semibold text-cyan-200/95">当前位置：</span>
        你已在<strong className="text-white/90"> 定时研究 </strong>（主实验页）。请先<strong className="text-white/90">选任务</strong>，再按下方「本页操作顺序」向下游推进。
      </div>

      <div className="rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-[11px] leading-relaxed text-white/58">
        <span className="font-semibold text-white/72">系统口径：</span>
        本页与语料来源、挖矿/熔炼/反推/候选/评测等资产共同构成<strong className="text-white/80">受控</strong>闭环：熔炼、反推、保存候选、benchmark、发布与生成
        MiningPreset 草案均为<strong className="text-white/80">显式操作</strong>，不会自动替换当前 MiningPreset。完整说明与操作对账见仓库{' '}
        <code className="rounded bg-black/40 px-1 font-mono text-[10px] text-teal-100/88">
          docs/story-forge-evolution-workflow.md
        </code>
        。
      </div>

      <div className="rounded-lg border border-violet-500/30 bg-violet-950/[0.18] px-3 py-2.5">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-violet-200/90">下一步建议</div>
        {selected ? (
          <div className="mt-0.5 text-[10px] text-white/45">
            输入 {smeltFilePickTotal} 条 · 熔矿 {smeltDraftPanel?.kind === 'ok' ? '已完成' : '未完成'} · 熔炼草案{' '}
            {smeltExecPanel?.kind === 'ok' ? '已完成' : '未完成'} · 反推 {refinementPanel?.kind === 'ok' ? '已完成' : '未完成'} ·
            候选 {linkedCandidateLoading ? '同步中…' : linkedCandidate ? linkedCandidate.status : '未关联'}
          </div>
        ) : null}
        <div className="mt-1 text-sm font-medium text-violet-50/95">{researchWorkflowSuggestion.title}</div>
        <p className="mt-1 text-[11px] leading-relaxed text-white/62">{researchWorkflowSuggestion.description}</p>
        {researchWorkflowSuggestion.blockedReason && !researchWorkflowSuggestion.isAvailable ? (
          <p className="mt-1 text-[10px] text-amber-200/90">{researchWorkflowSuggestion.blockedReason}</p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={
              researchWorkflowSuggestion.primaryAction === 'none' ||
              (!researchWorkflowSuggestion.isAvailable &&
                researchWorkflowSuggestion.primaryAction !== 'scroll_ore_smelt')
            }
            onClick={runResearchWorkflowPrimary}
            className={[
              'rounded-md px-3 py-1.5 text-xs font-semibold transition',
              researchWorkflowSuggestion.primaryAction === 'none' ||
              (!researchWorkflowSuggestion.isAvailable &&
                researchWorkflowSuggestion.primaryAction !== 'scroll_ore_smelt')
                ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                : 'border border-violet-400/45 bg-violet-500/25 text-violet-50 hover:bg-violet-500/35',
            ].join(' ')}
          >
            {researchWorkflowSuggestion.actionLabel}
          </button>
          {researchWorkflowSuggestion.secondary ? (
            <button
              type="button"
              onClick={runResearchWorkflowSecondary}
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-white/75 hover:bg-white/10"
            >
              {researchWorkflowSuggestion.secondary.actionLabel}
            </button>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border border-white/10 bg-black/25 p-4">
        <div className="text-sm font-semibold text-white/90">本页操作顺序（下一步做什么）</div>
        <p className="mt-1 text-[11px] text-white/45">按编号在屏幕上从上到下完成即可；右侧 runs 与正文区在选中任务后出现。</p>
        <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2 text-[11px] leading-relaxed text-amber-50/90">
          <span className="font-semibold text-amber-100/95">原矿熔炼（显式三步）：</span>
          在下方「原矿 / 熔炼」区勾选<strong className="text-white/85"> 原矿文件（默认：本地真源） </strong>和/或通过
          <strong className="text-white/85"> 语料来源（CorpusSource）检索 </strong>
          勾选本地语料文件，再选择当前使用的<strong className="text-white/90"> 已发布内容维度 Schema</strong>
          （扫描角度与引导问题）与<strong className="text-white/90"> 已发布熔炼 Prompt</strong>
          （SmeltPromptProfile：analysisLayer 与输出边界），最后执行「开始熔矿 / 生成熔炼草案」。同一批原矿可按不同配方重熔，得到不同口径的草案。本次结果会附带所用
          <strong className="text-white/85"> 熔炼 Prompt：name / key / version / analysisLayer</strong> 及
          <strong className="text-white/85"> 轻量 snapshot</strong>，以及
          <strong className="text-white/85"> 内容维度 schema：name / key / version</strong> 与
          <strong className="text-white/85"> 维度轻量快照</strong>（与结果区展示一致），便于复盘「这次是按什么工艺、哪套坐标系熔出来的」。
          <span className="mt-1 block text-amber-100/80">
            「挖矿 Prompt 反推执行台」里可选的熔炼历史，只在<strong className="text-amber-50">生成熔炼草案</strong>成功后写入；仅「开始熔矿」不会写入该历史。
          </span>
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
              原矿文件
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-cyan-100/65">
              点上方「<strong className="text-cyan-50">查看原矿文件</strong>」→ 默认读取本地真源目录；如需对账可切换到「调试（OpenClaw Admin）」。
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
          {props.onOpenCorpusSources && (
            <button
              type="button"
              className="rounded-md border border-teal-500/25 bg-teal-500/10 px-2.5 py-1 text-[11px] text-teal-100 hover:bg-teal-500/15"
              onClick={() => props.onOpenCorpusSources?.()}
            >
              语料来源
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
          {props.onOpenContentDimensionSchemas && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenContentDimensionSchemas?.()}
            >
              内容维度 Schema
            </button>
          )}
          {props.onOpenMiningPromptRefinementProfiles && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenMiningPromptRefinementProfiles?.()}
            >
              挖矿 Prompt 反推
            </button>
          )}
          {props.onOpenMiningPromptRefinementConsole && (
            <button
              type="button"
              className="rounded-md border border-lime-500/30 bg-lime-500/10 px-2.5 py-1 text-[11px] text-lime-100 hover:bg-lime-500/15"
              onClick={() => props.onOpenMiningPromptRefinementConsole?.()}
            >
              反推执行台
            </button>
          )}
          {props.onOpenMiningPromptCandidates && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenMiningPromptCandidates?.()}
            >
              挖矿 Prompt 候选
            </button>
          )}
          {props.onOpenEvaluationBenchmarkSets && (
            <button
              type="button"
              className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-white/80 hover:bg-white/10"
              onClick={() => props.onOpenEvaluationBenchmarkSets?.()}
            >
              评测基准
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
                    active
                      ? 'border-cyan-400/55 bg-cyan-500/[0.22] ring-1 ring-cyan-400/35 shadow-[0_0_0_1px_rgba(34,211,238,0.12)]'
                      : 'border-white/10 bg-black/20 hover:bg-black/30',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{it.name}</div>
                      <div className="mt-1 truncate text-xs text-white/60">
                        {it.scheduleType}:{it.scheduleValue} · {it.timezone}
                      </div>
                      {it.saveDir?.trim() ? (
                        <div className="mt-0.5 truncate font-mono text-[10px] text-teal-200/70">
                          saveDir: {it.saveDir}
                        </div>
                      ) : null}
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
          {!selected ? (
            <div className="rounded-xl border border-white/10 bg-black/10 p-4">
              <div className="text-sm font-semibold text-white/90">新建任务</div>
              <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                仅选 MiningPreset（presetKey）与调度字段；完整 prompt 在「挖矿模板库」编辑。左侧点一条已有任务可切换到任务详情。
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-white/45">
                调度由 <strong className="text-white/70">story-forge-lab</strong> 托管，OpenClaw 仅负责执行；推荐使用{' '}
                <strong className="text-white/70">every</strong>。
              </p>
              {newJobCopyBanner ? (
                <div
                  role="status"
                  className="mt-3 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-50/95"
                >
                  <div>
                    当前表单已从任务「{newJobCopyBanner.sourceName}」（id:{' '}
                    <span className="font-mono text-amber-100/90">{newJobCopyBanner.sourceId}</span>
                    ）复制，请确认<strong className="text-amber-100">名称</strong>与
                    <strong className="text-amber-100">保存目录</strong>
                    后点「创建」。此为<strong className="text-amber-100">新建</strong>
                    ，不会修改原任务。
                  </div>
                  {newJobCopyBanner.warnings.length > 0 ? (
                    <ul className="mt-2 list-inside list-disc space-y-1 text-amber-100/85">
                      {newJobCopyBanner.warnings.map((w, i) => (
                        <li key={`${i}:${w}`}>{w}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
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
                    // 从「复制为新任务」进入时保留已复制的名称/调度/saveDir，仅切换 presetKey
                    if (!newJobCopyBanner) applyPresetDefaults(k, presetMetas)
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
              <label className="space-y-1 sm:col-span-2">
                <div className="text-xs text-white/60">保存目录（saveDir）</div>
                <input
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/20"
                  value={saveDir}
                  onChange={(e) => setSaveDir(e.target.value)}
                  placeholder="例：ghost_story、comic_mining"
                />
                <p className="text-[11px] leading-relaxed text-white/45">
                  目录分组标识（相对语义），由服务端映射到 workspace 下路径；<strong className="text-white/70">不是</strong>
                  服务器绝对路径。留空则按「名称」自动生成英文标识；仅允许小写字母、数字、下划线与连字符。
                </p>
              </label>
              <label className="space-y-1">
                <div className="text-xs text-white/60">执行方式</div>
                <select
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={scheduleType}
                  onChange={(e) => setScheduleType(e.target.value as 'cron' | 'every' | 'at')}
                >
                  <option value="cron">固定时间 / Cron</option>
                  <option value="every">固定间隔</option>
                  <option value="at">一次性定点</option>
                </select>
                <p className="text-[11px] leading-relaxed text-white/45">{scheduleTypeHelp}</p>
              </label>
              <label className="space-y-1 sm:col-span-2">
                <div className="text-xs text-white/60">{scheduleValueFieldLabel}</div>
                <input
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={scheduleValue}
                  onChange={(e) => setScheduleValue(e.target.value)}
                  placeholder={
                    scheduleType === 'cron'
                      ? '例：0 8 * * *'
                      : scheduleType === 'every'
                        ? '例：30m、1h'
                        : '例：2026-04-10T10:00:00+08:00'
                  }
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <div className="text-xs text-white/60">时区</div>
                <input
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                />
                <p className="text-[11px] leading-relaxed text-white/45">
                  与 Cron「每天 HH:MM」及 at 时间展示一致；一般填 Asia/Shanghai。
                </p>
              </label>
              <div className="rounded-lg border border-white/10 bg-black/25 p-3 sm:col-span-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">
                  当前调度预览
                </div>
                <p className="mt-2 text-sm font-medium leading-snug text-white/90">
                  {newJobScheduleDisplay.primary}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-white/45">{newJobScheduleDisplay.secondary}</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => onCreate()}
                disabled={createBusy || presetsBusy || Boolean(presetsErr) || !selectedPresetKey.trim()}
              >
                {createBusy ? '创建中…' : '创建'}
              </button>
            </div>
            </div>
          ) : null}

          {selected ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">研究任务</div>
                    <h2 className="mt-1 truncate text-lg font-semibold text-white">
                      {selected.name?.trim() || selected.id}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                      onClick={() => {
                        setSelectedId('')
                        setErr('')
                        setNote('')
                        setFollowUp(null)
                        setNewJobCopyBanner(null)
                      }}
                    >
                      新建任务
                    </button>
                    <button
                      type="button"
                      title="把当前任务配置预填到右侧新建表单，便于补上 saveDir 并创建新任务"
                      className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100 hover:bg-amber-500/15"
                      onClick={() => {
                        if (selected) applyCopiedJobToNewForm(selected)
                      }}
                    >
                      复制为新任务
                    </button>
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

                <div className="mt-4 rounded-lg border border-white/10 bg-black/25 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">
                    保存目录（saveDir）
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/45">
                    原矿目录分组标识（saveDir），由 OpenClaw Admin 在执行层解析为安全路径；勿填绝对路径。旧任务若为空，可在此补全后保存。
                  </p>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <label className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs text-white/60">标识</div>
                      <input
                        className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/20"
                        value={saveDirDraft}
                        onChange={(e) => setSaveDirDraft(e.target.value)}
                        placeholder="例：ghost_story"
                      />
                    </label>
                    <button
                      type="button"
                      className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={saveDirBusy}
                      onClick={() => void onSaveSaveDir()}
                    >
                      {saveDirBusy ? '保存中…' : '保存目录设置'}
                    </button>
                  </div>
                  {selected.saveDir?.trim() ? (
                    <p className="mt-2 font-mono text-[10px] text-white/40">当前：{selected.saveDir}</p>
                  ) : (
                    <p className="mt-2 text-[11px] text-amber-200/80">当前任务未返回 saveDir（可能为旧任务或 Admin 未升级）。</p>
                  )}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-teal-500/25 bg-teal-950/20 p-3 sm:col-span-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-teal-200/80">
                      使用的挖矿模板（MiningPreset）
                    </div>
                    {selected.presetKey ? (
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                        <button
                          type="button"
                          title="在新标签页直接打开该 MiningPreset 的编辑区（名称、描述、prompt 等）"
                          className="w-fit text-left text-sm font-semibold text-teal-100 underline decoration-teal-400/50 hover:text-white"
                          onClick={() => openMiningPresetDetailInNewTab(selected.presetKey)}
                        >
                          {selectedMiningPreset?.name?.trim() || selected.presetKey}
                        </button>
                        {props.onOpenMiningPresets ? (
                          <button
                            type="button"
                            className="w-fit text-left text-[11px] text-white/50 underline hover:text-white/70"
                            onClick={() => props.onOpenMiningPresets?.()}
                          >
                            在当前页打开模板库
                          </button>
                        ) : null}
                        <span className="font-mono text-[10px] text-white/40">key：{selected.presetKey}</span>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-amber-200/85">未绑定 presetKey，无法关联挖矿模板。</p>
                    )}
                  </div>

                  <div className="rounded-lg border border-white/10 bg-black/30 p-3 sm:col-span-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">执行频率</div>
                    {selectedScheduleDisplay ? (
                      <>
                        <p className="mt-2 text-sm font-medium leading-snug text-white/90">
                          {selectedScheduleDisplay.primary}
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-white/45">
                          {selectedScheduleDisplay.secondary}
                        </p>
                      </>
                    ) : null}
                    <p className="mt-2 text-[11px] leading-relaxed text-white/45">
                      调度由 <strong className="text-white/70">story-forge-lab</strong> 托管，OpenClaw 仅负责执行；推荐{' '}
                      <strong className="text-white/70">every</strong>。Cron 为最小支持子集（仅 min hour * * * 且 min/hour 为数字或 *）。
                    </p>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-black/30 p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">当前状态</div>
                    <div className="mt-2">
                      <span
                        className={[
                          'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold',
                          selected.enabled
                            ? 'bg-emerald-500/20 text-emerald-100 ring-1 ring-emerald-400/35'
                            : 'bg-white/10 text-white/65 ring-1 ring-white/15',
                        ].join(' ')}
                      >
                        {selected.enabled ? '已启用' : '已停用'}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-white/10 bg-black/30 p-3 sm:col-span-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">
                      调度状态（story-forge-lab）
                    </div>
                    <div className="mt-2 grid gap-2 text-[11px] text-white/70 sm:grid-cols-2">
                      {selected.lastTriggeredAt ? (
                        <div className="min-w-0">
                          <div className="text-white/45">上次调度触发</div>
                          <div className="mt-0.5 truncate text-white/85">
                            {Number.isFinite(Date.parse(String(selected.lastTriggeredAt)))
                              ? new Date(String(selected.lastTriggeredAt)).toLocaleString('zh-CN')
                              : String(selected.lastTriggeredAt)}
                          </div>
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <div className="text-white/45">上次调度触发</div>
                          <div className="mt-0.5 text-white/55">—</div>
                        </div>
                      )}
                      {String(selected.lastTriggerStatus || '').trim() ? (
                        <div className="min-w-0">
                          <div className="text-white/45">上次调度结果</div>
                          <div className="mt-0.5 truncate text-white/85">{String(selected.lastTriggerStatus)}</div>
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <div className="text-white/45">上次调度结果</div>
                          <div className="mt-0.5 text-white/55">—</div>
                        </div>
                      )}
                    </div>
                    {String(selected.lastTriggerError || '').trim() ? (
                      <div className="mt-2 rounded-md border border-amber-400/20 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-100/90">
                        <span className="font-semibold text-amber-100">调度错误：</span>
                        {String(selected.lastTriggerError)}
                      </div>
                    ) : null}
                    {selected.lastTriggerStatus === 'failed' &&
                    (String(selected.lastTriggerErrorStage || '').trim() ||
                      String(selected.lastTriggerErrorCode || '').trim() ||
                      selected.lastTriggerHttpStatus !== undefined ||
                      String(selected.lastTriggerRequestUrl || '').trim() ||
                      String(selected.lastTriggerTraceId || '').trim() ||
                      String(selected.lastTriggerResponseBodyPreview || '').trim()) ? (
                      <div className="mt-2 rounded-md border border-red-400/15 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-100/90">
                        <div className="font-semibold text-red-100">OpenClaw 错误细节（透传）</div>
                        <div className="mt-1 space-y-1 font-mono text-[10px] text-red-100/80">
                          {String(selected.lastTriggerErrorStage || '').trim() ? (
                            <div>errorStage: {String(selected.lastTriggerErrorStage)}</div>
                          ) : null}
                          {String(selected.lastTriggerErrorCode || '').trim() ? (
                            <div>errorCode: {String(selected.lastTriggerErrorCode)}</div>
                          ) : null}
                          {selected.lastTriggerHttpStatus !== undefined && selected.lastTriggerHttpStatus !== null ? (
                            <div>httpStatus: {String(selected.lastTriggerHttpStatus)}</div>
                          ) : null}
                          {String(selected.lastTriggerRequestUrl || '').trim() ? (
                            <div className="break-all">requestUrl: {String(selected.lastTriggerRequestUrl)}</div>
                          ) : null}
                          {String(selected.lastTriggerTraceId || '').trim() ? (
                            <div className="break-all">traceId: {String(selected.lastTriggerTraceId)}</div>
                          ) : null}
                          {String(selected.lastTriggerResponseBodyPreview || '').trim() ? (
                            <details className="mt-1">
                              <summary className="cursor-pointer select-none text-[10px] text-red-100/75">
                                responseBodyPreview（展开/截断）
                              </summary>
                              <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded bg-black/30 p-2 text-[10px] text-red-50/90">
                                {String(selected.lastTriggerResponseBodyPreview)}
                              </pre>
                            </details>
                          ) : (
                            <div className="text-red-100/60">responseBodyPreview: （无）</div>
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                <details className="group mt-4 rounded-lg border border-white/10 bg-black/25">
                  <summary className="cursor-pointer list-none px-3 py-2 text-xs text-white/60 marker:content-none [&::-webkit-details-marker]:hidden">
                    <span className="group-open:text-white/75">高级信息</span>
                    <span className="ml-2 text-white/35">（执行层/调试字段：OpenClaw · runs · 原始值）</span>
                  </summary>
                  <div className="border-t border-white/10 p-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="任务 id（真源）" value={selected.id} />
                      <Field label="presetKey（真源）" value={selected.presetKey || '—'} />
                      <Field label="enabled（真源）" value={String(selected.enabled)} />
                      <Field label="schedule（真源，原始）" value={`${selected.scheduleType}:${selected.scheduleValue}`} />
                      <Field label="timezone（真源）" value={selected.timezone} />
                      <Field
                        label="上次调度触发（真源，原始）"
                        value={selected.lastTriggeredAt ? String(selected.lastTriggeredAt) : '-'}
                      />
                      <Field
                        label="上次调度结果（真源）"
                        value={selected.lastTriggerStatus ? String(selected.lastTriggerStatus) : '-'}
                      />
                      <Field
                        label="上次调度错误（真源）"
                        value={selected.lastTriggerError ? String(selected.lastTriggerError) : '-'}
                      />
                    </div>

                    <div className="mt-3 border-t border-white/10 pt-3">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">
                        执行层信息（OpenClaw / 调试）
                      </div>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <Field
                          label="openclawJobId"
                          value={selected.openclawJobId || '(未创建：首次执行时懒创建)'}
                        />
                        <Field
                          label="lastRunId（runs 最新优先）"
                          value={latestRunFromList ? latestRunFromList.lastRunId : selected.lastRunId || '-'}
                        />
                        <Field
                          label="lastRunAt（runs 最新优先，原始）"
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
                  </div>
                </details>
              </div>

              <div className="rounded-xl border border-cyan-500/35 bg-gradient-to-br from-cyan-500/10 to-black/30 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-200/75">第 2 步</div>
                    <div className="mt-0.5 text-sm font-semibold text-white">正文与原矿文件（本地真源）</div>
                    <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-white/48">
                      主读源为 story-forge-lab 本机落盘的原矿 .md；OpenClaw Admin 仅保留为调试入口。
                    </p>
                  </div>
                  <button
                    type="button"
                    title="列出本机项目目录下的原矿 .md，并可选中预览正文"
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
                    {remoteRawOpen ? '收起原矿文件' : '查看原矿文件'}
                  </button>
                </div>
              </div>

              {remoteRawOpen && selected && (
                <div
                  ref={oreSmeltAnchorRef}
                  className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm font-semibold text-amber-100/95">
                      原矿文件（{rawMineSource === 'local' ? 'story-forge-lab 本地真源' : '调试：OpenClaw Admin 目录'}）
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-2 text-[11px] text-white/60">
                        <span>来源</span>
                        <select
                          className="rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] text-white/80 outline-none focus:border-white/25"
                          value={rawMineSource}
                          onChange={(e) => {
                            const v = e.target.value === 'admin' ? 'admin' : 'local'
                            setRawMineSource(v)
                            setRemotePreviewId(null)
                            setRemotePreviewPayload(null)
                            setRemotePreviewErr('')
                            setRemoteCheckedIds(new Set())
                          }}
                        >
                          <option value="local">本地真源（story-forge-lab）</option>
                          <option value="admin">调试（OpenClaw Admin）</option>
                        </select>
                      </label>
                    <button
                      type="button"
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10"
                      onClick={() => {
                        if (!selected) return
                        const jobId = selected.id
                        void refreshRawMineList(jobId)
                      }}
                      disabled={remoteRawLoading}
                    >
                      刷新列表
                    </button>
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/45">
                    {rawMineSource === 'local'
                      ? '默认读取 story-forge-lab 已落盘的项目原矿文件（OpenClaw push → ingest → 落盘）。'
                      : '调试入口：读取 OpenClaw Admin 目录（旧链路），仅用于对账。'}
                  </p>
                  {remoteRawListMatchesJob && typeof remoteRawList?.folderPath === 'string' && remoteRawList.folderPath.trim() ? (
                    <div className="mt-1 font-mono text-[10px] text-white/40">
                      folderPath: {String(remoteRawList.folderPath)}
                    </div>
                  ) : null}
                  {remoteRawListMatchesJob &&
                  typeof remoteRawList?.folderSource === 'string' &&
                  remoteRawList.folderSource.trim() ? (
                    <div className="mt-2 text-[11px] text-white/50">
                      <span className="text-white/35">folderSource</span> {remoteRawList.folderSource}
                    </div>
                  ) : null}
                  {remoteRawListMatchesJob && remoteRawList?.folderIsFallback === true ? (
                    <div className="mt-1 rounded border border-amber-400/20 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-100/90">
                      当前文件来自兼容目录（非标准真源目录），建议后续迁移到真源目录。
                    </div>
                  ) : null}
                  {rawMineSource === 'local' &&
                  remoteRawListMatchesJob &&
                  remoteRawList?.folderIsFallback === true &&
                  remoteFilesFromPayload(remoteRawList).length > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/20 bg-amber-500/10 px-3 py-2">
                      <div className="text-[11px] text-amber-50/90">
                        建议将兼容目录中的原矿复制回标准真源目录，避免后续路径漂移。
                      </div>
                      <button
                        type="button"
                        className="rounded-md border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-50 hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={rawMineMigrateBusy || remoteRawLoading || !selected}
                        onClick={() => {
                          if (!selected) return
                          const jobId = selected.id
                          setErr('')
                          setNote('')
                          setRawMineMigrateBusy(true)
                          void (async () => {
                            try {
                              const r = await migrateLocalRawToPrimary(jobId)
                              if (!r.ok) {
                                setErr(`迁移失败：${r.error.code}: ${r.error.message}`)
                                return
                              }
                              const d = r.data
                              if (d.status === 'noop') {
                                setNote(d.message || '无需迁移。')
                              } else {
                                setNote(
                                  `迁移完成：已复制 ${d.copiedCount} 个，跳过同名 ${d.skippedExistingCount} 个，失败 ${d.failedCount} 个；已更新档案 ${d.updatedArchiveCount} 条。`,
                                )
                              }
                              // 迁移后立即刷新：期望回到 primary_jobId_raw
                              await refreshRawMineList(jobId)
                            } finally {
                              setRawMineMigrateBusy(false)
                            }
                          })()
                        }}
                      >
                        {rawMineMigrateBusy ? '迁移中…' : '迁移到真源目录'}
                      </button>
                    </div>
                  ) : null}
                  {remoteRawLoading && <div className="mt-3 text-sm text-white/55">加载文件列表中…</div>}
                  {remoteRawErr && !remoteRawLoading && (
                    <div className="mt-3 text-sm text-red-300">{remoteRawErr}</div>
                  )}
                  {!remoteRawLoading && !remoteRawErr && remoteRawList && !remoteRawListMatchesJob && (
                    <div className="mt-3 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-100/90">
                      当前列表与选中任务不一致（可能为切换前的迟到响应）。请点击「刷新列表」重新加载。
                    </div>
                  )}
                  {!remoteRawLoading && !remoteRawErr && remoteRawList && remoteRawListMatchesJob && (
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
                              if (rawMineSource !== 'admin') return
                              const ids = remoteFilesFromPayload(remoteRawList).map((f) => f.id)
                              const cap = Math.max(0, SMELT_COMBINED_MAX_FILES - corpusCheckedPaths.size)
                              if (cap === 0) {
                                setFilePickLimitErr(SMELT_PICK_LIMIT_HINT)
                                return
                              }
                              if (ids.length > cap) {
                                setFilePickLimitErr(
                                  `列表中共 ${ids.length} 个文件，已按「${SMELT_PICK_LIMIT_HINT.slice(0, -1)}」自动只选前 ${cap} 个远端项。`,
                                )
                                setRemoteCheckedIds(new Set(ids.slice(0, cap)))
                                return
                              }
                              setFilePickLimitErr('')
                              setRemoteCheckedIds(new Set(ids))
                            }}
                            disabled={rawMineSource !== 'admin'}
                          >
                            全选当前列表
                          </button>
                        </div>
                        <div className="max-h-[min(52vh,520px)] space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-black/25 p-2">
                          {remoteFilesFromPayload(remoteRawList).length === 0 ? (
                            <div className="p-3 text-sm text-white/50">
                              当前目录下暂无 .md 文件。
                              {rawMineSource === 'local' ? (
                                <div className="mt-2 rounded-md border border-white/10 bg-black/20 p-2 text-[11px] text-white/55">
                                  <div className="font-semibold text-white/70">对账信息（本地真源扫描）</div>
                                  <div className="mt-1 font-mono text-[10px] text-white/45">
                                    jobId={selected.id} saveDir={selected.saveDir || '—'} openclawJobId=
                                    {selected.openclawJobId || '—'}
                                  </div>
                                  {'primaryFolderPath' in remoteRawList && (remoteRawList as any).primaryFolderPath ? (
                                    <div className="mt-1 font-mono text-[10px] text-white/40">
                                      primaryFolderPath: {(remoteRawList as any).primaryFolderPath}
                                      {'primaryExists' in remoteRawList ? (
                                        <span className="ml-2 text-white/35">
                                          exists={String((remoteRawList as any).primaryExists)}
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : null}
                                  {'matchedStrategy' in remoteRawList && (remoteRawList as any).matchedStrategy ? (
                                    <div className="mt-1 font-mono text-[10px] text-white/40">
                                      matchedStrategy: {(remoteRawList as any).matchedStrategy}
                                      <span className="ml-2 text-white/35">
                                        fallback={String((remoteRawList as any).folderIsFallback === true)}
                                      </span>
                                    </div>
                                  ) : null}
                                  {'scannedFolders' in remoteRawList &&
                                  Array.isArray((remoteRawList as any).scannedFolders) ? (
                                    <details className="mt-2">
                                      <summary className="cursor-pointer select-none text-[11px] text-white/60">
                                        scannedFolders（{(remoteRawList as any).scannedFolders.length}）
                                      </summary>
                                      <div className="mt-1 space-y-1 font-mono text-[10px] text-white/40">
                                        {(remoteRawList as any).scannedFolders
                                          .slice(0, 12)
                                          .map((x: any, i: number) => (
                                            <div key={`${i}:${x?.folderPath || ''}`}>
                                              {String(x?.strategy || 'scan')} · {String(x?.folderPath || '')} · exists=
                                              {String(Boolean(x?.exists))} · files={String(x?.fileCount ?? '')}
                                            </div>
                                          ))}
                                        {(remoteRawList as any).scannedFolders.length > 12 ? (
                                          <div>…（已截断）</div>
                                        ) : null}
                                      </div>
                                    </details>
                                  ) : null}
                                  <div className="mt-3 border-t border-white/10 pt-2">
                                    <div className="font-semibold text-white/70">最近一次 ingest 请求接收 / 处理状态</div>
                                    {localIngestReceiptLoading ? (
                                      <div className="mt-1 text-[11px] text-white/45">加载中…</div>
                                    ) : localIngestReceiptErr ? (
                                      <div className="mt-1 text-[11px] text-red-300">{localIngestReceiptErr}</div>
                                    ) : localIngestReceipt && localIngestReceipt.found === false ? (
                                      <div className="mt-1 text-[11px] text-white/45">
                                        该 job 尚未收到任何 ingest 请求（或本实例尚无记录）。
                                      </div>
                                    ) : localIngestReceipt && localIngestReceipt.receipt ? (
                                      <div className="mt-1 space-y-1 font-mono text-[10px] text-white/40">
                                        <div>status: {String(localIngestReceipt.receipt.status || '—')}</div>
                                        <div>phase: {String(localIngestReceipt.receipt.phase || '—')}</div>
                                        <div>receivedAt: {String(localIngestReceipt.receipt.receivedAt || '—')}</div>
                                        <div>traceId: {String(localIngestReceipt.receipt.traceId || '—')}</div>
                                        <div>source: {String(localIngestReceipt.receipt.source || '—')}</div>
                                        <div>runId: {String(localIngestReceipt.receipt.runId || '—')}</div>
                                        <div>presetKey: {String(localIngestReceipt.receipt.presetKey || '—')}</div>
                                        <div>contentLength: {String(localIngestReceipt.receipt.contentLength ?? '—')}</div>
                                        <div>saveDirAtProcess: {String(localIngestReceipt.receipt.saveDirAtProcess || '—')}</div>
                                        {localIngestReceipt.receipt.relativeFilePath ? (
                                          <div>
                                            relativeFilePath: {String(localIngestReceipt.receipt.relativeFilePath)}
                                          </div>
                                        ) : null}
                                        {localIngestReceipt.receipt.absoluteFilePath ? (
                                          <div>
                                            absoluteFilePath: {String(localIngestReceipt.receipt.absoluteFilePath)}
                                            <span className="ml-2 text-white/35">
                                              exists={String(Boolean(localIngestReceipt.fileExists))}
                                            </span>
                                          </div>
                                        ) : null}
                                        {localIngestReceipt.receipt.archiveRawFilePath ? (
                                          <div>
                                            archiveRawFilePath: {String(localIngestReceipt.receipt.archiveRawFilePath)}
                                            <span className="ml-2 text-white/35">
                                              exists={String(Boolean(localIngestReceipt.archiveRawFileExists))}
                                            </span>
                                          </div>
                                        ) : null}
                                        {localIngestReceipt.receipt.status === 'failed' ? (
                                          <div className="mt-1 rounded border border-red-400/20 bg-red-500/10 px-2 py-1 text-red-200/90">
                                            failed@{String(localIngestReceipt.receipt.phase || '—')}:&nbsp;
                                            {String(localIngestReceipt.receipt.errorCode || 'error')} ·{' '}
                                            {String(localIngestReceipt.receipt.errorMessage || '—')}
                                          </div>
                                        ) : null}
                                      </div>
                                    ) : (
                                      <div className="mt-1 text-[11px] text-white/45">—</div>
                                    )}

                                    <div className="font-semibold text-white/70">最近一次 ingest 写入审计</div>
                                    {localIngestAuditLoading ? (
                                      <div className="mt-1 text-[11px] text-white/45">加载中…</div>
                                    ) : localIngestAuditErr ? (
                                      <div className="mt-1 text-[11px] text-red-300">{localIngestAuditErr}</div>
                                    ) : localIngestAudit && localIngestAudit.found === false ? (
                                      <div className="mt-1 text-[11px] text-white/45">暂无记录（该 job 可能从未 ingest 成功）。</div>
                                    ) : localIngestAudit && localIngestAudit.audit ? (
                                      <div className="mt-1 space-y-1 font-mono text-[10px] text-white/40">
                                        <div>writeSucceededAt: {String(localIngestAudit.audit.writeSucceededAt || '—')}</div>
                                        <div>
                                          relativeFilePath: {String(localIngestAudit.audit.relativeFilePath || '—')}
                                        </div>
                                        <div>
                                          absoluteFilePath: {String(localIngestAudit.audit.absoluteFilePath || '—')}
                                          <span className="ml-2 text-white/35">
                                            exists={String(Boolean(localIngestAudit.fileExists))}
                                          </span>
                                        </div>
                                        <div>serverDataDir(at write): {String(localIngestAudit.audit.serverDataDir || '—')}</div>
                                        <div>cwd(at write): {String(localIngestAudit.audit.cwd || '—')}</div>
                                        <div>dirname(at write): {String(localIngestAudit.audit.dirname || '—')}</div>
                                        <div>
                                          archiveRawFilePath: {String(localIngestAudit.audit.archiveRawFilePath || '—')}
                                          <span className="ml-2 text-white/35">
                                            exists={String(Boolean(localIngestAudit.archiveRawFileExists))}
                                          </span>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="mt-1 text-[11px] text-white/45">—</div>
                                    )}
                                  </div>
                                </div>
                              ) : null}
                              {rawMineSource === 'admin' ? (
                                <div className="mt-2 text-[11px] text-white/50">
                                  OpenClaw 调试入口当前目录下暂无可读文件。
                                </div>
                              ) : null}
                            </div>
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
                                    const jobId = selected.id
                                    const fileId = f.id
                                    setRemotePreviewId(fileId)
                                    setRemotePreviewErr('')
                                    setRemotePreviewPayload(null)
                                    setRemoteMdView('render')
                                    setRemotePreviewLoading(true)
                                    void (async () => {
                                      const r =
                                        rawMineSource === 'admin'
                                          ? await getRemoteRawMdContent(jobId, fileId)
                                          : await getLocalRawMdContent(jobId, fileId)
                                      if (selectedIdRef.current !== jobId) {
                                        setRemotePreviewLoading(false)
                                        return
                                      }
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
                                  {rawMineSource === 'admin' ? (
                                    <input
                                      type="checkbox"
                                      className="mt-1 shrink-0"
                                      checked={remoteCheckedIds.has(f.id)}
                                      onChange={() => {
                                        setRemoteCheckedIds((prev) => {
                                          const next = new Set(prev)
                                          if (next.has(f.id)) {
                                            next.delete(f.id)
                                            setFilePickLimitErr('')
                                            return next
                                          }
                                          if (corpusCheckedPaths.size + next.size + 1 > SMELT_COMBINED_MAX_FILES) {
                                            setFilePickLimitErr(SMELT_PICK_LIMIT_HINT)
                                            return prev
                                          }
                                          next.add(f.id)
                                          setFilePickLimitErr('')
                                          return next
                                        })
                                      }}
                                      onClick={(e) => e.stopPropagation()}
                                    />
                                  ) : null}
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
                        <div className="mt-3 rounded-lg border border-teal-500/25 bg-teal-950/20 px-3 py-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-white/40">
                            内容维度 Schema
                          </div>
                          <div className="mt-1 text-[11px] text-teal-100/90">
                            当前：
                            <span className="font-medium text-white">
                              {cdsSchemasLoading ? '加载中…' : selectedCdsSchema?.name || '—'}
                            </span>
                            {selectedCdsSchema ? (
                              <>
                                <span className="mx-1 text-white/35">·</span>
                                <span className="font-mono text-white/65">{selectedCdsSchema.key}</span>
                                <span className="mx-1 text-white/35">·</span>v{selectedCdsSchema.version}
                                <span className="mx-1 text-white/35">·</span>
                                {selectedCdsSchema.items?.length ?? 0} 维
                              </>
                            ) : null}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <select
                              className="min-w-[12rem] flex-1 rounded-md border border-white/15 bg-black/35 px-2 py-1.5 text-[11px] text-white outline-none focus:border-teal-400/40"
                              value={cdsSchemaKey}
                              disabled={cdsSchemasLoading || cdsSchemas.length === 0}
                              onChange={(e) => {
                                const k = e.target.value
                                setCdsSchemaKey(k)
                                if (selectedId && k) {
                                  try {
                                    localStorage.setItem(`${CDS_SCHEMA_LS_PREFIX}${selectedId}`, k)
                                  } catch {
                                    /* ignore */
                                  }
                                }
                              }}
                            >
                              {cdsSchemas.length === 0 ? (
                                <option value="">暂无已发布 schema</option>
                              ) : (
                                cdsSchemas.map((s) => (
                                  <option key={s.key} value={s.key}>
                                    {s.name} ({s.key})
                                  </option>
                                ))
                              )}
                            </select>
                            {props.onOpenContentDimensionSchemas ? (
                              <button
                                type="button"
                                onClick={() => props.onOpenContentDimensionSchemas?.()}
                                className="shrink-0 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/75 hover:bg-white/10"
                              >
                                管理内容维度
                              </button>
                            ) : null}
                          </div>
                          {!cdsSchemasLoading && cdsSchemas.length === 0 ? (
                            <p className="mt-1 text-[10px] text-amber-200/90">
                              没有已发布的内容维度 schema。请先到「内容维度 Schema」管理页发布一套（内置基线默认可用）。
                            </p>
                          ) : null}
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
                        <div className="mt-3 space-y-2 rounded-lg border border-teal-400/25 bg-teal-950/20 px-3 py-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-white/40">
                            语料来源（CorpusSource）
                          </div>
                          <p className="text-[11px] leading-relaxed text-teal-100/85">
                            与远端原矿<strong className="text-white/85"> 并行 </strong>
                            ：可只选远端、只选语料或混合；合计勾选不超过 {SMELT_COMBINED_MAX_FILES}{' '}
                            个文件。仅<strong className="text-white/85">已发布</strong>
                            的语料来源可查询。
                          </p>
                          {selectedMiningPreset?.defaultCorpusSourceKey ? (
                            <div className="text-[10px] text-white/55">
                              当前任务 MiningPreset 默认语料：
                              <span className="ml-1 font-mono text-teal-100/90">{selectedMiningPreset.defaultCorpusSourceKey}</span>
                            </div>
                          ) : null}
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="min-w-[10rem] flex-1 space-y-1">
                              <span className="text-[10px] text-white/50">查询所用来源</span>
                              <select
                                className="w-full rounded-md border border-white/15 bg-black/35 px-2 py-1.5 font-mono text-[11px] text-white outline-none focus:border-teal-400/40"
                                value={corpusSourceKeyPick}
                                onChange={(e) => setCorpusSourceKeyPick(e.target.value)}
                                disabled={corpusPublished.length === 0}
                              >
                                {corpusPublished.length === 0 ? (
                                  <option value="">暂无已发布语料来源</option>
                                ) : (
                                  corpusPublished.map((c) => (
                                    <option key={c.key} value={c.key}>
                                      {c.name} ({c.key})
                                    </option>
                                  ))
                                )}
                              </select>
                            </label>
                            <label className="min-w-[12rem] flex-[2] space-y-1">
                              <span className="text-[10px] text-white/50">检索关键词 / 任务简述</span>
                              <input
                                className="w-full rounded-md border border-white/15 bg-black/35 px-2 py-1.5 text-[11px] text-white outline-none focus:border-teal-400/40"
                                value={corpusQueryText}
                                onChange={(e) => setCorpusQueryText(e.target.value)}
                                placeholder="可留空，按弱相关排序取前若干条"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={!corpusSourceKeyPick || corpusQueryBusy}
                              className={[
                                'rounded-md px-3 py-1.5 text-xs font-semibold transition',
                                !corpusSourceKeyPick || corpusQueryBusy
                                  ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                  : 'border border-teal-400/40 bg-teal-500/25 text-teal-50 hover:bg-teal-500/35',
                              ].join(' ')}
                              onClick={() => {
                                if (!corpusSourceKeyPick || corpusQueryBusy) return
                                setCorpusQueryErr('')
                                setCorpusQueryBusy(true)
                                void (async () => {
                                  const r = await queryCorpusSource(corpusSourceKeyPick, {
                                    query: corpusQueryText.trim(),
                                    limit: 24,
                                  })
                                  setCorpusQueryBusy(false)
                                  if (!r.ok) {
                                    setCorpusQueryErr(`${r.error.code}: ${r.error.message}`)
                                    setCorpusQueryItems([])
                                    return
                                  }
                                  setCorpusQueryItems(r.data.items || [])
                                })()
                              }}
                            >
                              {corpusQueryBusy ? '检索中…' : '从语料来源检索原矿'}
                            </button>
                            {props.onOpenCorpusSources ? (
                              <button
                                type="button"
                                onClick={() => props.onOpenCorpusSources?.()}
                                className="rounded-md border border-white/15 bg-white/5 px-2 py-1.5 text-[10px] text-white/75 hover:bg-white/10"
                              >
                                管理语料来源
                              </button>
                            ) : null}
                          </div>
                          {corpusQueryErr ? <div className="text-[10px] text-red-200/90">{corpusQueryErr}</div> : null}
                          {corpusQueryItems.length > 0 ? (
                            <ul className="max-h-52 space-y-1.5 overflow-y-auto rounded-md border border-white/10 bg-black/25 p-2">
                              {corpusQueryItems.map((it) => (
                                <li key={it.path} className="flex gap-2 text-[10px] leading-snug">
                                  <input
                                    type="checkbox"
                                    className="mt-0.5 shrink-0"
                                    checked={corpusCheckedPaths.has(it.path)}
                                    onChange={() => {
                                      setCorpusCheckedPaths((prev) => {
                                        const next = new Set(prev)
                                        if (next.has(it.path)) {
                                          next.delete(it.path)
                                          setFilePickLimitErr('')
                                          return next
                                        }
                                        if (
                                          remoteCheckedIds.size + next.size + 1 >
                                          SMELT_COMBINED_MAX_FILES
                                        ) {
                                          setFilePickLimitErr(SMELT_PICK_LIMIT_HINT)
                                          return prev
                                        }
                                        next.add(it.path)
                                        setFilePickLimitErr('')
                                        return next
                                      })
                                    }}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="font-mono text-teal-100/90">{it.fileName}</div>
                                    <div className="truncate text-white/40">{it.path}</div>
                                    <div className="line-clamp-2 text-white/55">{it.snippet}</div>
                                    <div className="text-white/35">
                                      score {Number(it.score).toFixed(3)}
                                      {it.matchReason ? (
                                        <span className="ml-2 text-white/45">· {it.matchReason}</span>
                                      ) : null}
                                    </div>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-400/25 bg-violet-950/25 px-3 py-2">
                          <div className="min-w-0 flex-1 text-[11px] text-violet-100/85">
                            第 3 步 · 远端{' '}
                            <span className="font-semibold text-violet-50">{remoteCheckedIds.size}</span> 个 · 语料{' '}
                            <span className="font-semibold text-violet-50">{corpusCheckedPaths.size}</span> 个 · 合计{' '}
                            <span className="font-semibold text-violet-50">
                              {smeltFilePickTotal}/{SMELT_COMBINED_MAX_FILES}
                            </span>
                            {smeltFilePickTotal > SMELT_COMBINED_MAX_FILES ? (
                              <span className="ml-2 text-red-200/90">（超过上限，请减少勾选）</span>
                            ) : null}
                            {filePickLimitErr ? (
                              <div className="mt-1 text-[10px] text-amber-200/90">{filePickLimitErr}</div>
                            ) : null}
                          </div>
                          <button
                            ref={smeltDraftBtnRef}
                            type="button"
                            disabled={
                              smeltFilePickTotal === 0 ||
                              smeltFilePickTotal > SMELT_COMBINED_MAX_FILES ||
                              smeltDraftBusy
                            }
                            className={[
                              'rounded-md px-3 py-1.5 text-xs font-semibold transition',
                              smeltFilePickTotal === 0 ||
                              smeltFilePickTotal > SMELT_COMBINED_MAX_FILES ||
                              smeltDraftBusy
                                ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                : 'border border-violet-400/40 bg-violet-500/25 text-violet-50 hover:bg-violet-500/35',
                            ].join(' ')}
                            onClick={() => {
                              if (
                                !selected ||
                                smeltFilePickTotal === 0 ||
                                smeltFilePickTotal > SMELT_COMBINED_MAX_FILES ||
                                smeltDraftBusy
                              )
                                return
                              setSmeltDraftPanel(null)
                              setSmeltExecPanel(null)
                              setSmeltDraftCorpusAttach(null)
                              setSmeltDraftBusy(true)
                              const payload: SmeltInputPayload = {
                                selectedFileIds: Array.from(remoteCheckedIds),
                                ...(corpusCheckedPaths.size > 0 && corpusSourceKeyPick
                                  ? {
                                      selectedCorpus: {
                                        corpusSourceKey: corpusSourceKeyPick,
                                        relativePaths: Array.from(corpusCheckedPaths),
                                      },
                                    }
                                  : {}),
                              }
                              void (async () => {
                                const r = await postSmeltDrafts(selected.id, payload)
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
                                setSmeltDraftCorpusAttach(
                                  corpusCheckedPaths.size > 0 && corpusSourceKeyPick
                                    ? {
                                        corpusSourceKey: corpusSourceKeyPick,
                                        relativePaths: Array.from(corpusCheckedPaths),
                                      }
                                    : null,
                                )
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
                            {smeltDraftPanel.data.corpusSourceSummary ? (
                              <div className="space-y-1 rounded-md border border-teal-400/25 bg-teal-950/30 px-2 py-1.5 text-[10px] text-teal-100/90">
                                <div className="font-semibold text-teal-50/95">语料回溯（CorpusSource）</div>
                                <div>
                                  <span className="text-white/55">显示名</span>：{' '}
                                  <span className="font-medium text-white">
                                    {smeltDraftPanel.data.corpusSourceSummary.corpusSourceName?.trim() ||
                                      smeltDraftPanel.data.corpusSourceSummary.corpusSourceKey}
                                  </span>
                                </div>
                                <div className="font-mono text-white/65">
                                  key={smeltDraftPanel.data.corpusSourceSummary.corpusSourceKey}
                                </div>
                                <div>
                                  文件数：{' '}
                                  <span className="font-semibold tabular-nums text-white">
                                    {smeltDraftPanel.data.corpusSourceSummary.selectedCorpusFileCount}
                                  </span>
                                </div>
                                {smeltDraftPanel.data.corpusSourceSummary.selectedCorpusRelativePathsPreview &&
                                smeltDraftPanel.data.corpusSourceSummary.selectedCorpusRelativePathsPreview.length >
                                  0 ? (
                                  <div className="break-all text-white/70">
                                    路径预览：{' '}
                                    {smeltDraftPanel.data.corpusSourceSummary.selectedCorpusRelativePathsPreview.join(
                                      ', ',
                                    )}
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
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
                              ref={smeltExecBtnRef}
                              type="button"
                              disabled={
                                smeltExecBusy ||
                                !smeltProfileKey ||
                                smeltProfiles.length === 0 ||
                                !cdsSchemaKey ||
                                cdsSchemas.length === 0
                              }
                              className={[
                                'mt-1 w-full rounded-md px-3 py-2 text-xs font-semibold transition',
                                smeltExecBusy ||
                                !smeltProfileKey ||
                                smeltProfiles.length === 0 ||
                                !cdsSchemaKey ||
                                cdsSchemas.length === 0
                                  ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                  : 'border border-indigo-400/35 bg-indigo-500/20 text-indigo-100 hover:bg-indigo-500/30',
                              ].join(' ')}
                              onClick={() => {
                                if (
                                  !selected ||
                                  smeltDraftPanel.kind !== 'ok' ||
                                  smeltExecBusy ||
                                  !smeltProfileKey ||
                                  !cdsSchemaKey
                                )
                                  return
                                const remoteIds = smeltDraftPanel.data.resolvedFiles
                                  .filter((f) => !String(f.fileId).startsWith('corpus:'))
                                  .map((f) => f.fileId)
                                setSmeltExecPanel(null)
                                setRefinementPanel(null)
                                setSmeltExecBusy(true)
                                void (async () => {
                                  const r = await postSmeltExecutions(selected.id, {
                                    selectedFileIds: remoteIds,
                                    ...(smeltDraftCorpusAttach && smeltDraftCorpusAttach.relativePaths.length > 0
                                      ? { selectedCorpus: smeltDraftCorpusAttach }
                                      : {}),
                                    smeltPromptProfileKey: smeltProfileKey,
                                    contentDimensionSchemaKey: cdsSchemaKey,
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
                            {smeltExecPanel.data.corpusSourceSummary ? (
                              <div className="space-y-1 rounded-md border border-teal-400/25 bg-teal-950/30 px-2 py-1.5 text-[10px] text-teal-100/90">
                                <div className="font-semibold text-teal-50/95">语料回溯（CorpusSource）</div>
                                <div>
                                  <span className="text-white/55">显示名</span>：{' '}
                                  <span className="font-medium text-white">
                                    {smeltExecPanel.data.corpusSourceSummary.corpusSourceName?.trim() ||
                                      smeltExecPanel.data.corpusSourceSummary.corpusSourceKey}
                                  </span>
                                </div>
                                <div className="font-mono text-white/65">
                                  key={smeltExecPanel.data.corpusSourceSummary.corpusSourceKey}
                                </div>
                                <div>
                                  文件数：{' '}
                                  <span className="font-semibold tabular-nums text-white">
                                    {smeltExecPanel.data.corpusSourceSummary.selectedCorpusFileCount}
                                  </span>
                                </div>
                                {smeltExecPanel.data.corpusSourceSummary.selectedCorpusRelativePathsPreview &&
                                smeltExecPanel.data.corpusSourceSummary.selectedCorpusRelativePathsPreview.length >
                                  0 ? (
                                  <div className="break-all text-white/70">
                                    路径预览：{' '}
                                    {smeltExecPanel.data.corpusSourceSummary.selectedCorpusRelativePathsPreview.join(
                                      ', ',
                                    )}
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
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
                            <div className="rounded-md border border-white/10 bg-black/25 px-2 py-1.5 text-[10px] text-white/75">
                              <div>
                                内容维度{' '}
                                <span className="font-medium text-white">{smeltExecPanel.data.contentDimensionSchemaName}</span>
                              </div>
                              <div className="mt-0.5 font-mono text-white/55">
                                key={smeltExecPanel.data.contentDimensionSchemaKey} · v
                                {smeltExecPanel.data.contentDimensionSchemaVersion}
                                {smeltExecPanel.data.contentDimensionSchemaSnapshot ? (
                                  <span className="text-white/45">
                                    {' '}
                                    · {smeltExecPanel.data.contentDimensionSchemaSnapshot.items.length} 维
                                  </span>
                                ) : null}
                              </div>
                              {smeltExecPanel.data.contentDimensionSchemaSnapshot ? (
                                <div className="mt-1 text-[9px] text-white/40">
                                  已返回维度轻量快照（key / label / 必看 / sortOrder），便于复盘本次扫描坐标系。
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
                            <div className="rounded-md border border-rose-400/25 bg-rose-950/25 px-2 py-2">
                              <div className="text-[10px] font-semibold text-rose-100/95">内容维度覆盖缺口</div>
                              {(smeltExecPanel.data.dimensionCoverageGaps?.length ?? 0) > 0 ? (
                                <ul className="mt-1.5 list-inside list-disc space-y-0.5 text-[11px] text-white/78">
                                  {(smeltExecPanel.data.dimensionCoverageGaps ?? []).slice(0, 5).map((t, i) => (
                                    <li key={`dcg-${i}`}>{t}</li>
                                  ))}
                                </ul>
                              ) : (
                                <div className="mt-1 text-[10px] text-white/45">本轮未返回</div>
                              )}
                            </div>
                            <div className="rounded-md border border-sky-400/25 bg-sky-950/25 px-2 py-2">
                              <div className="text-[10px] font-semibold text-sky-100/95">下一轮挖矿候选改进</div>
                              {smeltExecPanel.data.miningPromptMutations ? (
                                <>
                                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-white/72">
                                    <span>
                                      新增维度{' '}
                                      <span className="font-semibold text-white/90">
                                        {smeltExecPanel.data.miningPromptMutations.dimensionsToAdd.length}
                                      </span>
                                    </span>
                                    <span>
                                      加强角度{' '}
                                      <span className="font-semibold text-white/90">
                                        {smeltExecPanel.data.miningPromptMutations.anglesToStrengthen.length}
                                      </span>
                                    </span>
                                    <span>
                                      建议删/弱问题{' '}
                                      <span className="font-semibold text-white/90">
                                        {smeltExecPanel.data.miningPromptMutations.questionsToRemove.length}
                                      </span>
                                    </span>
                                    <span>
                                      资料向 hints{' '}
                                      <span className="font-semibold text-white/90">
                                        {smeltExecPanel.data.miningPromptMutations.retrievalHints.length}
                                      </span>
                                    </span>
                                  </div>
                                  <details className="mt-2 rounded border border-white/10 bg-black/30 px-2 py-1.5">
                                    <summary className="cursor-pointer select-none text-[10px] text-sky-200/95">
                                      候选挖矿 prompt 草案（Markdown）
                                    </summary>
                                    <pre className="mt-2 max-h-44 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-white/80">
                                      {smeltExecPanel.data.miningPromptMutations.candidatePromptMarkdown.trim() ||
                                        '（空）'}
                                    </pre>
                                  </details>
                                </>
                              ) : (
                                <div className="mt-1 text-[10px] text-white/45">本轮未返回</div>
                              )}
                            </div>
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
                            <div className="border-t border-white/10 pt-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wide text-white/45">
                                反推候选挖矿 Prompt
                              </div>
                              <p className="mt-1 text-[10px] text-white/45">
                                该结果为候选，不会自动替换当前 MiningPreset。
                              </p>
                              {selected?.presetKey && selectedMiningPreset ? (
                                <p className="mt-1 text-[10px] text-white/50">
                                  本次反推基于当前挖矿工艺：
                                  <span className="font-medium text-white/75">{selectedMiningPreset.name || selected.presetKey}</span>
                                  <span className="font-mono text-white/55">（{selected.presetKey}）</span>
                                  {!String(selectedMiningPreset.prompt || '').trim() ? (
                                    <span className="ml-1 text-amber-200/90">
                                      — 该工艺 prompt 为空，请先到挖矿模板库补全后再反推。
                                    </span>
                                  ) : null}
                                </p>
                              ) : selected ? (
                                <p className="mt-1 text-[10px] text-amber-200/85">
                                  当前任务未绑定 presetKey，无法确定反推基线；请编辑任务或新建时选择 MiningPreset。
                                </p>
                              ) : null}
                              <div className="mt-2 rounded-lg border border-lime-500/25 bg-lime-950/20 px-3 py-2">
                                <div className="text-[10px] text-lime-100/90">
                                  当前反推工艺：
                                  <span className="font-medium text-white">
                                    {refinementProfilesLoading ? '加载中…' : selectedRefinementProfile?.name || '—'}
                                  </span>
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <select
                                    className="min-w-[11rem] flex-1 rounded-md border border-white/15 bg-black/35 px-2 py-1.5 text-[11px] text-white outline-none focus:border-lime-400/40"
                                    value={refinementProfileKey}
                                    disabled={refinementProfilesLoading || refinementProfiles.length === 0}
                                    onChange={(e) => {
                                      const k = e.target.value
                                      setRefinementProfileKey(k)
                                      if (selectedId && k) {
                                        try {
                                          localStorage.setItem(`${REFINEMENT_PROFILE_LS_PREFIX}${selectedId}`, k)
                                        } catch {
                                          /* ignore */
                                        }
                                      }
                                    }}
                                  >
                                    {refinementProfiles.length === 0 ? (
                                      <option value="">暂无已发布反推工艺</option>
                                    ) : (
                                      refinementProfiles.map((p) => (
                                        <option key={p.key} value={p.key}>
                                          {p.name} ({p.key})
                                        </option>
                                      ))
                                    )}
                                  </select>
                                  {props.onOpenMiningPromptRefinementProfiles ? (
                                    <button
                                      type="button"
                                      onClick={() => props.onOpenMiningPromptRefinementProfiles?.()}
                                      className="shrink-0 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/75 hover:bg-white/10"
                                    >
                                      管理反推工艺
                                    </button>
                                  ) : null}
                                </div>
                                <button
                                  ref={refinementBtnRef}
                                  type="button"
                                  disabled={
                                    refinementBusy ||
                                    !refinementProfileKey ||
                                    refinementProfiles.length === 0 ||
                                    !selected?.presetKey ||
                                    !String(selectedMiningPreset?.prompt || '').trim()
                                  }
                                  className={[
                                    'mt-2 w-full rounded-md px-3 py-2 text-xs font-semibold transition',
                                    refinementBusy ||
                                    !refinementProfileKey ||
                                    refinementProfiles.length === 0 ||
                                    !selected?.presetKey ||
                                    !String(selectedMiningPreset?.prompt || '').trim()
                                      ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                      : 'border border-lime-400/40 bg-lime-500/20 text-lime-50 hover:bg-lime-500/30',
                                  ].join(' ')}
                                  onClick={() => {
                                    if (
                                      !selected ||
                                      !selected.presetKey ||
                                      !String(selectedMiningPreset?.prompt || '').trim() ||
                                      smeltExecPanel?.kind !== 'ok' ||
                                      refinementBusy
                                    )
                                      return
                                    setRefinementBusy(true)
                                    setRefinementPanel(null)
                                    void (async () => {
                                      const r = await postMiningPromptRefinement({
                                        refinementProfileKey,
                                        currentMiningPresetKey: selected.presetKey,
                                        jobId: selected.id,
                                        smeltExecution: smeltExecPanel.data,
                                      })
                                      setRefinementBusy(false)
                                      if (!r.ok) {
                                        const det =
                                          r.error.details && typeof r.error.details === 'object'
                                            ? (r.error.details as Record<string, unknown>)
                                            : null
                                        const modelTextPreview =
                                          det && typeof det.modelTextPreview === 'string'
                                            ? det.modelTextPreview
                                            : undefined
                                        setRefinementPanel({
                                          kind: 'err',
                                          code: r.error.code,
                                          message: r.error.message,
                                          modelTextPreview,
                                        })
                                        return
                                      }
                                      setRefinementMdView('render')
                                      setRefinementPanel({ kind: 'ok', data: r.data })
                                    })()
                                  }}
                                >
                                  {refinementBusy ? '反推中…' : '生成候选挖矿 Prompt'}
                                </button>
                              </div>
                              {refinementPanel?.kind === 'err' ? (
                                <div className="mt-2 rounded-md border border-red-400/25 bg-red-950/25 px-2 py-2 text-[10px] text-red-100/95">
                                  <div className="font-semibold">{refinementPanel.code}</div>
                                  <div className="mt-0.5">{refinementPanel.message}</div>
                                  {refinementPanel.modelTextPreview ? (
                                    <pre className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[9px] text-white/70">
                                      {refinementPanel.modelTextPreview}
                                    </pre>
                                  ) : null}
                                </div>
                              ) : null}
                              {refinementPanel?.kind === 'ok' ? (
                                <div className="mt-2 space-y-2 rounded-lg border border-lime-400/30 bg-lime-950/25 p-3 text-[11px] text-lime-50/95">
                                  <div className="text-[10px] text-white/55">{refinementPanel.data.message}</div>
                                  <div className="text-[10px] text-white/50">
                                    工艺 {refinementPanel.data.refinementProfileName} ·{' '}
                                    <span className="font-mono">{refinementPanel.data.refinementProfileKey}</span> · v
                                    {refinementPanel.data.refinementProfileVersion}
                                  </div>
                                  {refinementPanel.data.sourceMiningPresetKey ? (
                                    <div className="text-[10px] text-white/48">
                                      反推基线 MiningPreset：{' '}
                                      <span className="font-mono text-lime-200/85">
                                        {refinementPanel.data.sourceMiningPresetKey}
                                      </span>
                                    </div>
                                  ) : null}
                                  {refinementPanel.data.promptDeltaSummary ? (
                                    <div className="rounded-md border border-lime-500/20 bg-black/25 px-2 py-1.5 text-[10px] text-white/70">
                                      <div className="font-semibold text-lime-100/90">相对旧版 Prompt 的改动摘要</div>
                                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                                        <span>
                                          新增维度{' '}
                                          <span className="tabular-nums text-white">
                                            {refinementPanel.data.promptDeltaSummary.addedDimensions.length}
                                          </span>
                                        </span>
                                        <span>
                                          加强角度{' '}
                                          <span className="tabular-nums text-white">
                                            {refinementPanel.data.promptDeltaSummary.strengthenedAngles.length}
                                          </span>
                                        </span>
                                        <span>
                                          删除问题{' '}
                                          <span className="tabular-nums text-white">
                                            {refinementPanel.data.promptDeltaSummary.removedQuestions.length}
                                          </span>
                                        </span>
                                        <span>
                                          保留核心问题{' '}
                                          <span className="tabular-nums text-white">
                                            {refinementPanel.data.promptDeltaSummary.keptCoreQuestions.length}
                                          </span>
                                        </span>
                                      </div>
                                      {refinementPanel.data.promptDeltaSummary.whyThisMutation ? (
                                        <p className="mt-1 text-[10px] leading-relaxed text-white/65">
                                          {refinementPanel.data.promptDeltaSummary.whyThisMutation}
                                        </p>
                                      ) : null}
                                      <details className="mt-1.5">
                                        <summary className="cursor-pointer select-none text-[10px] text-lime-200/90">
                                          展开完整 promptDeltaSummary
                                        </summary>
                                        <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded border border-white/10 bg-black/35 p-2 font-mono text-[9px] text-white/80">
                                          {JSON.stringify(refinementPanel.data.promptDeltaSummary, null, 2)}
                                        </pre>
                                      </details>
                                    </div>
                                  ) : (
                                    <div className="text-[10px] text-white/40">
                                      本轮模型未返回 promptDeltaSummary（可选字段，不影响候选正文）。
                                    </div>
                                  )}
                                  <div>
                                    <div className="mb-0.5 text-[10px] font-semibold text-white/55">反推说明</div>
                                    <div className="mb-2 flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setRefinementMdView('render')}
                                        className={[
                                          'rounded-md px-2 py-1 text-[10px] font-semibold',
                                          refinementMdView === 'render'
                                            ? 'bg-lime-500/25 text-lime-100'
                                            : 'border border-white/15 bg-white/5 text-white/65 hover:bg-white/10',
                                        ].join(' ')}
                                      >
                                        渲染
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setRefinementMdView('raw')}
                                        className={[
                                          'rounded-md px-2 py-1 text-[10px] font-semibold',
                                          refinementMdView === 'raw'
                                            ? 'bg-lime-500/25 text-lime-100'
                                            : 'border border-white/15 bg-white/5 text-white/65 hover:bg-white/10',
                                        ].join(' ')}
                                      >
                                        Raw
                                      </button>
                                    </div>
                                    <div className="max-h-40 min-h-0 overflow-y-auto rounded-md border border-white/10 bg-black/35 p-2">
                                      <ResearchRunContentPanel
                                        view={refinementMdView}
                                        markdown={refinementPanel.data.refinementMarkdown}
                                      />
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-white/72">
                                    <span>
                                      新增维度{' '}
                                      <span className="font-semibold text-white/90">
                                        {refinementPanel.data.dimensionsToAdd.length}
                                      </span>
                                    </span>
                                    <span>
                                      加强角度{' '}
                                      <span className="font-semibold text-white/90">
                                        {refinementPanel.data.anglesToStrengthen.length}
                                      </span>
                                    </span>
                                    <span>
                                      删除问题{' '}
                                      <span className="font-semibold text-white/90">
                                        {refinementPanel.data.questionsToRemove.length}
                                      </span>
                                    </span>
                                    <span>
                                      资料 hints{' '}
                                      <span className="font-semibold text-white/90">
                                        {refinementPanel.data.retrievalHints.length}
                                      </span>
                                    </span>
                                  </div>
                                  <details className="rounded border border-white/10 bg-black/30 px-2 py-1.5">
                                    <summary className="cursor-pointer select-none text-[10px] text-lime-200/95">
                                      候选挖矿 Prompt（Markdown）
                                    </summary>
                                    <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed text-white/85">
                                      {refinementPanel.data.candidateMiningPromptMarkdown || '（空）'}
                                    </pre>
                                  </details>

                                  <div className="border-t border-lime-500/20 pt-2">
                                    <div className="text-[10px] font-semibold text-white/55">候选资产 / Benchmark / 发布门</div>
                                    <p className="mt-0.5 text-[10px] text-white/45">
                                      保存为服务端 MiningPromptCandidate（默认 draft）；可跑已发布评测基准；发布门不改写 MiningPreset。
                                    </p>
                                    <button
                                      ref={saveCandidateBtnRef}
                                      type="button"
                                      disabled={saveCandidateBusy || !selected}
                                      className={[
                                        'mt-2 w-full rounded-md px-3 py-2 text-xs font-semibold transition',
                                        saveCandidateBusy || !selected
                                          ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                          : 'border border-white/20 bg-white/10 text-white hover:bg-white/15',
                                      ].join(' ')}
                                      onClick={() => {
                                        if (!selected || saveCandidateBusy) return
                                        const d = refinementPanel.data
                                        setSaveCandidateBusy(true)
                                        void (async () => {
                                          const r = await createMiningPromptCandidate({
                                            name: `${selected.name || selected.id} 候选挖矿 Prompt`,
                                            candidateMiningPromptMarkdown: d.candidateMiningPromptMarkdown,
                                            refinementMarkdown: d.refinementMarkdown,
                                            dimensionsToAdd: d.dimensionsToAdd,
                                            anglesToStrengthen: d.anglesToStrengthen,
                                            questionsToRemove: d.questionsToRemove,
                                            retrievalHints: d.retrievalHints,
                                            sourceRefinementProfileKey: d.refinementProfileKey,
                                            sourceRefinementProfileVersion: d.refinementProfileVersion,
                                            sourceSmeltPromptProfileKey: d.sourceSmeltPromptProfileKey,
                                            sourceSmeltPromptProfileVersion: d.sourceSmeltPromptProfileVersion,
                                            sourceContentDimensionSchemaKey: d.sourceContentDimensionSchemaKey,
                                            sourceContentDimensionSchemaVersion: d.sourceContentDimensionSchemaVersion,
                                          })
                                          setSaveCandidateBusy(false)
                                          if (!r.ok) {
                                            window.alert(`保存失败：${r.error.code}: ${r.error.message}`)
                                            return
                                          }
                                          try {
                                            localStorage.setItem(
                                              `${MINING_PROMPT_CANDIDATE_LS_PREFIX}${selected.id}`,
                                              r.data.candidate.key,
                                            )
                                          } catch {
                                            /* ignore */
                                          }
                                          await refreshLinkedCandidate()
                                          window.alert(`已保存为候选资产：${r.data.candidate.key}`)
                                        })()
                                      }}
                                    >
                                      {saveCandidateBusy ? '保存中…' : '保存为候选挖矿 Prompt'}
                                    </button>

                                    {linkedCandidateLoading ? (
                                      <div className="mt-2 text-[10px] text-white/45">同步已关联候选…</div>
                                    ) : linkedCandidate ? (
                                      <div className="mt-2 space-y-2 rounded-md border border-white/10 bg-black/30 p-2 text-[10px] text-white/75">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-mono text-lime-200/90">{linkedCandidate.key}</span>
                                          <span className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] uppercase">
                                            {linkedCandidate.status}
                                          </span>
                                          <span className="text-white/45">v{linkedCandidate.version}</span>
                                        </div>
                                        {linkedCandidate.latestBenchmarkSummary ? (
                                          <div className="text-white/60">
                                            最新 benchmark：{linkedCandidate.latestBenchmarkSummary.benchmarkSetKey || '—'}{' '}
                                            · 通过 {linkedCandidate.latestBenchmarkSummary.passedSampleCount}/
                                            {linkedCandidate.latestBenchmarkSummary.sampleCount}
                                            {linkedCandidate.latestBenchmarkSummary.averageScore != null
                                              ? ` · 均分 ${linkedCandidate.latestBenchmarkSummary.averageScore.toFixed(2)}`
                                              : ''}
                                            {linkedCandidate.latestBenchmarkSummary.recommendation
                                              ? ` · ${linkedCandidate.latestBenchmarkSummary.recommendation}`
                                              : ''}
                                          </div>
                                        ) : (
                                          <div className="text-amber-200/85">尚未运行 benchmark。</div>
                                        )}

                                        <div className="flex flex-wrap items-center gap-2">
                                          <select
                                            className="min-w-[10rem] flex-1 rounded border border-white/15 bg-black/40 px-2 py-1 text-[10px] text-white"
                                            value={benchmarkSetKeyPick}
                                            onChange={(e) => setBenchmarkSetKeyPick(e.target.value)}
                                            disabled={publishedBenchmarkSets.length === 0 || benchmarkRunBusy}
                                          >
                                            {publishedBenchmarkSets.length === 0 ? (
                                              <option value="">无已发布基准集</option>
                                            ) : (
                                              publishedBenchmarkSets.map((b) => (
                                                <option key={b.key} value={b.key}>
                                                  {b.name} ({b.key})
                                                </option>
                                              ))
                                            )}
                                          </select>
                                          <button
                                            ref={benchmarkBtnRef}
                                            type="button"
                                            disabled={
                                              benchmarkRunBusy ||
                                              !benchmarkSetKeyPick ||
                                              linkedCandidate.status === 'archived'
                                            }
                                            className={[
                                              'rounded-md px-2 py-1 text-[10px] font-semibold',
                                              benchmarkRunBusy ||
                                              !benchmarkSetKeyPick ||
                                              linkedCandidate.status === 'archived'
                                                ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                                                : 'border border-cyan-400/35 bg-cyan-500/15 text-cyan-50 hover:bg-cyan-500/25',
                                            ].join(' ')}
                                            onClick={() => {
                                              if (!benchmarkSetKeyPick || benchmarkRunBusy) return
                                              setBenchmarkRunBusy(true)
                                              void (async () => {
                                                const r = await postMiningPromptBenchmarkRun({
                                                  candidateKey: linkedCandidate.key,
                                                  benchmarkSetKey: benchmarkSetKeyPick,
                                                })
                                                setBenchmarkRunBusy(false)
                                                if (!r.ok) {
                                                  window.alert(`Benchmark 失败：${r.error.code}: ${r.error.message}`)
                                                  return
                                                }
                                                setLinkedCandidate(r.data.candidate)
                                                setLastBenchmarkRun(r.data.run)
                                              })()
                                            }}
                                          >
                                            {benchmarkRunBusy ? '运行中…' : '运行 Benchmark'}
                                          </button>
                                        </div>

                                        {lastBenchmarkRun && lastBenchmarkRun.candidateKey === linkedCandidate.key ? (
                                          <details className="rounded border border-white/10 bg-black/25 px-2 py-1">
                                            <summary className="cursor-pointer text-[10px] text-cyan-200/90">
                                              本次 benchmark 摘要
                                            </summary>
                                            <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[9px] text-white/80">
                                              {lastBenchmarkRun.summaryMarkdown}
                                            </pre>
                                          </details>
                                        ) : null}

                                        <div className="flex flex-wrap gap-2">
                                          {linkedCandidate.status === 'draft' ? (
                                            <button
                                              ref={markCandidateBtnRef}
                                              type="button"
                                              disabled={gateBusy}
                                              onClick={() => {
                                                setGateBusy(true)
                                                void (async () => {
                                                  const r = await markMiningPromptCandidateAsCandidate(linkedCandidate.key)
                                                  setGateBusy(false)
                                                  if (!r.ok) {
                                                    window.alert(r.error.message)
                                                    return
                                                  }
                                                  setLinkedCandidate(r.data.candidate)
                                                })()
                                              }}
                                              className="rounded border border-sky-400/30 bg-sky-500/15 px-2 py-1 text-[10px] text-sky-100 hover:bg-sky-500/25 disabled:opacity-40"
                                            >
                                              标记为 candidate
                                            </button>
                                          ) : null}
                                          {linkedCandidate.status === 'candidate' ? (
                                            <button
                                              ref={publishBtnRef}
                                              type="button"
                                              disabled={gateBusy}
                                              onClick={() => {
                                                const sum = linkedCandidate.latestBenchmarkSummary
                                                const warn =
                                                  !linkedCandidate.latestBenchmarkRunId ||
                                                  (sum && sum.recommendation !== 'publishable')
                                                if (warn) {
                                                  const ok = window.confirm(
                                                    '尚未跑 benchmark 或最新推荐不是 publishable。仍要发布为「已发布候选资产」吗？（不会改写 MiningPreset）',
                                                  )
                                                  if (!ok) return
                                                }
                                                setGateBusy(true)
                                                void (async () => {
                                                  const r = await publishMiningPromptCandidate(linkedCandidate.key)
                                                  setGateBusy(false)
                                                  if (!r.ok) {
                                                    window.alert(r.error.message)
                                                    return
                                                  }
                                                  setLinkedCandidate(r.data.candidate)
                                                })()
                                              }}
                                              className="rounded border border-emerald-400/30 bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40"
                                            >
                                              发布
                                            </button>
                                          ) : null}
                                          {linkedCandidate.status !== 'archived' ? (
                                            <button
                                              type="button"
                                              disabled={gateBusy}
                                              onClick={() => {
                                                if (!window.confirm('确定归档该候选？')) return
                                                setGateBusy(true)
                                                void (async () => {
                                                  const r = await archiveMiningPromptCandidate(linkedCandidate.key)
                                                  setGateBusy(false)
                                                  if (!r.ok) {
                                                    window.alert(r.error.message)
                                                    return
                                                  }
                                                  setLinkedCandidate(r.data.candidate)
                                                })()
                                              }}
                                              className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10 disabled:opacity-40"
                                            >
                                              归档
                                            </button>
                                          ) : null}
                                          {linkedCandidate.status === 'published' ? (
                                            <>
                                              <div className="w-full basis-full rounded border border-amber-500/20 bg-amber-950/15 px-2 py-1 text-[9px] leading-relaxed text-amber-100/90">
                                                该操作只会生成新的 MiningPreset 草案，不会自动替换当前已启用的挖矿工艺。
                                              </div>
                                              <button
                                                ref={presetDraftBtnRef}
                                                type="button"
                                                disabled={miningPresetDraftBusy}
                                                onClick={() => {
                                                  setMiningPresetDraftBusy(true)
                                                  void (async () => {
                                                    const r = await createMiningPresetDraftFromCandidate(
                                                      linkedCandidate.key,
                                                    )
                                                    setMiningPresetDraftBusy(false)
                                                    if (!r.ok) {
                                                      window.alert(`生成失败：${r.error.code}: ${r.error.message}`)
                                                      return
                                                    }
                                                    const p = r.data.createdMiningPreset
                                                    await refreshMiningPresetsAll()
                                                    window.alert(
                                                      `${r.data.message}\n\n新草案 key：${p.key}\n名称：${p.name}\nenabled=${p.enabled}（请到挖矿模板库审阅后再手动启用）`,
                                                    )
                                                  })()
                                                }}
                                                className="rounded border border-amber-400/35 bg-amber-500/15 px-2 py-1 text-[10px] text-amber-50 hover:bg-amber-500/25 disabled:opacity-40"
                                              >
                                                {miningPresetDraftBusy ? '生成中…' : '生成 MiningPreset 草案'}
                                              </button>
                                              {props.onOpenMiningPresets ? (
                                                <button
                                                  type="button"
                                                  onClick={() => props.onOpenMiningPresets?.()}
                                                  className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10"
                                                >
                                                  挖矿模板库
                                                </button>
                                              ) : null}
                                            </>
                                          ) : null}
                                          {props.onOpenMiningPromptCandidates ? (
                                            <button
                                              type="button"
                                              onClick={() => props.onOpenMiningPromptCandidates?.()}
                                              className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10"
                                            >
                                              打开候选管理页
                                            </button>
                                          ) : null}
                                          {props.onOpenEvaluationBenchmarkSets ? (
                                            <button
                                              type="button"
                                              onClick={() => props.onOpenEvaluationBenchmarkSets?.()}
                                              className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10"
                                            >
                                              评测基准
                                            </button>
                                          ) : null}
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="mt-2 text-[10px] text-white/40">
                                        本任务尚未关联已保存候选（保存后会记住到本机 localStorage）。
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ) : null}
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
                              markdown={pickResearchRunBodyMarkdown(loadedRunContent)}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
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

