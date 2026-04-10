function stripTrailingSlash(s) {
  return String(s || '').replace(/\/+$/, '')
}

function nowIso() {
  return new Date().toISOString()
}

function safeJson(x) {
  try {
    return JSON.stringify(x)
  } catch {
    return '"[unserializable]"'
  }
}

function normalizeInboundPath(p) {
  const raw = String(p || '').trim()
  if (!raw) return ''
  const noLeading = raw.replace(/^\/+/, '')
  return `/${noLeading}`
}

export function loadOpenClawConfig(env) {
  const baseUrl = String(env.OPENCLAW_BASE_URL || '').trim()
  const agentId = String(env.OPENCLAW_AGENT_ID || '').trim()
  const clientId = String(env.OPENCLAW_CLIENT_ID || '').trim()
  const clientSecret = String(env.OPENCLAW_CLIENT_SECRET || '').trim()
  const inboundPath = normalizeInboundPath(env.OPENCLAW_INBOUND_PATH || '')
  const callbackSecret = String(env.OPENCLAW_CALLBACK_SECRET || '').trim()
  const callbackBaseUrl = String(env.CALLBACK_BASE_URL || '').trim()

  return {
    baseUrl: baseUrl ? stripTrailingSlash(baseUrl) : '',
    agentId,
    clientId,
    clientSecret,
    inboundPath,
    callbackSecret,
    callbackBaseUrl: callbackBaseUrl ? stripTrailingSlash(callbackBaseUrl) : '',
  }
}

export function resolveCallbackUrl(cfg, serverPort) {
  // 不再 fallback 到 127.0.0.1；若未配置则返回空串（callback 模式可选/预留）
  const base = String(cfg?.callbackBaseUrl || '').trim()
  if (!base) return ''
  return `${stripTrailingSlash(base)}/api/mining/openclaw/callback`
}

/**
 * 触发 OpenClaw 一次执行（适配层：字段/路径需按官方文档对齐）。
 *
 * 注意：
 * - 本函数会把 taskId + executionId 一并带出去（本地生成 executionId 的策略写死）。
 * - 具体上游接口/字段名尚待官方核实，本函数仅提供“可替换适配层”的最小骨架。
 */
export async function triggerMiningRun(deps) {
  const { cfg, task, execution, callbackUrl, logger } = deps

  if (!cfg.baseUrl) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_base_url', message: '未配置 OPENCLAW_BASE_URL。' },
    }
  }
  if (!cfg.clientId) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_client_id', message: '未配置 OPENCLAW_CLIENT_ID。' },
    }
  }
  if (!cfg.clientSecret) {
    return {
      ok: false,
      error: {
        code: 'missing_openclaw_client_secret',
        message: '未配置 OPENCLAW_CLIENT_SECRET。',
      },
    }
  }
  if (!cfg.inboundPath) {
    return {
      ok: false,
      error: {
        code: 'missing_openclaw_inbound_path',
        message: '未配置 OPENCLAW_INBOUND_PATH。',
      },
    }
  }
  if (!cfg.agentId) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_agent_id', message: '未配置 OPENCLAW_AGENT_ID。' },
    }
  }

  // integration-hub inbound
  const url = `${cfg.baseUrl}${cfg.inboundPath}`

  // OPENCLAW_AGENT_ID 只做最小承载：写入 prompt 文本，不假设上游识别独立 agent 字段
  const promptLines = [
    `agent=${cfg.agentId}`,
    `topic: ${String(task.topic || '').trim()}`,
    `goal: ${String(task.goal || '').trim()}`,
    `sourceScope: ${String(task.sourceScope || '').trim()}`,
    `outputTemplate: ${String(task.outputTemplate || '').trim()}`,
  ]
  const prompt = promptLines.filter((x) => x.trim()).join('\n')

  const textObj = {
    taskId: task.id,
    executionId: execution.id,
    prompt,
  }
  if (String(callbackUrl || '').trim()) {
    textObj.callbackUrl = String(callbackUrl).trim()
  }

  const requestPayload = {
    source_app: 'story-forge-lab',
    scene: 'mining-task',
    session_id: execution.id,
    user_id: 'story-forge-lab',
    message_type: 'task_request',
    text: JSON.stringify(textObj),
  }

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-client-id': cfg.clientId,
        'x-client-secret': cfg.clientSecret,
      },
      body: JSON.stringify(requestPayload),
    })
    const text = await resp.text()
    let parsed = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = { rawText: text }
    }
    if (!resp.ok) {
      logger?.error?.(
        `[openclaw.trigger] non-2xx ${resp.status} body=${safeJson(parsed)}`,
      )
      return {
        ok: false,
        error: {
          code: 'openclaw_trigger_failed',
          message: `OpenClaw 触发失败（HTTP ${resp.status}）。`,
          details: parsed,
        },
        requestPayload,
        responsePayload: parsed,
      }
    }

    logger?.info?.(`[openclaw.trigger] ok executionId=${execution.id}`)
    return {
      ok: true,
      requestPayload,
      responsePayload: parsed,
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    logger?.error?.(`[openclaw.trigger] exception ${msg}`)
    return {
      ok: false,
      error: { code: 'openclaw_trigger_exception', message: msg },
      requestPayload,
      responsePayload: null,
    }
  }
}

/**
 * callback 鉴权：最低保底版
 * - header: x-openclaw-callback-secret
 * - 与 OPENCLAW_CALLBACK_SECRET 做等值比较
 */
export function verifyCallbackSecret(req, cfg) {
  const expected = String(cfg?.callbackSecret || '').trim()
  if (!expected) {
    return {
      ok: false,
      error: { code: 'missing_callback_secret', message: '未配置 OPENCLAW_CALLBACK_SECRET。' },
    }
  }
  const got = String(req?.headers?.['x-openclaw-callback-secret'] || '').trim()
  if (!got) {
    return {
      ok: false,
      error: { code: 'missing_callback_header', message: '缺少 x-openclaw-callback-secret。' },
    }
  }
  if (got !== expected) {
    return {
      ok: false,
      error: { code: 'invalid_callback_secret', message: 'callback secret 校验失败。' },
    }
  }
  return { ok: true }
}

/**
 * callback payload 映射：适配层（不要把未核实字段写死为事实）
 * - 优先识别 executionId
 * - taskId 作为兜底
 */
export function mapCallbackPayload(rawBody) {
  const body = rawBody && typeof rawBody === 'object' ? rawBody : {}

  const pick = (...keys) => {
    for (const k of keys) {
      if (typeof body?.[k] === 'string' && String(body[k]).trim()) return String(body[k]).trim()
    }
    return ''
  }

  const executionId = pick('executionId', 'execution_id', 'executionID', 'runId', 'run_id')
  const taskId = pick('taskId', 'task_id')

  const statusRaw = pick('status', 'state', 'resultStatus')
  const status =
    statusRaw === 'success' || statusRaw === 'succeeded'
      ? 'success'
      : statusRaw === 'failed' || statusRaw === 'error'
        ? 'failed'
        : 'running'

  const summary =
    typeof body?.summary === 'string'
      ? body.summary
      : typeof body?.resultSummary === 'string'
        ? body.resultSummary
        : ''

  const items = Array.isArray(body?.items) ? body.items : Array.isArray(body?.result?.items) ? body.result.items : []
  const sources = Array.isArray(body?.sources) ? body.sources : Array.isArray(body?.result?.sources) ? body.result.sources : []

  const error =
    typeof body?.error === 'string'
      ? body.error
      : body?.error
        ? body.error
        : typeof body?.message === 'string'
          ? body.message
          : ''

  const pushedAt =
    typeof body?.pushedAt === 'string'
      ? body.pushedAt
      : typeof body?.finishedAt === 'string'
        ? body.finishedAt
        : nowIso()

  return {
    executionId,
    taskId,
    status,
    summary,
    items,
    sources,
    error,
    rawPayload: rawBody,
    pushedAt,
  }
}

