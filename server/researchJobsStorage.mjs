import fs from 'node:fs/promises'
import path from 'node:path'

function nowIso() {
  return new Date().toISOString()
}

async function ensureDirForFile(filePath) {
  const dir = path.dirname(filePath)
  await fs.mkdir(dir, { recursive: true })
}

async function atomicWriteJson(filePath, data) {
  await ensureDirForFile(filePath)
  const tmp = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const text = JSON.stringify(data, null, 2)
  await fs.writeFile(tmp, text, 'utf8')
  try {
    await fs.rename(tmp, filePath)
  } catch {
    try {
      await fs.rm(filePath, { force: true })
    } catch {
      // ignore
    }
    try {
      await fs.rename(tmp, filePath)
    } catch {
      await fs.copyFile(tmp, filePath)
      await fs.rm(tmp, { force: true })
    }
  }
}

function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(16).slice(2)}`
}

function normalizeScheduleType(x) {
  const s = String(x || '').trim()
  return s === 'every' ? 'every' : s === 'at' ? 'at' : 'cron'
}

function normalizeBool(x) {
  if (x === true || x === 'true' || x === 1 || x === '1') return true
  if (x === false || x === 'false' || x === 0 || x === '0') return false
  return null
}

export function createResearchJobsStorage(storagePath) {
  const filePath = path.resolve(String(storagePath || './.data/openclaw-research-jobs.v1.json'))
  let writeQueue = Promise.resolve()

  function withWriteLock(fn) {
    const run = async () => fn()
    const p = writeQueue.then(run, run)
    writeQueue = p.catch(() => {})
    return p
  }

  async function readState() {
    try {
      const raw = await fs.readFile(filePath, 'utf8')
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') throw new Error('invalid_json')
      return {
        version: String(parsed.version || 'v1'),
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        cliHelp: parsed.cliHelp && typeof parsed.cliHelp === 'object' ? parsed.cliHelp : null,
        updatedAt: String(parsed.updatedAt || '') || null,
      }
    } catch {
      return { version: 'v1', jobs: [], cliHelp: null, updatedAt: null }
    }
  }

  async function writeState(s) {
    const next = { ...s, updatedAt: nowIso() }
    await atomicWriteJson(filePath, next)
    return next
  }

  async function listJobs() {
    const s = await readState()
    return s.jobs.slice().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  }

  async function getJob(id) {
    const s = await readState()
    return s.jobs.find((x) => x.id === id) || null
  }

  async function createJob(input) {
    return await withWriteLock(async () => {
      const s = await readState()
      const createdAt = nowIso()
      const job = {
        id: newId('rjob'),
        name: String(input?.name || '').trim(),
        enabled: Boolean(input?.enabled ?? true),
        scheduleType: normalizeScheduleType(input?.scheduleType),
        scheduleValue: String(input?.scheduleValue || '').trim(),
        timezone: String(input?.timezone || '').trim(),
        openclawJobId: String(input?.openclawJobId || '').trim(),
        presetKey: String(input?.presetKey || '').trim(),
        lastRunId: '',
        lastRunAt: null,
        lastRunStatus: '',
        lastSummary: '',
        createdAt,
        updatedAt: createdAt,
      }
      s.jobs.push(job)
      await writeState(s)
      return job
    })
  }

  async function patchJob(id, patch) {
    return await withWriteLock(async () => {
      const s = await readState()
      const idx = s.jobs.findIndex((x) => x.id === id)
      if (idx < 0) return { ok: false, error: { code: 'job_not_found', message: '任务不存在。' } }
      const cur = s.jobs[idx]

      const enabled = normalizeBool(patch?.enabled)
      const next = {
        ...cur,
        ...(typeof patch?.name === 'string' ? { name: String(patch.name).trim() } : {}),
        ...(enabled === null ? {} : { enabled }),
        ...(typeof patch?.scheduleType === 'string'
          ? { scheduleType: normalizeScheduleType(patch.scheduleType) }
          : {}),
        ...(typeof patch?.scheduleValue === 'string' ? { scheduleValue: String(patch.scheduleValue).trim() } : {}),
        ...(typeof patch?.timezone === 'string' ? { timezone: String(patch.timezone).trim() } : {}),
        updatedAt: nowIso(),
      }
      s.jobs[idx] = next
      await writeState(s)
      return { ok: true, job: next }
    })
  }

  async function updateJobAfterRun(id, runUpdate) {
    return await withWriteLock(async () => {
      const s = await readState()
      const idx = s.jobs.findIndex((x) => x.id === id)
      if (idx < 0) return { ok: false, error: { code: 'job_not_found', message: '任务不存在。' } }
      const cur = s.jobs[idx]
      const next = {
        ...cur,
        ...(typeof runUpdate?.lastRunId === 'string' ? { lastRunId: runUpdate.lastRunId } : {}),
        ...(runUpdate?.lastRunAt !== undefined ? { lastRunAt: runUpdate.lastRunAt } : {}),
        ...(typeof runUpdate?.lastRunStatus === 'string' ? { lastRunStatus: runUpdate.lastRunStatus } : {}),
        ...(typeof runUpdate?.lastSummary === 'string' ? { lastSummary: runUpdate.lastSummary } : {}),
        updatedAt: nowIso(),
      }
      s.jobs[idx] = next
      await writeState(s)
      return { ok: true, job: next }
    })
  }

  async function removeJob(id) {
    return await withWriteLock(async () => {
      const s = await readState()
      const idx = s.jobs.findIndex((x) => x.id === id)
      if (idx < 0) return { ok: false, error: { code: 'job_not_found', message: '任务不存在。' } }
      const [deleted] = s.jobs.splice(idx, 1)
      await writeState(s)
      return { ok: true, job: deleted }
    })
  }

  async function getCliHelpCache() {
    const s = await readState()
    return s.cliHelp
  }

  async function setCliHelpCache(cliHelp) {
    return await withWriteLock(async () => {
      const s = await readState()
      s.cliHelp = cliHelp
      await writeState(s)
      return { ok: true, cliHelp }
    })
  }

  return {
    filePath,
    listJobs,
    getJob,
    createJob,
    patchJob,
    updateJobAfterRun,
    removeJob,
    getCliHelpCache,
    setCliHelpCache,
  }
}

