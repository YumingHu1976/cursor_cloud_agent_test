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

/**
 * 将 Admin base URL 中的 localhost / ::1 规范为 127.0.0.1，避免 Node fetch 优先走 IPv6
 * 而 Admin 仅监听 IPv4 时出现 ECONNREFUSED，进而在代理层被误感知为「502 网关失败」。
 * （Docker 等场景请显式使用 host.docker.internal，勿依赖本替换。）
 */
function normalizeAdminFetchBaseUrl(raw) {
  const base = stripTrailingSlash(String(raw || '').trim())
  if (!base || !isLikelyHttpUrl(base)) return base
  try {
    const u = new URL(base)
    if (u.hostname === 'localhost' || u.hostname === '::1') {
      u.hostname = '127.0.0.1'
      return stripTrailingSlash(u.toString())
    }
  } catch {
    /* keep base */
  }
  return base
}

export function loadOpenClawAdminConfig(env) {
  const rawBase = String(env.OPENCLAW_ADMIN_BASE_URL || '').trim()
  const baseUrl = rawBase ? normalizeAdminFetchBaseUrl(rawBase) : ''
  const token = String(env.OPENCLAW_ADMIN_TOKEN || '').trim()
  return {
    baseUrl,
    token,
  }
}

function safeTextPreview(text, max = 1600) {
  const t = String(text ?? '')
  if (t.length <= max) return t
  return `${t.slice(0, max)}\n…（已截断，原长=${t.length}）`
}

/** 诊断日志用：脱敏 headers，避免 token 泄露 */
function redactHeadersForDiag(headers) {
  const h = headers && typeof headers === 'object' ? headers : {}
  const out = { ...h }
  const tok = String(out['x-admin-token'] || '')
  if (tok) out['x-admin-token'] = tok.length > 8 ? `${tok.slice(0, 4)}…${tok.slice(-4)}` : '(set)'
  return out
}

function pickTraceIdFromHeaders(headers) {
  try {
    const candidates = [
      headers?.get?.('x-trace-id'),
      headers?.get?.('x-request-id'),
      headers?.get?.('x-correlation-id'),
    ]
    for (const v of candidates) {
      const s = String(v || '').trim()
      if (s) return s
    }
  } catch {
    /* ignore */
  }
  return ''
}

/**
 * 将 OpenClaw Admin 代理错误映射为对浏览器返回的 HTTP 状态。
 * - 上游 HTTP 错误：沿用 details.status（4xx/5xx）。
 * - 未配置或占位符 URL/token：503，便于与「Admin 返回 5xx」区分。
 * - 本机连不上 Admin（fetch 抛错等）：502。
 */
export function httpStatusFromOpenClawError(error) {
  if (!error || typeof error !== 'object') return 502
  const details = error.details
  const st =
    details && typeof details === 'object' && 'status' in details ? Number(details.status) : NaN
  if (Number.isFinite(st) && st >= 400 && st < 600) return st
  const code = String(error.code || '')
  if (code === 'missing_openclaw_admin_base_url' || code === 'missing_openclaw_admin_token') return 503
  return 502
}

async function requestJson(cfg, method, path, body, opts) {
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
  const traceId = String(opts?.traceId || '').trim()
  const timeoutMs = opts?.timeoutMs !== undefined ? Number(opts.timeoutMs) : NaN
  const headers = {
    'content-type': 'application/json',
    'x-admin-token': cfg.token,
    ...(traceId ? { 'x-trace-id': traceId } : {}),
  }

  try {
    const controller = new AbortController()
    let timer = null
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => controller.abort(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs)
    }
    const resp = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    if (timer) clearTimeout(timer)
    const text = await resp.text()
    let parsed = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = { rawText: text }
    }
    if (!resp.ok) {
      const upstreamTraceId = pickTraceIdFromHeaders(resp.headers)
      const responseTextPreview = safeTextPreview(text)
      const requestBodyPreview =
        body === undefined ? '' : safeTextPreview(typeof body === 'string' ? body : JSON.stringify(body))
      // [DIAG] 上游非 2xx：打印完整 URL、Method、脱敏 Headers、响应体前 500 字符（text 已在上方 await resp.text()）
      // eslint-disable-next-line no-console
      console.warn('[openclaw_admin][DIAG] upstream error', {
        status: resp.status,
        method,
        url,
        headers: redactHeadersForDiag(headers),
        responseBodyHead500: safeTextPreview(text, 500),
        traceId: upstreamTraceId || traceId || '',
      })
      return {
        ok: false,
        error: {
          code: 'openclaw_admin_http_error',
          message: `OpenClaw Admin API 失败（HTTP ${resp.status}）。`,
          details: {
            status: resp.status,
            method,
            url,
            traceId: upstreamTraceId || traceId || '',
            requestBodyPreview,
            responseTextPreview,
            responseJson: parsed && typeof parsed === 'object' ? parsed : null,
          },
        },
      }
    }
    return { ok: true, data: parsed }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      error: {
        code: 'openclaw_admin_fetch_failed',
        message: msg,
        details: {
          method,
          url,
          traceId: String(opts?.traceId || '').trim(),
        },
      },
    }
  }
}

export async function getCronStatus(cfg) {
  return requestJson(cfg, 'GET', '/api/cron/status', undefined, {})
}

export async function listJobs(cfg) {
  return requestJson(cfg, 'GET', '/api/cron/jobs', undefined, {})
}

export async function createJob(cfg, payload, opts = {}) {
  return requestJson(cfg, 'POST', '/api/cron/jobs', payload, opts)
}

export async function updateJob(cfg, jobId, payload, opts = {}) {
  return requestJson(
    cfg,
    'PATCH',
    `/api/cron/jobs/${encodeURIComponent(jobId)}`,
    payload,
    opts,
  )
}

export async function runJob(cfg, jobId, opts = {}) {
  return requestJson(cfg, 'POST', `/api/cron/jobs/${encodeURIComponent(jobId)}/run`, undefined, opts)
}

export async function listRuns(cfg, jobId, limit, opts = {}) {
  const qs = limit ? `?limit=${encodeURIComponent(String(limit))}` : ''
  return requestJson(cfg, 'GET', `/api/cron/jobs/${encodeURIComponent(jobId)}/runs${qs}`, undefined, opts)
}

export async function getRunContent(cfg, jobId, runId, opts = {}) {
  return requestJson(
    cfg,
    'GET',
    `/api/cron/jobs/${encodeURIComponent(jobId)}/runs/${encodeURIComponent(runId)}/content`,
    undefined,
    opts,
  )
}

/** Admin：列出某 job 安全目录下的远端 .md 原矿文件（未编码 id，由 Admin 返回）。 */
export async function listJobRawMdFiles(cfg, jobId) {
  return requestJson(cfg, 'GET', `/api/cron/jobs/${encodeURIComponent(jobId)}/raw-md-files`, undefined, {})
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
    undefined,
    {},
  )
}

/**
 * Admin：在 job 绑定的远端安全目录写入原矿 .md（双机架构下由 Admin 本机落盘）。
 * @param {{ baseUrl: string, token: string }} cfg
 * @param {string} jobId
 * @param {{ filename: string, content: string }} payload
 */
export async function writeJobRawMdFile(cfg, jobId, payload) {
  const id = String(jobId || '').trim()
  if (!id) {
    return { ok: false, error: { code: 'invalid_job_id', message: 'jobId 不能为空。' } }
  }
  const filename = String(payload?.filename || '').trim()
  const content = String(payload?.content ?? '')
  if (!filename) {
    return { ok: false, error: { code: 'invalid_filename', message: 'filename 不能为空。' } }
  }
  return requestJson(cfg, 'POST', `/api/cron/jobs/${encodeURIComponent(id)}/raw-md-files`, {
    filename,
    content,
  }, {})
}

export async function deleteJob(cfg, jobId) {
  return requestJson(cfg, 'DELETE', `/api/cron/jobs/${encodeURIComponent(jobId)}`, undefined, {})
}

