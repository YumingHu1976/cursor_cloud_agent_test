import {
  b64EncodeUtf8,
  buildRemoteShScript,
  buildRemoteTempFileScript,
  sshExec,
} from './openclawSsh.mjs'

function has(s) {
  return String(s || '').trim().length > 0
}

function extractFirstId(text) {
  const t = String(text || '')
  // 优先 UUID
  const uuid = t.match(
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  )
  if (uuid) return uuid[0]
  // 其次形如 id: xxx
  const idLine = t.match(/(?:^|\n)\s*(?:id|jobId|cronId)\s*[:=]\s*([^\s]+)/i)
  if (idLine) return idLine[1]
  return ''
}

export async function cronList(deps) {
  const { sshCfg, cliBin, logger } = deps
  const r = await sshExec({ cfg: sshCfg, remoteCommand: `${cliBin} cron list`, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_list_failed', message: 'openclaw cron list 执行失败。' }, details: r }
  }
  logger?.info?.('[research.cronList] ok')
  return { ok: true, raw: r.stdout }
}

export async function cronRuns(deps) {
  const { sshCfg, cliBin, openclawJobId, limit, logger } = deps
  const n = Math.max(1, Math.min(50, Number(limit || 10)))
  const cmd = `${cliBin} cron runs --id ${String(openclawJobId)} --limit ${String(n)}`
  const r = await sshExec({ cfg: sshCfg, remoteCommand: cmd, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_runs_failed', message: 'openclaw cron runs 执行失败。' }, details: r }
  }
  logger?.info?.('[research.cronRuns] ok')
  return { ok: true, raw: r.stdout }
}

export async function cronRun(deps) {
  const { sshCfg, cliBin, openclawJobId, logger } = deps
  const r = await sshExec({ cfg: sshCfg, remoteCommand: `${cliBin} cron run ${String(openclawJobId)}`, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_run_failed', message: 'openclaw cron run 执行失败。' }, details: r }
  }
  const runId = extractFirstId(r.stdout) || extractFirstId(r.stderr) || ''
  logger?.info?.('[research.cronRun] ok')
  return { ok: true, runId, raw: r.stdout }
}

export async function cronRemove(deps) {
  // v2026.3.3：删除使用 cron rm <job-id>
  const { sshCfg, cliBin, openclawJobId, logger } = deps
  const r = await sshExec({ cfg: sshCfg, remoteCommand: `${cliBin} cron rm ${String(openclawJobId)}`, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_rm_failed', message: 'openclaw cron rm 执行失败。' }, details: r }
  }
  logger?.info?.('[research.cronRemove] ok')
  return { ok: true, raw: r.stdout }
}

export async function cronEditEnabled(deps) {
  const { sshCfg, cliBin, openclawJobId, enabled, logger } = deps
  const flag = enabled ? '--enable' : '--disable'
  const cmd = `${cliBin} cron edit ${String(openclawJobId)} ${flag}`
  const r = await sshExec({ cfg: sshCfg, remoteCommand: cmd, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_edit_failed', message: 'openclaw cron edit 执行失败。' }, details: r }
  }
  logger?.info?.('[research.cronEditEnabled] ok')
  return { ok: true, raw: r.stdout }
}

export async function cronEdit(deps) {
  const { sshCfg, cliBin, openclawJobId, patch, logger } = deps
  const args = [`${cliBin} cron edit`, String(openclawJobId)]

  if (patch?.enabled === true) args.push('--enable')
  if (patch?.enabled === false) args.push('--disable')
  if (has(patch?.name)) args.push('--name', JSON.stringify(String(patch.name).trim()))

  if (has(patch?.scheduleType) || has(patch?.scheduleValue)) {
    const t = String(patch?.scheduleType || '').trim()
    const v = String(patch?.scheduleValue || '').trim()
    if (!t || !v) {
      return {
        ok: false,
        error: { code: 'invalid_schedule', message: 'scheduleType 与 scheduleValue 必须同时提供。' },
      }
    }
    if (t === 'cron') args.push('--cron', JSON.stringify(v))
    else if (t === 'every') args.push('--every', JSON.stringify(v))
    else if (t === 'at') args.push('--at', JSON.stringify(v))
    else {
      return {
        ok: false,
        error: { code: 'invalid_schedule_type', message: 'scheduleType 仅允许 cron / every / at。' },
      }
    }
  }

  if (args.length <= 2) {
    return { ok: true, raw: '' }
  }

  const cmd = args.join(' ')
  const r = await sshExec({ cfg: sshCfg, remoteCommand: cmd, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_edit_failed', message: 'openclaw cron edit 执行失败。' }, details: r }
  }
  logger?.info?.('[research.cronEdit] ok')
  return { ok: true, raw: r.stdout }
}

export async function cronAddFixedPreset(deps) {
  const { sshCfg, cliBin, presetPrompt, name, scheduleType, scheduleValue, timezone, logger } = deps
  const promptB64 = b64EncodeUtf8(presetPrompt)
  const tmpEnv = 'SF_PROMPT_FILE'

  // v2026.3.3：任务文本参数为 --message <text>
  const messagePart = `--message \"$(cat \\\"$${tmpEnv}\\\")\"`

  const tz = has(timezone) ? String(timezone) : sshCfg.defaultTz
  const st = String(scheduleType || '').trim()
  const sv = String(scheduleValue || '').trim()
  if (!has(st) || !has(sv)) {
    return { ok: false, error: { code: 'invalid_schedule', message: 'scheduleType 与 scheduleValue 不能为空。' } }
  }

  const schedArgs =
    st === 'cron'
      ? `--cron ${JSON.stringify(sv)}`
      : st === 'every'
        ? `--every ${JSON.stringify(sv)}`
        : st === 'at'
          ? `--at ${JSON.stringify(sv)}`
          : ''
  if (!has(schedArgs)) {
    return { ok: false, error: { code: 'invalid_schedule_type', message: 'scheduleType 仅允许 cron / every / at。' } }
  }

  const args = [
    `${cliBin} cron add`,
    `--name ${JSON.stringify(String(name))}`,
    `${schedArgs}`,
    `--tz ${JSON.stringify(String(tz))}`,
  ]

  // v1 固定：isolated + no-deliver
  args.push(`--session isolated`)
  args.push(`--no-deliver`)
  args.push(messagePart)

  const script = buildRemoteTempFileScript({
    b64: promptB64,
    onFilePathEnv: tmpEnv,
    runBody: args.join(' '),
  })

  const r = await sshExec({
    cfg: sshCfg,
    remoteCommand: buildRemoteShScript(script),
    stdinText: script,
    timeoutMs: 60_000,
  })

  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_add_failed', message: 'openclaw cron add 执行失败。' }, details: r }
  }

  const openclawJobId = extractFirstId(r.stdout) || ''
  logger?.info?.('[research.cronAdd] ok')
  return { ok: true, openclawJobId, raw: r.stdout }
}

export async function cronStatus(deps) {
  const { sshCfg, cliBin, logger } = deps
  const r = await sshExec({ cfg: sshCfg, remoteCommand: `${cliBin} cron status`, timeoutMs: 30_000 })
  if (!r.ok) {
    return { ok: false, error: { code: 'openclaw_cron_status_failed', message: 'openclaw cron status 执行失败。' }, details: r }
  }
  logger?.info?.('[research.cronStatus] ok')
  return { ok: true, raw: r.stdout }
}

