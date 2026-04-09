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

export function loadOpenClawConfig(env) {
  const baseUrl = String(env.OPENCLAW_BASE_URL || '').trim()
  const hookToken = String(env.OPENCLAW_HOOK_TOKEN || '').trim()
  const agentId = String(env.OPENCLAW_AGENT_ID || '').trim()
  const callbackSecret = String(env.OPENCLAW_CALLBACK_SECRET || '').trim()
  const callbackBaseUrl = String(env.CALLBACK_BASE_URL || env.APP_BASE_URL || '').trim()

  return {
    baseUrl: baseUrl ? stripTrailingSlash(baseUrl) : '',
    hookToken,
    agentId,
    callbackSecret,
    callbackBaseUrl: callbackBaseUrl ? stripTrailingSlash(callbackBaseUrl) : '',
  }
}

export function resolveCallbackUrl(cfg, serverPort) {
  const base =
    cfg.callbackBaseUrl ||
    `http://127.0.0.1:${Number(serverPort || 8787)}` // 本地默认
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
  if (!cfg.hookToken) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_hook_token', message: '未配置 OPENCLAW_HOOK_TOKEN。' },
    }
  }
  if (!cfg.agentId) {
    return {
      ok: false,
      error: { code: 'missing_openclaw_agent_id', message: '未配置 OPENCLAW_AGENT_ID。' },
    }
  }

  // 待核实：OpenClaw Gateway hooks 的真实路径与鉴权方式。
  // 这里先用一个“可替换”的默认路径，并把 hookToken 放到 Authorization Bearer。
  const url = `${cfg.baseUrl}/gateway/hooks/${encodeURIComponent(cfg.hookToken)}`

  const requestPayload = {
    // 待核实字段名：agentId 是否为 agent_id / agent / id 等
    agentId: cfg.agentId,
    callbackUrl,
    // 关键：本地侧生成的关联 id 必须带出去
    taskId: task.id,
    executionId: execution.id,
    // 任务内容（作为挖矿输入的一部分；字段名待核实）
    input: {
      topic: task.topic,
      goal: task.goal,
      sourceScope: task.sourceScope,
      frequency: task.frequency,
      outputTemplate: task.outputTemplate,
    },
    pushedAt: nowIso(),
  }

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${cfg.hookToken}`,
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

