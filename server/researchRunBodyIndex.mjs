import fs from 'node:fs/promises'
import path from 'path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'researchRunBodyIndex.json')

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
  await atomicWriteJson(DATA_PATH, { version: 1, byJobId: doc.byJobId, updatedAt: nowIso() })
}

/**
 * 将 ingest 落盘的相对路径（posix，相对 server/data）与 jobId+runId 绑定，供 /runs/:runId/content 本机直读。
 * @param {string} jobId
 * @param {string} runId
 * @param {string} relFile posix，如 research_projects/foo/raw/bar.md
 */
export async function setResearchRunBodyRelPath(jobId, runId, relFile) {
  const j = String(jobId || '').trim()
  const r = String(runId || '').trim()
  const rel = String(relFile || '').trim().replace(/\\/g, '/')
  if (!j || !r || !rel) return { ok: false, code: 'invalid_params', message: 'jobId、runId、relFile 均不能为空。' }
  const doc = await readDoc()
  const cur = doc.byJobId[j] && typeof doc.byJobId[j] === 'object' ? doc.byJobId[j] : {}
  doc.byJobId[j] = { ...cur, [r]: rel }
  await writeDoc(doc)
  return { ok: true }
}

/** @returns {Promise<string | null>} posix rel 或 null */
export async function getResearchRunBodyRelPath(jobId, runId) {
  const j = String(jobId || '').trim()
  const r = String(runId || '').trim()
  if (!j || !r) return null
  const doc = await readDoc()
  const row = doc.byJobId[j]
  if (!row || typeof row !== 'object') return null
  const rel = row[r]
  return typeof rel === 'string' && rel.trim() ? rel.trim().replace(/\\/g, '/') : null
}

export const researchRunBodyIndexDataPath = DATA_PATH
