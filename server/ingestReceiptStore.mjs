import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'ingestReceipt.json')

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
    const version = typeof j?.version === 'number' ? j.version : 1
    const byJobId = j?.byJobId && typeof j.byJobId === 'object' ? j.byJobId : {}
    return { version, byJobId }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { version: 1, byJobId: {} }
    }
    throw e
  }
}

async function writeDoc(doc) {
  await atomicWriteJson(DATA_PATH, { version: 1, byJobId: doc.byJobId })
}

/**
 * 按 jobId 保存最近一次 ingest 请求接收/处理状态（可多次更新 phase/status）。
 * 约定字段（最小子集）：
 * - status: received | processing | failed | succeeded
 * - phase: request_received | local_job_lookup | build_target_path | write_file | archive_upsert | done
 */
export async function upsertLatestIngestReceipt(jobId, patch) {
  const j = String(jobId || '').trim()
  if (!j) return { ok: false, code: 'invalid_job_id', message: 'jobId 不能为空。' }
  const doc = await readDoc()
  const cur = doc.byJobId[j]
  const t = nowIso()
  const next = {
    ...(cur && typeof cur === 'object' ? cur : {}),
    ...(patch && typeof patch === 'object' ? patch : {}),
    jobId: j,
    updatedAt: t,
  }
  if (!next.receivedAt) next.receivedAt = t
  doc.byJobId[j] = next
  await writeDoc(doc)
  return { ok: true, receipt: next }
}

export async function getLatestIngestReceipt(jobId) {
  const j = String(jobId || '').trim()
  if (!j) return null
  const doc = await readDoc()
  const row = doc.byJobId[j]
  return row && typeof row === 'object' ? row : null
}

export const ingestReceiptDataPath = DATA_PATH

