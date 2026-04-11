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

export async function deleteJob(id: string): Promise<ApiResp<{ job: ResearchJob }>> {
  return requestJson(`/api/research/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function cronStatus(): Promise<ApiResp<Record<string, unknown>>> {
  return requestJson('/api/research/cron/status')
}

