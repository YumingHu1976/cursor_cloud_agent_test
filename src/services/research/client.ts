import type {
  RawMineArchive,
  RawMineArchiveListItem,
  RawMineArchiveStatus,
} from '../../domain/models'
import type {
  SmeltAnalysisLayer,
  SmeltPromptProfile,
  SmeltPromptProfileSnapshot,
} from '../../domain/smeltPromptProfile'

export type ApiError = { code: string; message: string; details?: unknown }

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
  openclawJobId: string
  presetKey: string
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
  key: string
  name: string
  description: string
  prompt: string
  defaultCron: string
  defaultTimezone: string
  enabled: boolean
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
  body: Pick<MiningPreset, 'key' | 'name' | 'description' | 'prompt' | 'defaultCron' | 'defaultTimezone' | 'enabled'>,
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
    Pick<MiningPreset, 'name' | 'description' | 'prompt' | 'defaultCron' | 'defaultTimezone' | 'enabled'>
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
}): Promise<ApiResp<{ job: ResearchJob; note?: string; upstream?: unknown }>> {
  return requestJson('/api/research/jobs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function patchJob(
  id: string,
  patch: Partial<Pick<ResearchJob, 'enabled' | 'name' | 'scheduleType' | 'scheduleValue' | 'timezone'>>,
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
): Promise<ApiResp<{ jobId: string; limit: number; count: number; runs: ResearchRunItem[] }>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(id)}/runs?limit=${encodeURIComponent(String(limit))}`)
}

/** GET /api/research/jobs/:jobId/runs/:runId/content — 透传 Admin 正文载荷 */
export type ResearchRunContentPayload = {
  ok?: boolean
  jobId?: string
  runId?: string
  sessionKey?: string
  summary?: string
  content?: string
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

/** POST /api/research/jobs/:jobId/smelt-drafts — 组装远端正文熔矿输入包（Phase 5） */
export type SmeltResolvedFile = {
  fileId: string
  name: string
  contentLength: number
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
}

export async function postSmeltDrafts(
  jobId: string,
  selectedFileIds: string[],
): Promise<ApiResp<SmeltDraftsResult>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/smelt-drafts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ selectedFileIds }),
  })
}

/** POST /api/research/jobs/:jobId/smelt-executions — 最小熔炼草案（Phase 6/7） */
export type SmeltExecutionResult = {
  jobId: string
  selectedCount: number
  resolvedFiles: SmeltResolvedFile[]
  totalContentLength: number
  commonPatterns: string[]
  promptGapHints: string[]
  nextMiningQuestions: string[]
  smeltMarkdown: string
  smeltPromptProfileKey: string
  smeltPromptProfileName: string
  smeltPromptProfileVersion: number
  smeltAnalysisLayer: SmeltAnalysisLayer
  smeltPromptProfileSnapshot?: SmeltPromptProfileSnapshot
  message: string
}

export async function postSmeltExecutions(
  jobId: string,
  body: { selectedFileIds: string[]; smeltPromptProfileKey: string },
): Promise<ApiResp<SmeltExecutionResult>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(jobId)}/smelt-executions`, {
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
}): Promise<ApiResp<{ archive: RawMineArchive }>> {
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

