import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'researchJobs.json')

function nowIso() {
  return new Date().toISOString()
}

async function ensureDirForFile(filePath) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
}

async function atomicWriteJson(filePath, data) {
  await ensureDirForFile(filePath)
  const tmp = `${filePath}.tmp`
  const json = JSON.stringify(data, null, 2)
  await fs.writeFile(tmp, json, 'utf8')
  try {
    await fs.rm(filePath, { force: true })
  } catch {
    /* ignore */
  }
  try {
    await fs.rename(tmp, filePath)
  } catch {
    await fs.copyFile(tmp, filePath)
    await fs.rm(tmp, { force: true })
  }
}

function newId() {
  return `rj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

async function readDoc() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8')
    const j = JSON.parse(raw)
    const version = typeof j?.version === 'number' ? j.version : 1
    const items = Array.isArray(j?.items) ? j.items : []
    return { version, items }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { version: 1, items: [] }
    }
    throw e
  }
}

async function writeDoc(doc) {
  await atomicWriteJson(DATA_PATH, { version: 1, items: doc.items })
}

function normalizeScheduleType(x) {
  const s = String(x || '').trim()
  return s === 'every' ? 'every' : s === 'at' ? 'at' : 'cron'
}

function normalizeJob(raw, t) {
  const id = String(raw?.id || '').trim()
  // 历史错误数据：某些版本曾写入临时占位 openclawJobId（如 job-<timestamp>）。
  // 该值会导致后续请求打到不存在的 Admin jobId，从而触发 404；此处统一视为“未绑定执行层”。
  const ocid0 = String(raw?.openclawJobId || '').trim()
  const ocid = /^job-\d+/i.test(ocid0) ? '' : ocid0
  return {
    id,
    name: String(raw?.name || '').trim(),
    presetKey: String(raw?.presetKey || '').trim(),
    saveDir: String(raw?.saveDir || '').trim(),
    scheduleType: normalizeScheduleType(raw?.scheduleType),
    scheduleValue: String(raw?.scheduleValue || '').trim(),
    timezone: String(raw?.timezone || '').trim() || 'Asia/Shanghai',
    enabled: raw?.enabled === false ? false : true,
    /** 执行层 job id（OpenClaw Admin/Cron）；可为空，首次运行时懒创建 */
    openclawJobId: ocid || '',
    /** 调度真源（Story Forge）运行元数据：用于去重、防抖、排障 */
    lastTriggeredAt: raw?.lastTriggeredAt || null,
    lastTriggerStatus: String(raw?.lastTriggerStatus || '').trim() || '',
    lastTriggerError: String(raw?.lastTriggerError || '').trim() || '',
    /** 更细粒度的执行层错误上下文（用于直观看到 OpenClaw 500 细节） */
    lastTriggerErrorStage: String(raw?.lastTriggerErrorStage || '').trim() || '',
    lastTriggerErrorCode: String(raw?.lastTriggerErrorCode || '').trim() || '',
    lastTriggerHttpStatus: raw?.lastTriggerHttpStatus !== undefined ? Number(raw.lastTriggerHttpStatus) : null,
    lastTriggerRequestUrl: String(raw?.lastTriggerRequestUrl || '').trim() || '',
    lastTriggerResponseBodyPreview: String(raw?.lastTriggerResponseBodyPreview || '').trim() || '',
    lastTriggerTraceId: String(raw?.lastTriggerTraceId || '').trim() || '',
    /** cron 去重：记录最近一次触发对应的 “分钟 key”（按任务时区计算） */
    lastCronMinuteKey: String(raw?.lastCronMinuteKey || '').trim() || '',
    /** 最小租约：避免短时间重复触发（单进程足够；非分布式锁） */
    schedulerLeaseUntil: raw?.schedulerLeaseUntil || null,
    /**
     * 异步执行状态（Story Forge 真源）：用于把“触发受理”与“执行完成/落盘”拆开。
     * - idle: 默认/未知
     * - queued: 已受理（accepted），等待或刚启动
     * - running: 执行中（可选）
     * - succeeded: 已回调成功，raw 已落盘
     * - failed: 已回调失败或触发失败（记录 error）
     */
    execStatus: String(raw?.execStatus || '').trim() || 'idle',
    execTraceId: String(raw?.execTraceId || '').trim() || '',
    execRunId: String(raw?.execRunId || '').trim() || '',
    execAcceptedAt: raw?.execAcceptedAt || null,
    execFinishedAt: raw?.execFinishedAt || null,
    execErrorCode: String(raw?.execErrorCode || '').trim() || '',
    execErrorMessage: String(raw?.execErrorMessage || '').trim() || '',
    /** 成功回调后落盘的 raw 相对路径（相对 server/data）；便于 UI 直观确认“已落盘” */
    execRawFilePath: String(raw?.execRawFilePath || '').trim() || '',
    lastRunId: String(raw?.lastRunId || '').trim() || '',
    lastRunAt: raw?.lastRunAt || null,
    lastRunStatus: String(raw?.lastRunStatus || '').trim() || '',
    lastSummary: String(raw?.lastSummary || '').trim() || '',
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
  }
}

export async function listLocalResearchJobs() {
  const { items } = await readDoc()
  const t = nowIso()
  const out = items.map((x) => normalizeJob(x, t))
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

export async function getLocalResearchJob(id) {
  const want = String(id || '').trim()
  if (!want) return null
  const { items } = await readDoc()
  const row = items.find((x) => String(x?.id || '').trim() === want)
  return row ? normalizeJob(row, nowIso()) : null
}

export async function createLocalResearchJob(input) {
  const t = nowIso()
  const row = normalizeJob(
    {
      id: newId(),
      name: input?.name,
      presetKey: input?.presetKey,
      saveDir: input?.saveDir,
      scheduleType: input?.scheduleType,
      scheduleValue: input?.scheduleValue,
      timezone: input?.timezone,
      enabled: input?.enabled,
      openclawJobId: input?.openclawJobId,
      createdAt: t,
      updatedAt: t,
    },
    t,
  )
  const doc = await readDoc()
  doc.items.push(row)
  await writeDoc(doc)
  return row
}

export async function patchLocalResearchJob(id, patch) {
  const want = String(id || '').trim()
  if (!want) return { ok: false, code: 'invalid_id', message: 'id 不能为空。' }
  const doc = await readDoc()
  const idx = doc.items.findIndex((x) => String(x?.id || '').trim() === want)
  if (idx < 0) return { ok: false, code: 'not_found', message: '任务不存在。' }
  const cur = normalizeJob(doc.items[idx], nowIso())
  const t = nowIso()
  const next = normalizeJob(
    {
      ...cur,
      ...(patch && typeof patch === 'object' ? patch : {}),
      updatedAt: t,
    },
    t,
  )
  doc.items[idx] = next
  await writeDoc(doc)
  return { ok: true, job: next }
}

export async function setLocalResearchJobOpenclawJobId(id, openclawJobId) {
  return patchLocalResearchJob(id, { openclawJobId: String(openclawJobId || '').trim() })
}

export async function updateLocalResearchJobAfterRun(id, runUpdate) {
  const patch = {}
  if (runUpdate && typeof runUpdate === 'object') {
    if (typeof runUpdate.lastRunId === 'string') patch.lastRunId = runUpdate.lastRunId
    if (runUpdate.lastRunAt !== undefined) patch.lastRunAt = runUpdate.lastRunAt
    if (typeof runUpdate.lastRunStatus === 'string') patch.lastRunStatus = runUpdate.lastRunStatus
    if (typeof runUpdate.lastSummary === 'string') patch.lastSummary = runUpdate.lastSummary
  }
  return patchLocalResearchJob(id, patch)
}

export async function updateLocalResearchJobSchedulerMeta(id, meta) {
  const patch = {}
  if (meta && typeof meta === 'object') {
    if (meta.lastTriggeredAt !== undefined) patch.lastTriggeredAt = meta.lastTriggeredAt
    if (typeof meta.lastTriggerStatus === 'string') patch.lastTriggerStatus = meta.lastTriggerStatus
    if (typeof meta.lastTriggerError === 'string') patch.lastTriggerError = meta.lastTriggerError
    if (typeof meta.lastTriggerErrorStage === 'string') patch.lastTriggerErrorStage = meta.lastTriggerErrorStage
    if (typeof meta.lastTriggerErrorCode === 'string') patch.lastTriggerErrorCode = meta.lastTriggerErrorCode
    if (meta.lastTriggerHttpStatus !== undefined) patch.lastTriggerHttpStatus = meta.lastTriggerHttpStatus
    if (typeof meta.lastTriggerRequestUrl === 'string') patch.lastTriggerRequestUrl = meta.lastTriggerRequestUrl
    if (typeof meta.lastTriggerResponseBodyPreview === 'string')
      patch.lastTriggerResponseBodyPreview = meta.lastTriggerResponseBodyPreview
    if (typeof meta.lastTriggerTraceId === 'string') patch.lastTriggerTraceId = meta.lastTriggerTraceId
    if (typeof meta.lastCronMinuteKey === 'string') patch.lastCronMinuteKey = meta.lastCronMinuteKey
    if (meta.schedulerLeaseUntil !== undefined) patch.schedulerLeaseUntil = meta.schedulerLeaseUntil
  }
  return patchLocalResearchJob(id, patch)
}

export async function updateLocalResearchJobExecStatus(id, execPatch) {
  const patch = {}
  if (execPatch && typeof execPatch === 'object') {
    if (typeof execPatch.execStatus === 'string') patch.execStatus = execPatch.execStatus
    if (typeof execPatch.execTraceId === 'string') patch.execTraceId = execPatch.execTraceId
    if (typeof execPatch.execRunId === 'string') patch.execRunId = execPatch.execRunId
    if (execPatch.execAcceptedAt !== undefined) patch.execAcceptedAt = execPatch.execAcceptedAt
    if (execPatch.execFinishedAt !== undefined) patch.execFinishedAt = execPatch.execFinishedAt
    if (typeof execPatch.execErrorCode === 'string') patch.execErrorCode = execPatch.execErrorCode
    if (typeof execPatch.execErrorMessage === 'string') patch.execErrorMessage = execPatch.execErrorMessage
    if (typeof execPatch.execRawFilePath === 'string') patch.execRawFilePath = execPatch.execRawFilePath
  }
  return patchLocalResearchJob(id, patch)
}

export async function removeLocalResearchJob(id) {
  const want = String(id || '').trim()
  if (!want) return { ok: false, code: 'invalid_id', message: 'id 不能为空。' }
  const doc = await readDoc()
  const idx = doc.items.findIndex((x) => String(x?.id || '').trim() === want)
  if (idx < 0) return { ok: false, code: 'not_found', message: '任务不存在。' }
  const [deleted] = doc.items.splice(idx, 1)
  await writeDoc(doc)
  return { ok: true, job: normalizeJob(deleted, nowIso()) }
}

export const researchJobsDataPath = DATA_PATH

