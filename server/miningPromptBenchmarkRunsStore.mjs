/**
 * MiningPromptBenchmarkRun 持久化（append-only 列表）。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { enrichMiningPromptBenchmarkRun } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'miningPromptBenchmarkRuns.json')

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

async function readPersisted() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8')
    const j = JSON.parse(raw)
    const runs = Array.isArray(j?.runs) ? j.runs : []
    return { runs }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { runs: [] }
    }
    throw e
  }
}

async function writePersisted(doc) {
  await atomicWriteJson(DATA_PATH, { version: 1, ...doc })
}

export async function appendMiningPromptBenchmarkRun(run) {
  const doc = await readPersisted()
  doc.runs.push(run)
  await writePersisted(doc)
  return { ok: true, run }
}

export async function getMiningPromptBenchmarkRun(id) {
  const rid = String(id || '').trim()
  const doc = await readPersisted()
  const row = doc.runs.find((r) => String(r?.id) === rid)
  return row ? enrichMiningPromptBenchmarkRun(row) : null
}

export async function listMiningPromptBenchmarkRuns({ candidateKey } = {}) {
  const doc = await readPersisted()
  const ck = String(candidateKey || '').trim()
  let rows = [...doc.runs]
  if (ck) rows = rows.filter((r) => String(r?.candidateKey || '').trim() === ck)
  return rows.reverse().map(enrichMiningPromptBenchmarkRun)
}
