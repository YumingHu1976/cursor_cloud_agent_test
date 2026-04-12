function stripTrailingSlash(s) {
  return String(s || '').replace(/\/+$/, '')
}

function hasValue(s) {
  return String(s || '').trim().length > 0
}

function isPlaceholder(v) {
  const s = String(v || '').trim()
  return /^__FILL_[A-Z0-9_]+__$/.test(s)
}

function isLikelyHttpUrl(v) {
  const s = String(v || '').trim()
  return /^https?:\/\//i.test(s)
}

export function loadOpenClawAdminConfig(env) {
  const baseUrl = String(env.OPENCLAW_ADMIN_BASE_URL || '').trim()
  const token = String(env.OPENCLAW_ADMIN_TOKEN || '').trim()
  return {
    baseUrl: baseUrl ? stripTrailingSlash(baseUrl) : '',
    token,
  }
}

async function requestJson(cfg, method, path, body) {
  if (!hasValue(cfg?.baseUrl) || isPlaceholder(cfg.baseUrl) || !isLikelyHttpUrl(cfg.baseUrl)) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_admin_base_url', message: '未配置 OPENCLAW_ADMIN_BASE_URL。' },
    }
  }
  if (!hasValue(cfg?.token) || isPlaceholder(cfg.token)) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_admin_token', message: '未配置 OPENCLAW_ADMIN_TOKEN。' },
    }
  }

  const url = `${cfg.baseUrl}${path.startsWith('/') ? '' : '/'}${path}`
  const headers = {
    'content-type': 'application/json',
    'x-admin-token': cfg.token,
  }

  try {
    const resp = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await resp.text()
    let parsed = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = { rawText: text }
    }
    if (!resp.ok) {
      return {
        ok: false,
        error: {
          code: 'openclaw_admin_http_error',
          message: `OpenClaw Admin API 失败（HTTP ${resp.status}）。`,
          details: { status: resp.status, body: parsed },
        },
      }
    }
    return { ok: true, data: parsed }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, error: { code: 'openclaw_admin_fetch_failed', message: msg } }
  }
}

export async function getCronStatus(cfg) {
  return requestJson(cfg, 'GET', '/api/cron/status')
}

export async function listJobs(cfg) {
  return requestJson(cfg, 'GET', '/api/cron/jobs')
}

export async function createJob(cfg, payload) {
  return requestJson(cfg, 'POST', '/api/cron/jobs', payload)
}

export async function updateJob(cfg, jobId, payload) {
  return requestJson(cfg, 'PATCH', `/api/cron/jobs/${encodeURIComponent(jobId)}`, payload)
}

export async function runJob(cfg, jobId) {
  return requestJson(cfg, 'POST', `/api/cron/jobs/${encodeURIComponent(jobId)}/run`)
}

export async function listRuns(cfg, jobId, limit) {
  const qs = limit ? `?limit=${encodeURIComponent(String(limit))}` : ''
  return requestJson(cfg, 'GET', `/api/cron/jobs/${encodeURIComponent(jobId)}/runs${qs}`)
}

export async function getRunContent(cfg, jobId, runId) {
  return requestJson(
    cfg,
    'GET',
    `/api/cron/jobs/${encodeURIComponent(jobId)}/runs/${encodeURIComponent(runId)}/content`,
  )
}

/** Admin：列出某 job 安全目录下的远端 .md 原矿文件（未编码 id，由 Admin 返回）。 */
export async function listJobRawMdFiles(cfg, jobId) {
  return requestJson(cfg, 'GET', `/api/cron/jobs/${encodeURIComponent(jobId)}/raw-md-files`)
}

/**
 * Admin：读取某 job 下指定原矿 md 正文。fileId 为未编码的原始 id/relativePath，拼 URL 时必须 encodeURIComponent。
 */
export async function getJobRawMdFileContent(cfg, jobId, fileId) {
  const encodedFileId = encodeURIComponent(String(fileId || '').trim())
  return requestJson(
    cfg,
    'GET',
    `/api/cron/jobs/${encodeURIComponent(jobId)}/raw-md-files/${encodedFileId}/content`,
  )
}

export async function deleteJob(cfg, jobId) {
  return requestJson(cfg, 'DELETE', `/api/cron/jobs/${encodeURIComponent(jobId)}`)
}

