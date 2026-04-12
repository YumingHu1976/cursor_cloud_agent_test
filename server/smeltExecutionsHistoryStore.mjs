/**
 * 熔炼执行结果轻量历史：供「反推执行台」按 job 显式选择 smeltExecution。
 * 在 POST smelt-executions 成功时追加；不做完整数据中心。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { enrichSmeltExecutionHistoryEntry } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'smeltExecutionsHistory.json')

/** 全局最多保留条数（防止 JSON 无限增长） */
const MAX_TOTAL_ENTRIES = 400
/** 单 job 列表最多返回条数 */
const MAX_LIST_PER_JOB = 40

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

async function readDoc() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8')
    const j = JSON.parse(raw)
    const entries = Array.isArray(j?.entries) ? j.entries : []
    return { version: typeof j?.version === 'number' ? j.version : 1, entries }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { version: 1, entries: [] }
    }
    throw e
  }
}

async function writeDoc(doc) {
  await atomicWriteJson(DATA_PATH, { version: 1, ...doc })
}

/**
 * 熔炼成功后调用；失败不应阻断主接口（由调用方 try/catch）。
 * @param {string} jobId
 * @param {object} execution 与 API 返回一致的 smelt 执行结果对象
 */
export async function appendSmeltExecutionHistory(jobId, execution) {
  const jid = String(jobId || '').trim()
  if (!jid || !execution || typeof execution !== 'object' || Array.isArray(execution)) {
    return { ok: false, message: 'invalid' }
  }
  const doc = await readDoc()
  const id = randomUUID()
  const entry = {
    id,
    jobId: jid,
    createdAt: nowIso(),
    runType: 'smelt_execution',
    runId: id,
    execution: { ...execution, jobId: execution.jobId || jid, runType: 'smelt_execution' },
  }
  doc.entries.unshift(entry)
  if (doc.entries.length > MAX_TOTAL_ENTRIES) {
    doc.entries = doc.entries.slice(0, MAX_TOTAL_ENTRIES)
  }
  await writeDoc(doc)
  return { ok: true, entry }
}

/**
 * @param {string} jobId
 * @returns {Promise<Array<{ id: string, jobId: string, createdAt: string, execution: object }>>}
 */
export async function listSmeltExecutionsByJob(jobId) {
  const jid = String(jobId || '').trim()
  if (!jid) return []
  const doc = await readDoc()
  const out = []
  for (const e of doc.entries) {
    if (String(e?.jobId || '').trim() !== jid) continue
    if (!e?.id || !e?.createdAt || !e?.execution || typeof e.execution !== 'object') continue
    out.push(
      enrichSmeltExecutionHistoryEntry({
        id: String(e.id),
        jobId: String(e.jobId),
        createdAt: String(e.createdAt),
        ...(e.runType ? { runType: e.runType } : {}),
        ...(e.runId ? { runId: e.runId } : {}),
        execution: e.execution,
      }),
    )
    if (out.length >= MAX_LIST_PER_JOB) break
  }
  return out
}
