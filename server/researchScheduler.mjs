import { loadOpenClawAdminConfig } from './openclawAdminClient.mjs'
import {
  listLocalResearchJobs,
  updateLocalResearchJobSchedulerMeta,
} from './researchJobsStore.mjs'
import { triggerResearchJobOnce } from './researchJobRunner.mjs'
import { logExecEvent, newExecTraceId } from './execLog.mjs'

function parseEveryMs(raw) {
  const s = String(raw || '').trim().toLowerCase()
  const m = s.match(/^(\d+)\s*([smhd])$/)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n) || n <= 0) return null
  const unit = m[2]
  const mul = unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000
  return n * mul
}

function tzParts(d, timeZone) {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
    const parts = fmt.formatToParts(d)
    const get = (t) => parts.find((p) => p.type === t)?.value || ''
    return {
      y: get('year'),
      mo: get('month'),
      da: get('day'),
      hh: get('hour'),
      mm: get('minute'),
      ss: get('second'),
    }
  } catch {
    return null
  }
}

function cronSupports(expr) {
  const s = String(expr || '').trim()
  const parts = s.split(/\s+/)
  if (parts.length !== 5) return { ok: false, reason: '仅支持标准 5 段 cron：min hour dom mon dow。' }
  const [min, hour, dom, mon, dow] = parts
  const simpleNumOrStar = (x) => x === '*' || /^\d+$/.test(x)
  if (!simpleNumOrStar(min) || !simpleNumOrStar(hour)) return { ok: false, reason: '仅支持 min/hour 为数字或 *。' }
  if (dom !== '*' || mon !== '*' || dow !== '*') {
    return { ok: false, reason: '最小版本仅支持 dom/mon/dow 为 *（即按小时/每天的规则）。' }
  }
  return { ok: true, parts: { min, hour } }
}

function isDue(job, now) {
  if (!job || job.enabled === false) return { due: false, why: 'disabled' }
  const type = String(job.scheduleType || '').trim()
  const val = String(job.scheduleValue || '').trim()
  if (!val) return { due: false, why: 'missing_schedule' }

  if (type === 'every') {
    const everyMs = parseEveryMs(val)
    if (!everyMs) return { due: false, why: 'invalid_every' }
    const last = job.lastTriggeredAt ? Date.parse(String(job.lastTriggeredAt)) : NaN
    if (!Number.isFinite(last)) return { due: true, why: `every:${val}:first` }
    const delta = now.getTime() - last
    if (delta >= everyMs) return { due: true, why: `every:${val}:delta_ms=${delta}` }
    return { due: false, why: `every:not_due:delta_ms=${delta}` }
  }

  if (type === 'at') {
    const atMs = Date.parse(val)
    if (!Number.isFinite(atMs)) return { due: false, why: 'invalid_at' }
    const last = job.lastTriggeredAt ? Date.parse(String(job.lastTriggeredAt)) : NaN
    if (Number.isFinite(last) && last >= atMs) return { due: false, why: 'at:already_triggered' }
    if (now.getTime() >= atMs) return { due: true, why: `at:${val}` }
    return { due: false, why: 'at:not_due' }
  }

  // cron（最小可用版）：只支持 `min hour * * *` 且 min/hour 为数字或 *
  if (type === 'cron') {
    const sup = cronSupports(val)
    if (!sup.ok) return { due: false, why: `cron:unsupported:${sup.reason}` }
    const tz = String(job.timezone || '').trim() || 'Asia/Shanghai'
    const p = tzParts(now, tz)
    if (!p) return { due: false, why: 'cron:invalid_timezone' }
    const minuteKey = `${p.y}${p.mo}${p.da}${p.hh}${p.mm}` // 按时区分钟去重
    if (job.lastCronMinuteKey && String(job.lastCronMinuteKey) === minuteKey) {
      return { due: false, why: 'cron:already_triggered_this_minute' }
    }
    const minOk = sup.parts.min === '*' ? true : Number(p.mm) === Number(sup.parts.min)
    const hourOk = sup.parts.hour === '*' ? true : Number(p.hh) === Number(sup.parts.hour)
    if (minOk && hourOk) return { due: true, why: `cron:${val}@${tz}`, cronMinuteKey: minuteKey }
    return { due: false, why: 'cron:not_match' }
  }

  return { due: false, why: 'unknown_schedule_type' }
}

export function startResearchScheduler(opts = {}) {
  const enabledRaw = opts.enabled !== undefined ? opts.enabled : process.env.STORYFORGE_SCHEDULER_ENABLED
  const enabled =
    enabledRaw === false ||
    String(enabledRaw || '')
      .trim()
      .toLowerCase() === 'false'
      ? false
      : true

  const intervalMsRaw =
    opts.intervalMs !== undefined ? Number(opts.intervalMs) : Number(process.env.STORYFORGE_SCHEDULER_INTERVAL_MS || 60_000)
  const intervalMs = Number.isFinite(intervalMsRaw) && intervalMsRaw >= 5_000 ? intervalMsRaw : 60_000

  const logger = opts.logger || console
  const adminCfg = opts.adminCfg || loadOpenClawAdminConfig(process.env)

  if (!enabled) {
    logExecEvent('info', 'research.scheduler.disabled', { status: 'disabled' })
    return { ok: true, enabled: false, stop: () => {} }
  }

  let timer = null
  let inTick = false

  async function tick() {
    if (inTick) return
    inTick = true
    const startedAt = Date.now()
    const scanTraceId = newExecTraceId('scan')
    try {
      const now = new Date()
      const jobs = await listLocalResearchJobs()
      let hit = 0
      let fired = 0
      logExecEvent('info', 'research.scheduler.scan_start', {
        traceId: scanTraceId,
        status: 'start',
        count: jobs.length,
        intervalMs,
      })
      for (const job of jobs) {
        const due = isDue(job, now)
        if (!due.due) continue
        hit += 1

        const leaseUntilMs = job.schedulerLeaseUntil ? Date.parse(String(job.schedulerLeaseUntil)) : NaN
        if (Number.isFinite(leaseUntilMs) && leaseUntilMs > now.getTime()) {
          logExecEvent('info', 'research.scheduler.skip', {
            traceId: scanTraceId,
            triggerSource: 'scheduler',
            status: 'skipped',
            reason: 'lease',
            jobId: job.id,
            presetKey: job.presetKey,
            saveDir: job.saveDir,
            scheduleType: job.scheduleType,
            scheduleValue: job.scheduleValue,
            timezone: job.timezone,
            leaseUntil: job.schedulerLeaseUntil,
            why: due.why,
          })
          continue
        }

        const leaseUntil = new Date(now.getTime() + 2 * 60_000).toISOString()
        await updateLocalResearchJobSchedulerMeta(job.id, {
          schedulerLeaseUntil: leaseUntil,
          ...(due.cronMinuteKey ? { lastCronMinuteKey: due.cronMinuteKey } : {}),
        })

        const traceId = newExecTraceId('exec')
        logExecEvent('info', 'research.scheduler.hit', {
          traceId,
          scanTraceId,
          triggerSource: 'scheduler',
          status: 'due',
          jobId: job.id,
          presetKey: job.presetKey,
          saveDir: job.saveDir,
          scheduleType: job.scheduleType,
          scheduleValue: job.scheduleValue,
          timezone: job.timezone,
          why: due.why,
        })
        const r = await triggerResearchJobOnce({ jobId: job.id, adminCfg, source: 'scheduler', traceId })
        fired += 1
        if (!r.ok) {
          logExecEvent('warn', 'research.scheduler.trigger_failed', {
            traceId,
            scanTraceId,
            triggerSource: 'scheduler',
            status: 'failed',
            jobId: job.id,
            presetKey: job.presetKey,
            saveDir: job.saveDir,
            openclawJobId: r.openclawJobId,
            runId: r.runId,
            errorCode: r.code,
            errorMessage: r.message,
          })
          await updateLocalResearchJobSchedulerMeta(job.id, {
            lastTriggerStatus: 'failed',
            lastTriggerError: `${r.code}: ${r.message}`,
          })
        } else {
          logExecEvent('info', 'research.scheduler.trigger_ok', {
            traceId,
            scanTraceId,
            triggerSource: 'scheduler',
            status: 'ok',
            jobId: job.id,
            presetKey: job.presetKey,
            saveDir: job.saveDir,
            openclawJobId: r.openclawJobId,
            runId: r.runId || '',
          })
          await updateLocalResearchJobSchedulerMeta(job.id, { lastTriggerStatus: 'ok', lastTriggerError: '' })
        }
      }
      const elapsed = Date.now() - startedAt
      logExecEvent('info', 'research.scheduler.scan_done', {
        traceId: scanTraceId,
        status: 'done',
        count: jobs.length,
        hit,
        fired,
        elapsedMs: elapsed,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      logExecEvent('warn', 'research.scheduler.tick_error', {
        traceId: scanTraceId,
        status: 'error',
        errorCode: 'scheduler_tick_error',
        errorMessage: msg,
      })
    } finally {
      inTick = false
    }
  }

  logExecEvent('info', 'research.scheduler.start', { status: 'starting', intervalMs })
  timer = setInterval(() => void tick(), intervalMs)
  void tick()

  return {
    ok: true,
    enabled: true,
    intervalMs,
    stop: () => {
      if (timer) clearInterval(timer)
      timer = null
    },
  }
}

