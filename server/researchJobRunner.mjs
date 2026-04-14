import { loadOpenClawAdminConfig, runJob, createJob } from './openclawAdminClient.mjs'
import {
  getLocalResearchJob,
  setLocalResearchJobOpenclawJobId,
  updateLocalResearchJobAfterRun,
  updateLocalResearchJobExecStatus,
  updateLocalResearchJobSchedulerMeta,
} from './researchJobsStore.mjs'
import { getResearchPresetForJob } from './miningPresetsStore.mjs'
import { logExecEvent, newExecTraceId } from './execLog.mjs'

function isTimeoutMessage(msg) {
  const s = String(msg || '').toLowerCase()
  return s.includes('timeout') || s.includes('timed out') || s.includes('aborted')
}

/**
 * 触发 run 的唯一目标是“尽快让执行层受理”。在网关/反代不稳定时，run 可能已被受理但返回 5xx/超时。
 * 这里用最小启发式：遇到明显的超时/网关错误时，将其视为“可能已受理”，返回 queued 并等待异步回调定案。
 */
function shouldAssumeAcceptedOnTriggerError(err) {
  if (!err || typeof err !== 'object') return false
  const code = String(err.code || '').trim()
  if (code === 'openclaw_admin_fetch_failed') {
    return isTimeoutMessage(err.message)
  }
  if (code !== 'openclaw_admin_http_error') return false
  const det = err.details && typeof err.details === 'object' ? err.details : {}
  const st = 'status' in det ? Number(det.status) : NaN
  if (![500, 502, 503, 504].includes(st)) return false
  const resp = 'responseTextPreview' in det ? String(det.responseTextPreview || '') : ''
  const rlow = resp.toLowerCase()
  // 常见反代/网关超时页（HTML/关键词），不代表执行层未受理
  if (rlow.includes('<html') || rlow.includes('gateway') || rlow.includes('timeout') || rlow.includes('upstream')) {
    return true
  }
  return false
}

function readOpenClawTriggerTimeoutMs(env) {
  const raw = Number(String(env?.OPENCLAW_ADMIN_TRIGGER_TIMEOUT_MS || '').trim())
  if (!Number.isFinite(raw)) return 15_000
  // 触发应尽量快返回，但也要给内网 Admin 一点余量；避免把“慢但正常”误判成超时
  return Math.min(120_000, Math.max(1_000, Math.floor(raw)))
}

/** 从 OpenClaw Admin HTTP 错误里抽取可读原因（优先 JSON 字段，其次响应体预览）。 */
function pickOpenClawAdminErrorDetail(err) {
  if (!err || typeof err !== 'object') return ''
  const det = err.details && typeof err.details === 'object' ? err.details : {}
  const rj = det.responseJson
  if (rj && typeof rj === 'object' && !Array.isArray(rj)) {
    const o = rj
    const nested = o.error && typeof o.error === 'object' ? o.error : null
    const candidates = [
      nested && typeof nested.message === 'string' ? nested.message : '',
      typeof o.message === 'string' ? o.message : '',
      typeof o.error === 'string' ? o.error : '',
      typeof o.detail === 'string' ? o.detail : '',
      typeof o.reason === 'string' ? o.reason : '',
    ].map((s) => String(s || '').trim())
    const hit = candidates.find((s) => s.length > 0)
    if (hit) return hit
  }
  const prev = String(det.responseTextPreview || '').trim()
  if (prev) return prev.length > 800 ? `${prev.slice(0, 800)}…` : prev
  return ''
}

/**
 * 复用“手动运行一次”的服务端执行路径：
 * - job 定义真源在 Story Forge（本地 store）
 * - OpenClaw 仅为执行层：必要时首次执行懒创建执行层 job（副本），并回写 openclawJobId
 */
export async function triggerResearchJobOnce(p) {
  const jobId = String(p?.jobId || '').trim()
  if (!jobId) return { ok: false, status: 400, code: 'invalid_job_id', message: 'jobId 不能为空。' }

  const adminCfg = p?.adminCfg || loadOpenClawAdminConfig(process.env)
  const triggerSource = String(p?.source || 'manual').trim() || 'manual'
  const traceId = String(p?.traceId || '').trim() || newExecTraceId('exec')
  const triggerTimeoutMs = readOpenClawTriggerTimeoutMs(process.env)

  const local = await getLocalResearchJob(jobId)
  if (!local) {
    logExecEvent('warn', 'research.trigger.not_found', {
      traceId,
      triggerSource,
      status: 'failed',
      jobId,
      errorCode: 'not_found',
      errorMessage: '任务不存在。',
    })
    return { ok: false, status: 404, code: 'not_found', message: '任务不存在。', traceId, triggerSource, jobId }
  }
  if (local.enabled === false) {
    logExecEvent('info', 'research.trigger.skipped', {
      traceId,
      triggerSource,
      status: 'skipped',
      reason: 'disabled',
      jobId,
      presetKey: local.presetKey,
      saveDir: local.saveDir,
      scheduleType: local.scheduleType,
      scheduleValue: local.scheduleValue,
      timezone: local.timezone,
    })
    return { ok: false, status: 400, code: 'job_disabled', message: '任务已停用，无法触发执行。', traceId, triggerSource, jobId }
  }

  logExecEvent('info', 'research.trigger.start', {
    traceId,
    triggerSource,
    status: 'start',
    jobId,
    presetKey: local.presetKey,
    saveDir: local.saveDir,
    scheduleType: local.scheduleType,
    scheduleValue: local.scheduleValue,
    timezone: local.timezone,
    openclawJobId: local.openclawJobId || '',
  })

  const now = new Date()
  await updateLocalResearchJobSchedulerMeta(jobId, {
    lastTriggeredAt: now.toISOString(),
    // 触发链路只负责“受理执行”，不代表已完成；此处用 queued 表示 accepted 级语义。
    lastTriggerStatus: 'queued',
    lastTriggerError: '',
    lastTriggerErrorStage: '',
    lastTriggerErrorCode: '',
    lastTriggerHttpStatus: null,
    lastTriggerRequestUrl: '',
    lastTriggerResponseBodyPreview: '',
    lastTriggerTraceId: '',
  })
  await updateLocalResearchJobExecStatus(jobId, {
    execStatus: 'queued',
    execTraceId: traceId,
    execRunId: '',
    execAcceptedAt: now.toISOString(),
    execFinishedAt: null,
    execErrorCode: '',
    execErrorMessage: '',
    execRawFilePath: '',
  })

  let openclawJobId = String(local.openclawJobId || '').trim()
  if (!openclawJobId) {
    logExecEvent('info', 'research.openclaw.provision.start', {
      traceId,
      triggerSource,
      status: 'start',
      jobId,
      presetKey: local.presetKey,
      saveDir: local.saveDir,
    })
    const pr = await getResearchPresetForJob(local.presetKey)
    if (pr.error === 'unknown') {
      await updateLocalResearchJobSchedulerMeta(jobId, {
        lastTriggerStatus: 'failed',
        lastTriggerError: 'presetKey 不存在或已禁用，无法执行。',
      })
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'failed',
        execTraceId: traceId,
        execFinishedAt: new Date().toISOString(),
        execErrorCode: 'invalid_preset',
        execErrorMessage: 'presetKey 不存在或已禁用，无法执行。',
      })
      logExecEvent('warn', 'research.openclaw.provision.failed', {
        traceId,
        triggerSource,
        status: 'failed',
        jobId,
        presetKey: local.presetKey,
        saveDir: local.saveDir,
        errorCode: 'invalid_preset',
        errorMessage: '本地任务 presetKey 不存在或已禁用，无法执行。',
      })
      return { ok: false, status: 400, code: 'invalid_preset', message: '本地任务 presetKey 不存在或已禁用，无法执行。' }
    }
    if (pr.error === 'disabled') {
      await updateLocalResearchJobSchedulerMeta(jobId, {
        lastTriggerStatus: 'failed',
        lastTriggerError: 'presetKey 已禁用，无法执行。',
      })
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'failed',
        execTraceId: traceId,
        execFinishedAt: new Date().toISOString(),
        execErrorCode: 'preset_disabled',
        execErrorMessage: 'presetKey 已禁用，无法执行。',
      })
      logExecEvent('warn', 'research.openclaw.provision.failed', {
        traceId,
        triggerSource,
        status: 'failed',
        jobId,
        presetKey: local.presetKey,
        saveDir: local.saveDir,
        errorCode: 'preset_disabled',
        errorMessage: '本地任务 presetKey 已禁用，无法执行。',
      })
      return { ok: false, status: 400, code: 'preset_disabled', message: '本地任务 presetKey 已禁用，无法执行。' }
    }
    const def = pr.preset
    const message = String(def.prompt || '').trim()
    if (!message) {
      await updateLocalResearchJobSchedulerMeta(jobId, {
        lastTriggerStatus: 'failed',
        lastTriggerError: `preset ${local.presetKey} 未配置 prompt。`,
      })
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'failed',
        execTraceId: traceId,
        execFinishedAt: new Date().toISOString(),
        execErrorCode: 'preset_missing_prompt',
        execErrorMessage: `preset ${local.presetKey} 未配置 prompt。`,
      })
      logExecEvent('warn', 'research.openclaw.provision.failed', {
        traceId,
        triggerSource,
        status: 'failed',
        jobId,
        presetKey: local.presetKey,
        saveDir: local.saveDir,
        errorCode: 'preset_missing_prompt',
        errorMessage: `preset ${local.presetKey} 未配置 prompt。`,
      })
      return {
        ok: false,
        status: 500,
        code: 'preset_missing_prompt',
        message: `preset ${local.presetKey} 未配置 prompt。`,
      }
    }

    const cr = await createJob(adminCfg, {
      presetKey: local.presetKey,
      name: local.name,
      message,
      scheduleType: local.scheduleType,
      scheduleValue: local.scheduleValue,
      timezone: local.timezone,
      saveDir: local.saveDir,
      metadata: { saveDir: local.saveDir },
    }, { traceId })
    if (!cr.ok) {
      const det = cr.error?.details && typeof cr.error.details === 'object' ? cr.error.details : {}
      const httpStatus = 'status' in det ? Number(det.status) : null
      const reqUrl = 'url' in det ? String(det.url || '') : ''
      const respPreview = 'responseTextPreview' in det ? String(det.responseTextPreview || '') : ''
      const upstreamTraceId = 'traceId' in det ? String(det.traceId || '') : ''
      await updateLocalResearchJobSchedulerMeta(jobId, {
        lastTriggerStatus: 'failed',
        lastTriggerError: `${cr.error?.code || 'openclaw_error'}: ${cr.error?.message || 'OpenClaw 创建执行层任务失败'}`,
        lastTriggerErrorStage: 'openclaw_admin_ensure_job_failed',
        lastTriggerErrorCode: String(cr.error?.code || ''),
        ...(httpStatus !== null && Number.isFinite(httpStatus) ? { lastTriggerHttpStatus: httpStatus } : {}),
        ...(reqUrl ? { lastTriggerRequestUrl: reqUrl } : {}),
        ...(respPreview ? { lastTriggerResponseBodyPreview: respPreview } : {}),
        ...(upstreamTraceId ? { lastTriggerTraceId: upstreamTraceId } : {}),
      })
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'failed',
        execTraceId: traceId,
        execFinishedAt: new Date().toISOString(),
        execErrorCode: String(cr.error?.code || 'openclaw_error'),
        execErrorMessage: String(cr.error?.message || 'OpenClaw 创建执行层任务失败'),
      })
      logExecEvent('warn', 'research.openclaw.provision.failed', {
        traceId,
        triggerSource,
        status: 'failed',
        jobId,
        presetKey: local.presetKey,
        saveDir: local.saveDir,
        errorCode: cr.error?.code || 'openclaw_error',
        errorMessage: cr.error?.message || 'OpenClaw 创建执行层任务失败',
      })
      return { ok: false, status: 502, code: cr.error.code, message: cr.error.message, details: cr.error.details }
    }
    openclawJobId = String(cr.data?.jobId || cr.data?.id || '').trim()
    if (!openclawJobId) {
      await updateLocalResearchJobSchedulerMeta(jobId, {
        lastTriggerStatus: 'failed',
        lastTriggerError: 'OpenClaw 返回缺少 jobId。',
      })
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'failed',
        execTraceId: traceId,
        execFinishedAt: new Date().toISOString(),
        execErrorCode: 'upstream_invalid_response',
        execErrorMessage: 'OpenClaw 返回缺少 jobId。',
      })
      logExecEvent('warn', 'research.openclaw.provision.failed', {
        traceId,
        triggerSource,
        status: 'failed',
        jobId,
        presetKey: local.presetKey,
        saveDir: local.saveDir,
        errorCode: 'upstream_invalid_response',
        errorMessage: 'OpenClaw 返回缺少 jobId。',
      })
      return { ok: false, status: 502, code: 'upstream_invalid_response', message: 'OpenClaw 返回缺少 jobId。' }
    }
    await setLocalResearchJobOpenclawJobId(jobId, openclawJobId)
    logExecEvent('info', 'research.openclaw.provision.ok', {
      traceId,
      triggerSource,
      status: 'ok',
      jobId,
      presetKey: local.presetKey,
      saveDir: local.saveDir,
      openclawJobId,
    })
  }

  logExecEvent('info', 'research.openclaw.run.start', {
    traceId,
    triggerSource,
    status: 'start',
    jobId,
    presetKey: local.presetKey,
    saveDir: local.saveDir,
    openclawJobId,
  })
  // 触发应尽快返回；避免因网关/反代卡住导致调用方误以为“没受理”
  const r = await runJob(adminCfg, openclawJobId, { traceId, timeoutMs: triggerTimeoutMs })
  if (!r.ok) {
    // 如果是“可能已受理但返回异常”，不要把任务标为 failed；保持 queued 等回调定案
    if (shouldAssumeAcceptedOnTriggerError(r.error)) {
      const det = r.error?.details && typeof r.error.details === 'object' ? r.error.details : {}
      const reqUrl = 'url' in det ? String(det.url || '') : ''
      const respPreview = 'responseTextPreview' in det ? String(det.responseTextPreview || '') : ''
      const upstreamTraceId = 'traceId' in det ? String(det.traceId || '') : ''
      const errMsg = String(r.error?.message || '').trim()

      await updateLocalResearchJobSchedulerMeta(jobId, {
        lastTriggerStatus: 'queued',
        lastTriggerError: `OpenClaw 触发请求异常（${r.error?.code || 'openclaw_error'}），但可能已受理；将等待异步回调定案。`,
        lastTriggerErrorStage: 'openclaw_admin_trigger_run_ambiguous',
        lastTriggerErrorCode: String(r.error?.code || ''),
        ...(reqUrl ? { lastTriggerRequestUrl: reqUrl } : {}),
        ...(respPreview
          ? { lastTriggerResponseBodyPreview: respPreview }
          : errMsg
            ? { lastTriggerResponseBodyPreview: errMsg }
            : {}),
        ...(upstreamTraceId ? { lastTriggerTraceId: upstreamTraceId } : {}),
      })
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'queued',
        execTraceId: traceId,
        execRunId: '',
        execAcceptedAt: now.toISOString(),
        execFinishedAt: null,
        execErrorCode: '',
        execErrorMessage: '',
      })

      logExecEvent('warn', 'research.openclaw.run.ambiguous_accepted', {
        traceId,
        triggerSource,
        status: 'queued',
        jobId,
        presetKey: local.presetKey,
        saveDir: local.saveDir,
        openclawJobId,
        errorCode: r.error?.code || 'openclaw_error',
        errorMessage: r.error?.message || 'OpenClaw 触发请求异常（可能已受理）',
      })

      return {
        ok: true,
        jobId,
        triggerSource,
        traceId,
        openclawJobId,
        runId: '',
        upstream: {
          accepted: true,
          assumedAccepted: true,
          error: r.error,
        },
      }
    }

    const det = r.error?.details && typeof r.error.details === 'object' ? r.error.details : {}
    const httpStatus = 'status' in det ? Number(det.status) : null
    const reqUrl = 'url' in det ? String(det.url || '') : ''
    const respPreview = 'responseTextPreview' in det ? String(det.responseTextPreview || '') : ''
    const upstreamTraceId = 'traceId' in det ? String(det.traceId || '') : ''
    const detail = pickOpenClawAdminErrorDetail(r.error)
    const humanErr = detail
      ? `${r.error?.message || 'OpenClaw 触发执行失败'} — ${detail}`
      : String(r.error?.message || 'OpenClaw 触发执行失败')

    await updateLocalResearchJobSchedulerMeta(jobId, {
      lastTriggerStatus: 'failed',
      lastTriggerError: `${r.error?.code || 'openclaw_error'}: ${humanErr}`,
      lastTriggerErrorStage: 'openclaw_admin_trigger_run_failed',
      lastTriggerErrorCode: String(r.error?.code || ''),
      ...(httpStatus !== null && Number.isFinite(httpStatus) ? { lastTriggerHttpStatus: httpStatus } : {}),
      ...(reqUrl ? { lastTriggerRequestUrl: reqUrl } : {}),
      ...(respPreview ? { lastTriggerResponseBodyPreview: respPreview } : {}),
      ...(upstreamTraceId ? { lastTriggerTraceId: upstreamTraceId } : {}),
    })
    await updateLocalResearchJobExecStatus(jobId, {
      execStatus: 'failed',
      execTraceId: traceId,
      execFinishedAt: new Date().toISOString(),
      execErrorCode: String(r.error?.code || 'openclaw_admin_http_error'),
      execErrorMessage: humanErr,
    })
    logExecEvent('warn', 'research.openclaw.run.failed', {
      traceId,
      triggerSource,
      status: 'failed',
      jobId,
      presetKey: local.presetKey,
      saveDir: local.saveDir,
      openclawJobId,
      errorCode: r.error?.code || 'openclaw_error',
      errorMessage: r.error?.message || 'OpenClaw 触发执行失败',
    })
    return {
      ok: false,
      status: 502,
      code: r.error.code,
      message: r.error.message,
      details: { ...(r.error.details || {}), errorStage: 'openclaw_admin_trigger_run_failed' },
    }
  }

  const u = r.data && typeof r.data === 'object' ? r.data : {}
  const runId = String(u.runId || u.run_id || u.run?.id || '').trim()
  if (runId) {
    await updateLocalResearchJobAfterRun(jobId, { lastRunId: runId, lastRunAt: now.toISOString() })
  }
  await updateLocalResearchJobSchedulerMeta(jobId, {
    lastTriggerStatus: 'queued',
    lastTriggerError: '',
    lastTriggerErrorStage: '',
    lastTriggerErrorCode: '',
    lastTriggerHttpStatus: null,
    lastTriggerRequestUrl: '',
    lastTriggerResponseBodyPreview: '',
    lastTriggerTraceId: '',
  })
  await updateLocalResearchJobExecStatus(jobId, {
    execStatus: 'queued',
    execTraceId: traceId,
    execRunId: runId || '',
    execAcceptedAt: now.toISOString(),
    execFinishedAt: null,
    execErrorCode: '',
    execErrorMessage: '',
  })

  logExecEvent('info', 'research.openclaw.run.ok', {
    traceId,
    triggerSource,
    status: 'ok',
    jobId,
    presetKey: local.presetKey,
    saveDir: local.saveDir,
    openclawJobId,
    runId: runId || '',
  })

  return {
    ok: true,
    jobId,
    triggerSource,
    traceId,
    openclawJobId,
    runId,
    upstream: u,
  }
}

