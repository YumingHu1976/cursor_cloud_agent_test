import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'ingestAudit.json')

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

export async function setLatestIngestAudit(jobId, audit) {
  const j = String(jobId || '').trim()
  if (!j) return { ok: false, code: 'invalid_job_id', message: 'jobId 不能为空。' }
  const doc = await readDoc()
  const t = nowIso()
  doc.byJobId[j] = {
    ...audit,
    jobId: j,
    writeSucceededAt: audit?.writeSucceededAt || t,
    updatedAt: t,
  }
  await writeDoc(doc)
  return { ok: true }
}

export async function getLatestIngestAudit(jobId) {
  const j = String(jobId || '').trim()
  if (!j) return null
  const doc = await readDoc()
  const row = doc.byJobId[j]
  return row && typeof row === 'object' ? row : null
}

export const ingestAuditDataPath = DATA_PATH

