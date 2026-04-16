import type {
  RawMineArchive,
  RawMineArchiveListItem,
  RawMineArchiveStatus,
} from '../../domain/models'
import type {
  ContentDimensionSchema,
  ContentDimensionSchemaSnapshot,
} from '../../domain/contentDimensionSchema'
import type {
  MiningPromptRefinementProfile,
  MiningPromptRefinementResult,
} from '../../domain/miningPromptRefinementProfile'
import type { EvaluationBenchmarkSet } from '../../domain/evaluationBenchmarkSet'
import type { MiningPromptCandidate } from '../../domain/miningPromptCandidate'
import type { MiningPromptBenchmarkRun } from '../../domain/miningPromptBenchmarkRun'
import type {
  MiningPromptMutation,
  SmeltAnalysisLayer,
  SmeltPromptProfile,
  SmeltPromptProfileSnapshot,
} from '../../domain/smeltPromptProfile'
import type { AssetRef, AssetType, RunType } from '../../domain/assetIdentity'
import type { CorpusQueryItem, CorpusSource } from '../../domain/corpusSource'

export type { CorpusQueryItem, CorpusSource } from '../../domain/corpusSource'

export type ApiError = { code: string; message: string; details?: unknown }

/** POST 归档原矿后，服务端尝试经 Admin 写入远端 .md 的诊断结果 */
export type RemoteRawMdWriteResult =
  | {
      ok: true
      jobId: string
      filename: string
      filePath?: string
      folderPath?: string
      folderSource?: string
      folderIsFallback: boolean
      upstream?: unknown
    }
  | {
      ok: false
      jobId?: string
      filename?: string
      error?: ApiError
    }

export type ApiOk<T> = { ok: true; data: T }
export type ApiFail = { ok: false; error: ApiError }
export type ApiResp<T> = ApiOk<T> | ApiFail

export type ResearchJob = {
  id: string
  name: string
  enabled: boolean
  scheduleType: 'cron' | 'every' | 'at'
  scheduleValue: string
  timezone: string
  /** 执行层 jobId（OpenClaw）；首次运行时可能为空 */
  openclawJobId?: string
  presetKey: string
  /** 目录分组标识（相对语义）；由 OpenClaw Admin 解析为 workspace 下路径，勿填服务器绝对路径 */
  saveDir: string
  /** 调度真源（Story Forge）元信息：用于排障与去重；字段可能为空（旧数据）。 */
  lastTriggeredAt?: string | null
  lastTriggerStatus?: string
  lastTriggerError?: string
  /** 执行层错误上下文（用于直观看到 OpenClaw 500 细节；旧数据可能为空） */
  lastTriggerErrorStage?: string
  lastTriggerErrorCode?: string
  lastTriggerHttpStatus?: number | null
  lastTriggerRequestUrl?: string
  lastTriggerResponseBodyPreview?: string
  lastTriggerTraceId?: string
  lastCronMinuteKey?: string
  schedulerLeaseUntil?: string | null
  execStatus?: 'idle' | 'queued' | 'running' | 'succeeded' | 'failed' | string
  execTraceId?: string
  execRunId?: string
  execAcceptedAt?: string | null
  execFinishedAt?: string | null
  execErrorCode?: string
  execErrorMessage?: string
  execRawFilePath?: string
  lastRunId: string
  lastRunAt: string | null
  lastRunStatus: string
  lastSummary: string
  createdAt: string
  updatedAt: string
}

/** 定时研究 runs 列表项；runId 由 UI 从 Admin 透传条目中归一（id / runId / executionId / sessionId / run.id 等）。 */
export type ResearchRunItem = {
  runId: string
  status: string
  startedAt: string | null
  finishedAt: string | null
  durationMs?: number | null
  summary: string
  /** OpenClaw run-log 持久化的完整正文（若上游支持，则无需再调用 /content）。 */
  outputText?: string
  traceId?: string
}

export type ResearchRunTriggerData = {
  triggered: boolean
  accepted?: boolean
  upstreamOk?: boolean
  runId?: string
  upstream?: unknown
}

/** GET /api/research/presets：不含 prompt，仅元信息 */
export type ResearchPresetMeta = {
  key: string
  name: string
  description: string
  defaultCron: string
  defaultTimezone: string
  enabled?: boolean
}

/** 挖矿模板（MiningPreset），与 PromptTemplate 无关 */
export type MiningPreset = {
  assetType?: AssetType
  /** 统一来源引用（如由候选回流时含 mining_prompt_candidate） */
  sourceRefs?: AssetRef[]
  key: string
  name: string
  description: string
  prompt: string
  defaultCron: string
  defaultTimezone: string
  enabled: boolean
  /** 可选：默认从哪个已发布 CorpusSource 取原矿（定时研究页可一键检索） */
  defaultCorpusSourceKey?: string
  /** 由已发布 MiningPromptCandidate 回流生成草案时写入，用于可追溯匹配 */
  sourceMiningPromptCandidateKey?: string
  sourceMiningPromptCandidateName?: string
  createdAt: string
  updatedAt: string
  origin: 'builtin' | 'user'
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<ApiResp<T>> {
  try {
    const resp = await fetch(url, init)
    const text = await resp.text()
    try {
      return JSON.parse(text) as ApiResp<T>
    } catch {
      return {
        ok: false,
        error: {
          code: 'invalid_proxy_response',
          message: '代理层返回了非 JSON 响应。',
          details: { upstream_status: resp.status, upstream_body: text },
        },
      }
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, error: { code: 'network_error', message: msg } }
  }
}

export async function listJobs(): Promise<ApiResp<{ items: ResearchJob[]; diagnostics?: unknown }>> {
  return requestJson('/api/research/jobs')
}

export async function listResearchPresets(): Promise<ApiResp<{ items: ResearchPresetMeta[] }>> {
  return requestJson('/api/research/presets')
}

export async function listMiningPresets(): Promise<ApiResp<{ items: MiningPreset[] }>> {
  return requestJson('/api/research/mining-presets')
}

export async function getMiningPreset(key: string): Promise<ApiResp<{ preset: MiningPreset }>> {
  return requestJson(`/api/research/mining-presets/${encodeURIComponent(key)}`)
}

export async function createMiningPreset(
  body: Pick<
    MiningPreset,
    'key' | 'name' | 'description' | 'prompt' | 'defaultCron' | 'defaultTimezone' | 'enabled'
  > & { defaultCorpusSourceKey?: string },
): Promise<ApiResp<{ preset: MiningPreset }>> {
  return requestJson('/api/research/mining-presets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateMiningPreset(
  key: string,
  body: Partial<
    Pick<
      MiningPreset,
      'name' | 'description' | 'prompt' | 'defaultCron' | 'defaultTimezone' | 'enabled' | 'defaultCorpusSourceKey'
    >
  >,
): Promise<ApiResp<{ preset: MiningPreset }>> {
  return requestJson(`/api/research/mining-presets/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteMiningPreset(key: string): Promise<ApiResp<{ mode: string; key: string }>> {
  return requestJson(`/api/research/mining-presets/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function createJob(input: {
  presetKey: string
  name: string
  scheduleType: 'cron' | 'every' | 'at'
  scheduleValue: string
  timezone: string
  /** 可选；缺省时由服务端按名称 slug 推导 */
  saveDir?: string
}): Promise<ApiResp<{ job: ResearchJob; note?: string; upstream?: unknown }>> {
  return requestJson('/api/research/jobs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function patchJob(
  id: string,
  patch: Partial<
    Pick<ResearchJob, 'enabled' | 'name' | 'scheduleType' | 'scheduleValue' | 'timezone' | 'saveDir'>
  >,
): Promise<ApiResp<{ job: ResearchJob }>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
}

export async function runJob(id: string): Promise<ApiResp<ResearchRunTriggerData>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(id)}/run`, { method: 'POST' })
}

export async function listRuns(
  id: string,
  limit = 10,
): Promise<
  ApiResp<{
    jobId: string
    limit: number
    count: number
    runs: ResearchRunItem[]
  }>
> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(id)}/runs?limit=${encodeURIComponent(String(limit))}`)
}

/**
 * GET /api/research/jobs/:jobId/runs/:runId/content — Story Forge 本机解析正文（原矿/索引/listRuns 等），非 OpenClaw Admin 透传。
 * 展示层请用 `pickResearchRunBodyMarkdown` 归一正文（兼容 markdown/body 等与 content 并存）。
 */
export type ResearchRunContentPayload = {
  ok?: boolean
  jobId?: string
  runId?: string
  sessionKey?: string
  summary?: string
  content?: string
  markdown?: string
  body?: string
  previewContent?: string
  contentSource?: string
  contentLength?: number
  ts?: number
  [key: string]: unknown
}

export async function getResearchRunContent(
  jobId: string,
  runId: string,
): Promise<ApiResp<ResearchRunContentPayload>> {
  return requestJson(
    `/api/research/jobs/${encodeURIComponent(jobId)}/runs/${encodeURIComponent(runId)}/content`,
  )
}

/** Admin 列出的单条远端原矿 md；id 为未编码原始文件名 / relativePath */
export type RemoteRawMdFileRow = {
  id: string
  name: string
  relativePath: string
  size: number
  modifiedAt: string
}

/** GET /api/research/jobs/:jobId/remote-raw-md-files — 薄代理 Admin */
export type RemoteRawMdListPayload = {
  jobId?: string
  folderPath?: string
  folderSource?: string
  folderIsFallback?: boolean
  files?: RemoteRawMdFileRow[]
  [key: string]: unknown
}

/** GET .../remote-raw-md-files/:fileId/content */
export type RemoteRawMdContentPayload = {
  jobId?: string
  fileId?: string
  name?: string
  content?: string
  contentSource?: string
  summary?: string
  size?: number
  modifiedAt?: string
  [key: string]: unknown
}

export async function listRemoteRawMdFiles(
  jobId: string,
): Promise<ApiResp<RemoteRawMdListPayload>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/remote-raw-md-files`)
}

/** fileId 须为未编码的原始 id；请求路径中会 encodeURIComponent(fileId) */
export async function getRemoteRawMdContent(
  jobId: string,
  fileId: string,
): Promise<ApiResp<RemoteRawMdContentPayload>> {
  return requestJson(
    `/api/research/jobs/${encodeURIComponent(jobId)}/remote-raw-md-files/${encodeURIComponent(fileId)}/content`,
  )
}

/** 本地原矿真源：GET /api/research/jobs/:jobId/local-raw-md-files */
export type LocalRawMdListPayload = RemoteRawMdListPayload & {
  saveDir?: string
  primaryFolderPath?: string
  primaryExists?: boolean
  scannedFolders?: { strategy: string; folderPath: string; exists: boolean; fileCount: number }[]
  matchedStrategy?: string
  debug?: {
    jobId?: string
    localJobId?: string
    saveDir?: string
    openclawJobId?: string
  }
}

/** 本地原矿真源：GET /api/research/jobs/:jobId/local-raw-md-files/:fileId/content */
export type LocalRawMdContentPayload = RemoteRawMdContentPayload

export async function listLocalRawMdFiles(
  jobId: string,
): Promise<ApiResp<LocalRawMdListPayload>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/local-raw-md-files`)
}

export type MigrateLocalRawResult = {
  ok: true
  jobId: string
  saveDir: string
  sourceFolderPath: string
  targetFolderPath: string
  matchedStrategyBefore: string
  copiedCount: number
  skippedExistingCount: number
  failedCount: number
  updatedArchiveCount: number
  copiedFiles: string[]
  skippedFiles: string[]
  failedFiles: { name: string; code: string; message: string }[]
  scannedFolders?: unknown
  status?: string
  message?: string
}

export async function migrateLocalRawToPrimary(
  jobId: string,
): Promise<ApiResp<MigrateLocalRawResult>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/migrate-local-raw-to-primary`, {
    method: 'POST',
  })
}

export async function getLocalRawMdContent(
  jobId: string,
  fileId: string,
): Promise<ApiResp<LocalRawMdContentPayload>> {
  return requestJson(
    `/api/research/jobs/${encodeURIComponent(jobId)}/local-raw-md-files/${encodeURIComponent(fileId)}/content`,
  )
}

export async function deleteLocalRawMdFile(jobId: string, fileId: string): Promise<ApiResp<{ ok: true; jobId: string; fileId: string }>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/local-raw-md-files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  })
}

export type IngestRawMineReq = {
  traceId?: string
  source?: string
  runId: string
  presetKey: string
  title?: string
  content: string
  pushedAt?: number
}

export async function ingestRawMine(jobId: string, body: IngestRawMineReq): Promise<ApiResp<Record<string, unknown>>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/ingest-raw-mine`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export type IngestAuditPayload = {
  found: boolean
  audit?: {
    traceId?: string
    triggerSource?: string
    jobId: string
    saveDir?: string
    openclawJobId?: string
    presetKey?: string
    runId?: string
    filename?: string
    relativeFilePath?: string
    absoluteFilePath?: string
    serverDataDir?: string
    cwd?: string
    dirname?: string
    writeSucceededAt?: string
    archiveUpdated?: boolean
    archiveId?: string
    archiveMode?: string
    archiveRawFilePath?: string
    contentLength?: number
  }
  fileExists?: boolean
  archiveRawFileExists?: boolean
}

export async function getIngestAudit(jobId: string): Promise<ApiResp<IngestAuditPayload>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/ingest-audit`)
}

export type IngestReceiptPayload = {
  found: boolean
  receipt?: {
    jobId: string
    traceId?: string
    receivedAt?: string
    updatedAt?: string
    source?: string
    runId?: string
    presetKey?: string
    contentLength?: number
    status?: 'received' | 'processing' | 'failed' | 'succeeded'
    phase?: string
    errorCode?: string
    errorMessage?: string
    saveDirAtProcess?: string
    openclawJobId?: string
    relativeFilePath?: string
    absoluteFilePath?: string
    writeSucceededAt?: string
    archiveId?: string
    archiveMode?: string
    archiveRawFilePath?: string
  }
  fileExists?: boolean
  archiveRawFileExists?: boolean
}

export async function getIngestReceipt(jobId: string): Promise<ApiResp<IngestReceiptPayload>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/ingest-receipt`)
}

/** POST /api/research/jobs/:jobId/smelt-drafts — 组装远端正文熔矿输入包（Phase 5） */
export type SmeltResolvedFile = {
  fileId: string
  name: string
  contentLength: number
}

/** 熔矿 / 熔炼响应中语料使用回溯（字段均可选以保持兼容） */
export type SmeltCorpusSourceSummary = {
  corpusSourceKey: string
  corpusSourceName?: string
  selectedCorpusFileCount: number
  /** 相对语料根的路径预览，通常最多 5 条 */
  selectedCorpusRelativePathsPreview?: string[]
}

export type SmeltDraftsResult = {
  jobId: string
  selectedCount: number
  resolvedFiles: SmeltResolvedFile[]
  totalContentLength: number
  combinedPreview: string
  /** 合并全文；超过后端阈值时为 null，见 combinedContentOmitted */
  combinedContent: string | null
  combinedContentOmitted?: boolean
  message: string
  folderSource?: string
  folderIsFallback?: boolean
  corpusSourceSummary?: SmeltCorpusSourceSummary
}

/** 熔矿 / 熔炼：远端 fileId + 可选语料相对路径（服务端会再次读盘） */
export type SmeltInputPayload = {
  selectedFileIds?: string[]
  selectedCorpus?: { corpusSourceKey: string; relativePaths: string[] }
}

export async function postSmeltDrafts(
  jobId: string,
  payload: SmeltInputPayload,
): Promise<ApiResp<SmeltDraftsResult>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/smelt-drafts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

/** POST /api/research/jobs/:jobId/smelt-executions — 最小熔炼草案（Phase 6/7） */
export type SmeltExecutionResult = {
  runType?: RunType
  jobId: string
  selectedCount: number
  resolvedFiles: SmeltResolvedFile[]
  totalContentLength: number
  commonPatterns: string[]
  promptGapHints: string[]
  nextMiningQuestions: string[]
  smeltMarkdown: string
  /** 相对当前内容维度 schema，本轮仍看不清或证据不足的维度（可能为空数组） */
  dimensionCoverageGaps?: string[]
  /** 下一轮挖矿 prompt 的候选改进方向（可能省略） */
  miningPromptMutations?: MiningPromptMutation
  smeltPromptProfileKey: string
  smeltPromptProfileName: string
  smeltPromptProfileVersion: number
  smeltAnalysisLayer: SmeltAnalysisLayer
  smeltPromptProfileSnapshot?: SmeltPromptProfileSnapshot
  contentDimensionSchemaKey: string
  contentDimensionSchemaName: string
  contentDimensionSchemaVersion: number
  contentDimensionSchemaSnapshot?: ContentDimensionSchemaSnapshot
  message: string
  corpusSourceSummary?: SmeltCorpusSourceSummary
}

export async function postSmeltExecutions(
  jobId: string,
  body: SmeltInputPayload & {
    smeltPromptProfileKey: string
    contentDimensionSchemaKey?: string
  },
): Promise<ApiResp<SmeltExecutionResult>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/smelt-executions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** GET /api/research/jobs/:jobId/smelt-executions — 熔炼成功历史（供反推执行台） */
export type SmeltExecutionHistoryEntry = {
  id: string
  runType?: RunType
  runId?: string
  jobId: string
  createdAt: string
  execution: SmeltExecutionResult
}

export async function listSmeltExecutionsForJob(
  jobId: string,
): Promise<ApiResp<{ items: SmeltExecutionHistoryEntry[] }>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/smelt-executions`)
}

export async function listCorpusSources(): Promise<ApiResp<{ items: CorpusSource[] }>> {
  return requestJson('/api/research/corpus-sources')
}

export async function getCorpusSource(key: string): Promise<ApiResp<{ corpusSource: CorpusSource }>> {
  return requestJson(`/api/research/corpus-sources/${encodeURIComponent(key)}`)
}

export type CorpusSourceCreateBody = Pick<
  CorpusSource,
  'key' | 'name' | 'kind' | 'rootPath' | 'status' | 'version'
> & {
  description?: string
  includeGlobs?: string[]
  excludeGlobs?: string[]
  maxFiles?: number
}

export async function createCorpusSource(
  body: CorpusSourceCreateBody,
): Promise<ApiResp<{ corpusSource: CorpusSource }>> {
  return requestJson('/api/research/corpus-sources', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateCorpusSource(
  key: string,
  body: Partial<
    Pick<CorpusSource, 'name' | 'description' | 'rootPath' | 'status' | 'version'> & {
      includeGlobs?: string[]
      excludeGlobs?: string[]
      maxFiles?: number
    }
  >,
): Promise<ApiResp<{ corpusSource: CorpusSource }>> {
  return requestJson(`/api/research/corpus-sources/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteCorpusSource(key: string): Promise<ApiResp<{ key: string }>> {
  return requestJson(`/api/research/corpus-sources/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function duplicateCorpusSource(key: string): Promise<ApiResp<{ corpusSource: CorpusSource }>> {
  return requestJson(`/api/research/corpus-sources/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  })
}

export async function queryCorpusSource(
  key: string,
  body: { query: string; limit?: number },
): Promise<ApiResp<{ items: CorpusQueryItem[] }>> {
  return requestJson(`/api/research/corpus-sources/${encodeURIComponent(key)}/query`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** POST /api/research/mining-prompt-refinements — 旧 MiningPreset prompt + 熔炼结果 → 候选挖矿 Prompt（显式一步） */
export async function postMiningPromptRefinement(body: {
  refinementProfileKey: string
  /** 作为进化基线；服务端据此读取 MiningPreset.prompt 真源 */
  currentMiningPresetKey: string
  jobId?: string
  smeltExecution: SmeltExecutionResult
}): Promise<ApiResp<MiningPromptRefinementResult>> {
  return requestJson('/api/research/mining-prompt-refinements', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function listSmeltPromptProfiles(): Promise<ApiResp<{ items: SmeltPromptProfile[] }>> {
  return requestJson('/api/research/smelt-prompt-profiles')
}

export async function getSmeltPromptProfile(key: string): Promise<ApiResp<{ profile: SmeltPromptProfile }>> {
  return requestJson(`/api/research/smelt-prompt-profiles/${encodeURIComponent(key)}`)
}

export async function createSmeltPromptProfile(
  body: Omit<SmeltPromptProfile, 'id' | 'origin' | 'createdAt' | 'updatedAt'>,
): Promise<ApiResp<{ profile: SmeltPromptProfile }>> {
  return requestJson('/api/research/smelt-prompt-profiles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateSmeltPromptProfile(
  key: string,
  body: Partial<Omit<SmeltPromptProfile, 'id' | 'key' | 'origin' | 'createdAt' | 'updatedAt'>>,
): Promise<ApiResp<{ profile: SmeltPromptProfile }>> {
  return requestJson(`/api/research/smelt-prompt-profiles/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteSmeltPromptProfile(key: string): Promise<ApiResp<{ key: string }>> {
  return requestJson(`/api/research/smelt-prompt-profiles/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function duplicateSmeltPromptProfile(
  key: string,
): Promise<ApiResp<{ profile: SmeltPromptProfile }>> {
  return requestJson(`/api/research/smelt-prompt-profiles/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
  })
}

export async function listContentDimensionSchemas(): Promise<ApiResp<{ items: ContentDimensionSchema[] }>> {
  return requestJson('/api/research/content-dimension-schemas')
}

export async function getContentDimensionSchema(
  key: string,
): Promise<ApiResp<{ schema: ContentDimensionSchema }>> {
  return requestJson(`/api/research/content-dimension-schemas/${encodeURIComponent(key)}`)
}

export async function createContentDimensionSchema(
  body: Omit<ContentDimensionSchema, 'id' | 'origin' | 'createdAt' | 'updatedAt'>,
): Promise<ApiResp<{ schema: ContentDimensionSchema }>> {
  return requestJson('/api/research/content-dimension-schemas', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateContentDimensionSchema(
  key: string,
  body: Partial<Omit<ContentDimensionSchema, 'id' | 'key' | 'origin' | 'createdAt' | 'updatedAt'>>,
): Promise<ApiResp<{ schema: ContentDimensionSchema }>> {
  return requestJson(`/api/research/content-dimension-schemas/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteContentDimensionSchema(key: string): Promise<ApiResp<{ key: string }>> {
  return requestJson(`/api/research/content-dimension-schemas/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function duplicateContentDimensionSchema(
  key: string,
): Promise<ApiResp<{ schema: ContentDimensionSchema }>> {
  return requestJson(`/api/research/content-dimension-schemas/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
  })
}

export async function listMiningPromptRefinementProfiles(): Promise<
  ApiResp<{ items: MiningPromptRefinementProfile[] }>
> {
  return requestJson('/api/research/mining-prompt-refinement-profiles')
}

export async function getMiningPromptRefinementProfile(
  key: string,
): Promise<ApiResp<{ profile: MiningPromptRefinementProfile }>> {
  return requestJson(`/api/research/mining-prompt-refinement-profiles/${encodeURIComponent(key)}`)
}

export async function createMiningPromptRefinementProfile(
  body: Omit<MiningPromptRefinementProfile, 'id' | 'origin' | 'createdAt' | 'updatedAt'>,
): Promise<ApiResp<{ profile: MiningPromptRefinementProfile }>> {
  return requestJson('/api/research/mining-prompt-refinement-profiles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateMiningPromptRefinementProfile(
  key: string,
  body: Partial<Omit<MiningPromptRefinementProfile, 'id' | 'key' | 'origin' | 'createdAt' | 'updatedAt'>>,
): Promise<ApiResp<{ profile: MiningPromptRefinementProfile }>> {
  return requestJson(`/api/research/mining-prompt-refinement-profiles/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteMiningPromptRefinementProfile(key: string): Promise<ApiResp<{ key: string }>> {
  return requestJson(`/api/research/mining-prompt-refinement-profiles/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function duplicateMiningPromptRefinementProfile(
  key: string,
): Promise<ApiResp<{ profile: MiningPromptRefinementProfile }>> {
  return requestJson(`/api/research/mining-prompt-refinement-profiles/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
  })
}

export async function deleteJob(id: string): Promise<ApiResp<{ job: ResearchJob }>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function cronStatus(): Promise<ApiResp<Record<string, unknown>>> {
  return requestJson('/api/research/cron/status')
}

export async function listRawMineArchives(): Promise<ApiResp<{ items: RawMineArchiveListItem[] }>> {
  return requestJson('/api/research/raw-mine-archives')
}

export async function getRawMineArchive(id: string): Promise<ApiResp<{ archive: RawMineArchive }>> {
  return requestJson(`/api/research/raw-mine-archives/${encodeURIComponent(id)}`)
}

export async function createRawMineArchive(body: {
  title?: string
  presetKey: string
  jobId: string
  runId: string
  sessionKey?: string
  sourceSummary?: string
  rawMarkdown: string
  sourceMeta?: Record<string, unknown>
}): Promise<
  ApiResp<{ archive: RawMineArchive; duplicate?: boolean; remoteRawMdWrite?: RemoteRawMdWriteResult }>
> {
  return requestJson('/api/research/raw-mine-archives', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateRawMineArchive(
  id: string,
  patch: { title?: string; status?: RawMineArchiveStatus },
): Promise<ApiResp<{ archive: RawMineArchive }>> {
  return requestJson(`/api/research/raw-mine-archives/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  })
}

export async function listEvaluationBenchmarkSets(): Promise<ApiResp<{ items: EvaluationBenchmarkSet[] }>> {
  return requestJson('/api/research/evaluation-benchmark-sets')
}

export async function getEvaluationBenchmarkSet(
  key: string,
): Promise<ApiResp<{ benchmarkSet: EvaluationBenchmarkSet }>> {
  return requestJson(`/api/research/evaluation-benchmark-sets/${encodeURIComponent(key)}`)
}

export async function createEvaluationBenchmarkSet(
  body: Omit<EvaluationBenchmarkSet, 'id' | 'origin' | 'createdAt' | 'updatedAt'>,
): Promise<ApiResp<{ benchmarkSet: EvaluationBenchmarkSet }>> {
  return requestJson('/api/research/evaluation-benchmark-sets', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateEvaluationBenchmarkSet(
  key: string,
  body: Partial<Omit<EvaluationBenchmarkSet, 'id' | 'key' | 'origin' | 'createdAt' | 'updatedAt'>>,
): Promise<ApiResp<{ benchmarkSet: EvaluationBenchmarkSet }>> {
  return requestJson(`/api/research/evaluation-benchmark-sets/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteEvaluationBenchmarkSet(key: string): Promise<ApiResp<{ key: string }>> {
  return requestJson(`/api/research/evaluation-benchmark-sets/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function duplicateEvaluationBenchmarkSet(
  key: string,
): Promise<ApiResp<{ benchmarkSet: EvaluationBenchmarkSet }>> {
  return requestJson(`/api/research/evaluation-benchmark-sets/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
  })
}

export type CreateMiningPromptCandidateBody = {
  key?: string
  name: string
  description?: string
  candidateMiningPromptMarkdown: string
  refinementMarkdown?: string
  dimensionsToAdd?: string[]
  anglesToStrengthen?: string[]
  questionsToRemove?: string[]
  retrievalHints?: string[]
  sourceRefinementProfileKey?: string
  sourceRefinementProfileVersion?: number
  sourceSmeltPromptProfileKey?: string
  sourceSmeltPromptProfileVersion?: number
  sourceContentDimensionSchemaKey?: string
  sourceContentDimensionSchemaVersion?: number
}

export async function listMiningPromptCandidates(): Promise<ApiResp<{ items: MiningPromptCandidate[] }>> {
  return requestJson('/api/research/mining-prompt-candidates')
}

export async function getMiningPromptCandidate(
  key: string,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}`)
}

export async function createMiningPromptCandidate(
  body: CreateMiningPromptCandidateBody,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson('/api/research/mining-prompt-candidates', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function updateMiningPromptCandidate(
  key: string,
  body: Partial<
    Omit<
      MiningPromptCandidate,
      'id' | 'key' | 'status' | 'origin' | 'createdAt' | 'updatedAt' | 'latestBenchmarkRunId' | 'latestBenchmarkSummary'
    >
  >,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function deleteMiningPromptCandidate(key: string): Promise<ApiResp<{ key: string }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}`, {
    method: 'DELETE',
  })
}

export async function duplicateMiningPromptCandidate(
  key: string,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}/duplicate`, {
    method: 'POST',
  })
}

export async function markMiningPromptCandidateAsCandidate(
  key: string,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}/mark-candidate`, {
    method: 'POST',
  })
}

export async function publishMiningPromptCandidate(
  key: string,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}/publish`, {
    method: 'POST',
  })
}

export async function archiveMiningPromptCandidate(
  key: string,
): Promise<ApiResp<{ candidate: MiningPromptCandidate }>> {
  return requestJson(`/api/research/mining-prompt-candidates/${encodeURIComponent(key)}/archive`, {
    method: 'POST',
  })
}

export type CreateMiningPresetDraftFromCandidateBody = {
  baseMiningPresetKey?: string
}

export type CreatedMiningPresetDraftSummary = {
  key: string
  name: string
  /** 与真实模型一致；false 表示未启用，不会出现在默认可选 preset 列表 */
  enabled: boolean
  /** 语义标签：未启用的自建草案（MiningPreset 本身无独立 status 字段） */
  status: 'draft'
}

export async function createMiningPresetDraftFromCandidate(
  candidateKey: string,
  body?: CreateMiningPresetDraftFromCandidateBody,
): Promise<ApiResp<{ message: string; createdMiningPreset: CreatedMiningPresetDraftSummary }>> {
  return requestJson(
    `/api/research/mining-prompt-candidates/${encodeURIComponent(candidateKey)}/create-mining-preset-draft`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    },
  )
}

export async function postMiningPromptBenchmarkRun(body: {
  candidateKey: string
  benchmarkSetKey: string
}): Promise<ApiResp<{ run: MiningPromptBenchmarkRun; candidate: MiningPromptCandidate }>> {
  return requestJson('/api/research/mining-prompt-benchmark-runs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function listMiningPromptBenchmarkRuns(
  candidateKey?: string,
): Promise<ApiResp<{ items: MiningPromptBenchmarkRun[] }>> {
  const q = candidateKey ? `?candidateKey=${encodeURIComponent(candidateKey)}` : ''
  return requestJson(`/api/research/mining-prompt-benchmark-runs${q}`)
}

export async function getMiningPromptBenchmarkRun(
  id: string,
): Promise<ApiResp<{ run: MiningPromptBenchmarkRun }>> {
  return requestJson(`/api/research/mining-prompt-benchmark-runs/${encodeURIComponent(id)}`)
}

