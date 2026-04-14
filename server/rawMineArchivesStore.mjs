import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deriveRawMineArchiveJsonFromMarkdown } from './deriveRawMineArchiveJson.mjs'
import { logExecEvent } from './execLog.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'rawMineArchives.json')

const STATUSES = new Set(['raw', 'reviewed', 'used'])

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
  return `rma_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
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

function normalizeArchiveRow(raw, t) {
  const id = String(raw?.id || '').trim()
  return {
    id,
    title: String(raw?.title || '').trim() || '（无标题）',
    presetKey: String(raw?.presetKey || '').trim(),
    jobId: String(raw?.jobId || '').trim(),
    runId: String(raw?.runId || '').trim(),
    sessionKey: raw?.sessionKey !== undefined ? String(raw.sessionKey).trim() : undefined,
    sourceSummary: raw?.sourceSummary !== undefined ? String(raw.sourceSummary) : undefined,
    /** 原矿来源（如 openclaw_push / manual_archive 等）；可选，不参与现有列表筛选 */
    source: raw?.source !== undefined ? String(raw.source).trim() : undefined,
    /** 原矿 md 真身在本机落盘的相对路径（相对 server/data）；可选 */
    rawFilePath: raw?.rawFilePath !== undefined ? String(raw.rawFilePath).trim() : undefined,
    rawMarkdown: String(raw?.rawMarkdown || ''),
    derivedJson: raw?.derivedJson && typeof raw.derivedJson === 'object' ? raw.derivedJson : {},
    status: STATUSES.has(String(raw?.status)) ? String(raw.status) : 'raw',
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
  }
}

function toListItem(row) {
  return {
    id: row.id,
    title: row.title,
    presetKey: row.presetKey,
    jobId: row.jobId,
    runId: row.runId,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

export async function listRawMineArchivesMeta() {
  const { items } = await readDoc()
  const sorted = [...items].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  return sorted.map((x) => toListItem(normalizeArchiveRow(x, nowIso())))
}

export async function getRawMineArchiveById(id) {
  const want = String(id || '').trim()
  if (!want) return null
  const { items } = await readDoc()
  const row = items.find((x) => String(x?.id || '').trim() === want)
  if (!row) return null
  return normalizeArchiveRow(row, nowIso())
}

export async function findRawMineArchiveByJobRun(jobId, runId) {
  const j = String(jobId || '').trim()
  const r = String(runId || '').trim()
  if (!j || !r) return null
  const { items } = await readDoc()
  const row = items.find((x) => String(x?.jobId || '').trim() === j && String(x?.runId || '').trim() === r)
  return row ? normalizeArchiveRow(row, nowIso()) : null
}

/**
 * @param {{
 *   title?: string
 *   presetKey: string
 *   jobId: string
 *   runId: string
 *   sessionKey?: string
 *   sourceSummary?: string
 *   rawMarkdown: string
 *   sourceMeta?: Record<string, unknown>
 * }} body
 */
export async function createRawMineArchive(body) {
  const presetKey = String(body?.presetKey || '').trim()
  const jobId = String(body?.jobId || '').trim()
  const runId = String(body?.runId || '').trim()
  const rawMarkdown = String(body?.rawMarkdown || '')
  if (!presetKey) return { ok: false, code: 'invalid_body', message: 'presetKey 不能为空。' }
  if (!jobId) return { ok: false, code: 'invalid_body', message: 'jobId 不能为空。' }
  if (!runId) return { ok: false, code: 'invalid_body', message: 'runId 不能为空。' }
  if (!rawMarkdown.trim()) return { ok: false, code: 'invalid_body', message: 'rawMarkdown 不能为空。' }

  const dup = await findRawMineArchiveByJobRun(jobId, runId)
  if (dup) {
    return { ok: false, code: 'raw_mine_duplicate', message: '该 run 已归档为原矿。', details: { existingId: dup.id } }
  }

  const t = nowIso()
  const sessionKey = body?.sessionKey !== undefined ? String(body.sessionKey).trim() : undefined
  const sourceSummary = body?.sourceSummary !== undefined ? String(body.sourceSummary) : undefined
  const sm = body?.sourceMeta && typeof body.sourceMeta === 'object' ? body.sourceMeta : {}

  const derivedJson = deriveRawMineArchiveJsonFromMarkdown(rawMarkdown, {
    presetKey,
    jobId,
    runId,
    sessionKey,
    sourceSummary,
    contentSource: sm.contentSource != null ? String(sm.contentSource) : undefined,
    contentLength: typeof sm.contentLength === 'number' ? sm.contentLength : undefined,
  })

  const titleInput = String(body?.title || '').trim()
  const title = titleInput || String(derivedJson.title || '').trim() || `${presetKey} · ${runId.slice(0, 12)}`

  const row = normalizeArchiveRow(
    {
      id: newId(),
      title,
      presetKey,
      jobId,
      runId,
      sessionKey: sessionKey || undefined,
      sourceSummary: sourceSummary || undefined,
      rawMarkdown,
      derivedJson,
      status: 'raw',
      createdAt: t,
      updatedAt: t,
    },
    t,
  )

  const doc = await readDoc()
  doc.items.push(row)
  await writeDoc(doc)
  return { ok: true, archive: row }
}

export async function updateRawMineArchive(id, patch) {
  const want = String(id || '').trim()
  if (!want) return { ok: false, code: 'invalid_id', message: 'id 不能为空。' }
  const doc = await readDoc()
  const idx = doc.items.findIndex((x) => String(x?.id || '').trim() === want)
  if (idx < 0) return { ok: false, code: 'not_found', message: '未找到该原矿档案。' }

  const cur = normalizeArchiveRow(doc.items[idx], nowIso())
  const t = nowIso()
  let title = cur.title
  if (typeof patch?.title === 'string' && patch.title.trim()) title = patch.title.trim()
  let status = cur.status
  if (patch?.status !== undefined) {
    const s = String(patch.status || '').trim()
    if (!STATUSES.has(s)) return { ok: false, code: 'invalid_status', message: 'status 须为 raw | reviewed | used。' }
    status = s
  }
  const next = { ...cur, title, status, updatedAt: t }
  doc.items[idx] = next
  await writeDoc(doc)
  return { ok: true, archive: next }
}

/**
 * 允许重复 run 的“补写/覆盖”入口：按 jobId+runId upsert 原矿档案（用于 OpenClaw push 场景）。
 * - 若已存在：更新 title/rawMarkdown/derivedJson/rawFilePath/source/updatedAt
 * - 若不存在：创建一条新档案
 * @param {{
 *   title?: string
 *   presetKey: string
 *   jobId: string
 *   runId: string
 *   rawMarkdown: string
 *   source?: string
 *   rawFilePath?: string
 * }} body
 */
export async function upsertRawMineArchive(body) {
  const presetKey = String(body?.presetKey || '').trim()
  const jobId = String(body?.jobId || '').trim()
  const runId = String(body?.runId || '').trim()
  const rawMarkdown = String(body?.rawMarkdown || '')
  if (!presetKey) return { ok: false, code: 'invalid_body', message: 'presetKey 不能为空。' }
  if (!jobId) return { ok: false, code: 'invalid_body', message: 'jobId 不能为空。' }
  if (!runId) return { ok: false, code: 'invalid_body', message: 'runId 不能为空。' }
  if (!rawMarkdown.trim()) return { ok: false, code: 'invalid_body', message: 'rawMarkdown 不能为空。' }

  const t = nowIso()
  const derivedJson = deriveRawMineArchiveJsonFromMarkdown(rawMarkdown, { presetKey, jobId, runId })
  const titleInput = String(body?.title || '').trim()
  const title = titleInput || String(derivedJson.title || '').trim() || `${presetKey} · ${runId.slice(0, 12)}`
  const source = body?.source !== undefined ? String(body.source).trim() : undefined
  const rawFilePath = body?.rawFilePath !== undefined ? String(body.rawFilePath).trim() : undefined

  const doc = await readDoc()
  const idx = doc.items.findIndex(
    (x) => String(x?.jobId || '').trim() === jobId && String(x?.runId || '').trim() === runId,
  )
  if (idx >= 0) {
    const cur = normalizeArchiveRow(doc.items[idx], t)
    const next = normalizeArchiveRow(
      {
        ...cur,
        title,
        presetKey,
        rawMarkdown,
        derivedJson,
        ...(source !== undefined ? { source } : {}),
        ...(rawFilePath !== undefined ? { rawFilePath } : {}),
        updatedAt: t,
      },
      t,
    )
    doc.items[idx] = next
    await writeDoc(doc)
    logExecEvent('info', 'research.raw_mine.archive_upsert', {
      traceId: body && typeof body === 'object' ? String(body.traceId || body.execTraceId || '').trim() || undefined : undefined,
      triggerSource: body && typeof body === 'object' ? String(body.source || '').trim() || undefined : undefined,
      status: 'ok',
      archiveMode: 'updated',
      archiveId: next.id,
      jobId,
      runId,
      presetKey,
      filename: undefined,
      rawFilePath: rawFilePath,
      contentLength: rawMarkdown.length,
    })
    return { ok: true, mode: 'updated', archive: next }
  }

  const row = normalizeArchiveRow(
    {
      id: newId(),
      title,
      presetKey,
      jobId,
      runId,
      rawMarkdown,
      derivedJson,
      ...(source !== undefined ? { source } : {}),
      ...(rawFilePath !== undefined ? { rawFilePath } : {}),
      status: 'raw',
      createdAt: t,
      updatedAt: t,
    },
    t,
  )
  doc.items.push(row)
  await writeDoc(doc)
  logExecEvent('info', 'research.raw_mine.archive_upsert', {
    traceId: body && typeof body === 'object' ? String(body.traceId || body.execTraceId || '').trim() || undefined : undefined,
    triggerSource: body && typeof body === 'object' ? String(body.source || '').trim() || undefined : undefined,
    status: 'ok',
    archiveMode: 'created',
    archiveId: row.id,
    jobId,
    runId,
    presetKey,
    rawFilePath,
    contentLength: rawMarkdown.length,
  })
  return { ok: true, mode: 'created', archive: row }
}

/** 供本地原矿文件列表做兼容扫描：按 jobId 列出相关档案的 rawFilePath。 */
export async function listRawMineArchivesByJobId(jobId) {
  const j = String(jobId || '').trim()
  if (!j) return []
  const { items } = await readDoc()
  const out = []
  for (const x of items) {
    if (!x || typeof x !== 'object') continue
    const jj = String(x?.jobId || '').trim()
    if (jj !== j) continue
    out.push(normalizeArchiveRow(x, nowIso()))
  }
  return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

/**
 * 批量修正 rawFilePath：仅更新某 jobId 下、且 rawFilePath 命中映射表的档案。
 * @param {string} jobId
 * @param {Record<string,string>} rawFilePathMap oldRel -> newRel
 */
export async function patchRawMineArchiveRawFilePaths(jobId, rawFilePathMap) {
  const j = String(jobId || '').trim()
  if (!j) return { ok: false, code: 'invalid_job_id', message: 'jobId 不能为空。' }
  const map = rawFilePathMap && typeof rawFilePathMap === 'object' ? rawFilePathMap : {}
  const keys = Object.keys(map)
  if (keys.length === 0) return { ok: true, updatedCount: 0 }
  const doc = await readDoc()
  const t = nowIso()
  let updatedCount = 0
  for (let i = 0; i < doc.items.length; i++) {
    const row = doc.items[i]
    if (!row || typeof row !== 'object') continue
    if (String(row?.jobId || '').trim() !== j) continue
    const cur = String(row?.rawFilePath || '').trim()
    if (!cur) continue
    const next = map[cur]
    if (!next) continue
    doc.items[i] = { ...row, rawFilePath: next, updatedAt: t }
    updatedCount += 1
  }
  if (updatedCount > 0) await writeDoc(doc)
  return { ok: true, updatedCount }
}
