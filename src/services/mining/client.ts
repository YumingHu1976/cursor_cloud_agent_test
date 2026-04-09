export type ApiError = { code: string; message: string; details?: unknown }

export type ApiOk<T> = { ok: true; data: T }
export type ApiFail = { ok: false; error: ApiError }
export type ApiResp<T> = ApiOk<T> | ApiFail

export type MiningTask = {
  id: string
  topic: string
  goal: string
  sourceScope: string
  frequency: 'manual' | 'daily'
  outputTemplate: string
  status: 'idle' | 'queued' | 'running' | 'success' | 'failed'
  lastRunAt: string | null
  lastResultSummary: string
  lastError: string
  createdAt: string
  updatedAt: string
}

export type MiningExecution = {
  id: string
  taskId: string
  triggerType: 'manual' | 'cron' | 'retry'
  status: 'queued' | 'running' | 'success' | 'failed'
  requestPayload: unknown
  responsePayload: unknown
  resultSummary: string
  resultItems: unknown[]
  resultSources: unknown[]
  errorMessage: string
  startedAt: string
  finishedAt: string | null
  callbackPayload?: unknown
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

export async function createTask(input: {
  topic: string
  goal: string
  sourceScope?: string
  frequency?: 'manual' | 'daily'
  outputTemplate?: string
}): Promise<ApiResp<{ task: MiningTask }>> {
  return requestJson('/api/mining/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export async function listTasks(): Promise<ApiResp<{ items: MiningTask[] }>> {
  return requestJson('/api/mining/tasks')
}

export async function getTask(
  id: string,
): Promise<ApiResp<{ task: MiningTask; latestExecution: MiningExecution | null }>> {
  return requestJson(`/api/mining/tasks/${encodeURIComponent(id)}`)
}

export async function runTask(
  id: string,
): Promise<ApiResp<{ task: MiningTask; execution: MiningExecution; note?: string }>> {
  return requestJson(`/api/mining/tasks/${encodeURIComponent(id)}/run`, { method: 'POST' })
}

export async function listExecutions(
  taskId: string,
): Promise<ApiResp<{ items: MiningExecution[] }>> {
  return requestJson(`/api/mining/tasks/${encodeURIComponent(taskId)}/executions`)
}

