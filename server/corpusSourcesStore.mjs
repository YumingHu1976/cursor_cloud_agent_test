/**
 * CorpusSource：语料来源（服务端 JSON），仅 kind=local_folder。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { enrichCorpusSource } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'corpusSources.json')

const KEY_RE = /^[a-z][a-z0-9_]{1,62}$/
const STATUSES = new Set(['draft', 'published'])
const KINDS = new Set(['local_folder'])
const DEFAULT_MAX_FILES = 80
const MAX_MAX_FILES = 500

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

async function readPersisted() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8')
    const j = JSON.parse(raw)
    const user = Array.isArray(j?.user) ? j.user : []
    return { user }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { user: [] }
    }
    throw e
  }
}

async function writePersisted(doc) {
  await atomicWriteJson(DATA_PATH, { version: 1, ...doc })
}

export function validateCorpusSourceKey(key) {
  const k = String(key || '').trim()
  if (!k) return { ok: false, message: 'key 不能为空' }
  if (!KEY_RE.test(k)) return { ok: false, message: 'key 须匹配 ^[a-z][a-z0-9_]{1,62}$' }
  return { ok: true, key: k }
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

async function validateRootPathExists(rootPath) {
  const p = String(rootPath || '').trim()
  if (!p) return { ok: false, message: 'rootPath 不能为空' }
  const abs = path.resolve(p)
  try {
    const st = await fs.stat(abs)
    if (!st.isDirectory()) return { ok: false, message: 'rootPath 须为存在的目录' }
    return { ok: true, absPath: abs }
  } catch {
    return { ok: false, message: 'rootPath 不存在或不可访问' }
  }
}

function validateBody(body, { partial }) {
  const errs = []
  const name = body?.name !== undefined ? String(body.name).trim() : undefined
  const description = body?.description !== undefined ? String(body.description).trim() : undefined
  const kind = String(body?.kind || '').trim()
  const rootPath = body?.rootPath !== undefined ? String(body.rootPath).trim() : undefined
  const status = String(body?.status || '').trim()
  const version = Number(body?.version)
  const includeGlobs = normalizeStringArray(body?.includeGlobs)
  const excludeGlobs = normalizeStringArray(body?.excludeGlobs)
  let maxFiles = body?.maxFiles !== undefined ? Number(body.maxFiles) : undefined

  if (!partial || body?.name !== undefined) {
    if (!name) errs.push('name 不能为空')
  }
  if (!partial || body?.kind !== undefined) {
    if (!KINDS.has(kind)) errs.push('kind 须为 local_folder')
  }
  if (!partial || body?.rootPath !== undefined) {
    if (!rootPath) errs.push('rootPath 不能为空')
  }
  if (!partial || body?.status !== undefined) {
    if (!STATUSES.has(status)) errs.push('status 须为 draft 或 published')
  }
  if (!partial || body?.version !== undefined) {
    if (!Number.isFinite(version) || version < 1 || !Number.isInteger(version)) errs.push('version 须为 >=1 的整数')
  }
  if (maxFiles !== undefined) {
    if (!Number.isFinite(maxFiles) || maxFiles < 1 || !Number.isInteger(maxFiles)) {
      errs.push('maxFiles 须为 1～500 的整数')
    } else {
      maxFiles = Math.min(MAX_MAX_FILES, Math.max(1, maxFiles))
    }
  }

  if (errs.length) return { ok: false, errors: errs }
  return {
    ok: true,
    fields: {
      name: partial && body?.name === undefined ? undefined : name,
      description: partial && body?.description === undefined ? undefined : description,
      kind: partial && body?.kind === undefined ? undefined : kind,
      rootPath: partial && body?.rootPath === undefined ? undefined : rootPath,
      status: partial && body?.status === undefined ? undefined : status,
      version: partial && body?.version === undefined ? undefined : version,
      includeGlobs: partial && body?.includeGlobs === undefined ? undefined : includeGlobs,
      excludeGlobs: partial && body?.excludeGlobs === undefined ? undefined : excludeGlobs,
      maxFiles: partial && body?.maxFiles === undefined ? undefined : maxFiles,
    },
  }
}

function normalizeUserRecord(raw, times) {
  const t = times || nowIso()
  const id = String(raw?.id || '').trim() || randomUUID()
  const key = String(raw?.key || '').trim()
  const v = validateBody(raw, { partial: false })
  if (!v.ok) throw new Error(v.errors.join('；'))
  const f = v.fields
  const maxFiles =
    f.maxFiles !== undefined && Number.isFinite(f.maxFiles)
      ? Math.min(MAX_MAX_FILES, Math.max(1, Math.floor(Number(f.maxFiles))))
      : DEFAULT_MAX_FILES
  return {
    id,
    key,
    name: f.name,
    description: f.description ?? '',
    kind: 'local_folder',
    rootPath: f.rootPath,
    ...(f.includeGlobs?.length ? { includeGlobs: f.includeGlobs } : {}),
    ...(f.excludeGlobs?.length ? { excludeGlobs: f.excludeGlobs } : {}),
    maxFiles,
    status: f.status === 'published' || f.status === 'draft' ? f.status : 'draft',
    version: f.version,
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
    origin: 'user',
  }
}

export async function listCorpusSources() {
  const { user } = await readPersisted()
  return user
    .map((u) => {
      try {
        return normalizeUserRecord(u, u?.createdAt)
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .map(enrichCorpusSource)
}

export async function getCorpusSource(key) {
  const k = String(key || '').trim()
  const { user } = await readPersisted()
  const row = user.find((x) => String(x?.key).trim() === k)
  if (!row) return null
  try {
    return enrichCorpusSource(normalizeUserRecord(row, row?.createdAt))
  } catch {
    return null
  }
}

export async function createCorpusSource(body) {
  const keyRes = validateCorpusSourceKey(body?.key)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  const merged = await listCorpusSources()
  if (merged.some((x) => x.key === keyRes.key)) {
    return { ok: false, status: 409, code: 'duplicate_key', message: 'key 已存在。' }
  }
  const v = validateBody(body, { partial: false })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }
  const rootCheck = await validateRootPathExists(v.fields.rootPath)
  if (!rootCheck.ok) return { ok: false, status: 400, code: 'invalid_root_path', message: rootCheck.message }

  const t = nowIso()
  const row = normalizeUserRecord(
    {
      ...body,
      key: keyRes.key,
      rootPath: rootCheck.absPath,
      id: randomUUID(),
      createdAt: t,
      updatedAt: t,
      origin: 'user',
    },
    t,
  )
  const doc = await readPersisted()
  doc.user.push(row)
  await writePersisted(doc)
  return { ok: true, corpusSource: enrichCorpusSource(row) }
}

export async function updateCorpusSource(key, body) {
  const k = String(key || '').trim()
  const keyRes = validateCorpusSourceKey(k)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  const v = validateBody(body, { partial: true })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该语料来源。' }

  const prev = doc.user[idx]
  const t = nowIso()
  const next = {
    ...prev,
    ...Object.fromEntries(Object.entries(body || {}).filter(([, val]) => val !== undefined)),
  }
  next.key = k
  next.updatedAt = t
  next.origin = 'user'

  if (body?.rootPath !== undefined) {
    const rootCheck = await validateRootPathExists(String(body.rootPath).trim())
    if (!rootCheck.ok) return { ok: false, status: 400, code: 'invalid_root_path', message: rootCheck.message }
    next.rootPath = rootCheck.absPath
  }

  const vFull = validateBody(next, { partial: false })
  if (!vFull.ok) return { ok: false, status: 400, code: 'invalid_body', message: vFull.errors.join('；') }
  const row = normalizeUserRecord(next, prev?.createdAt)
  doc.user[idx] = row
  await writePersisted(doc)
  return { ok: true, corpusSource: enrichCorpusSource(row) }
}

export async function deleteCorpusSource(key) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  const next = doc.user.filter((u) => String(u?.key).trim() !== k)
  if (next.length === doc.user.length) {
    return { ok: false, status: 404, code: 'not_found', message: '未找到该语料来源。' }
  }
  doc.user = next
  await writePersisted(doc)
  return { ok: true, key: k }
}

export async function duplicateCorpusSource(fromKey) {
  const k0 = String(fromKey || '').trim()
  const base = await getCorpusSource(k0)
  if (!base) return { ok: false, status: 404, code: 'not_found', message: '未找到要复制的语料来源。' }

  const merged = await listCorpusSources()
  const suffix = `_copy_${Date.now()}`
  const baseKey = base.key.slice(0, Math.max(1, 62 - suffix.length))
  let candidate = `${baseKey}${suffix}`.replace(/[^a-z0-9_]/g, '_').slice(0, 63)
  if (!/^[a-z]/.test(candidate)) candidate = `u${candidate}`.slice(0, 63)
  const keyRes = validateCorpusSourceKey(candidate)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }

  let finalKey = keyRes.key
  let n = 0
  while (merged.some((x) => x.key === finalKey) && n < 50) {
    const extra = `_${n}`
    finalKey = `${base.key.slice(0, Math.max(1, 62 - suffix.length - extra.length))}${suffix}${extra}`
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 63)
    n++
  }
  if (merged.some((x) => x.key === finalKey)) {
    return { ok: false, status: 409, code: 'duplicate_key', message: '无法生成唯一 key，请稍后重试。' }
  }

  const body = {
    key: finalKey,
    name: `${base.name}（副本）`,
    description: base.description || '',
    kind: 'local_folder',
    rootPath: base.rootPath,
    includeGlobs: base.includeGlobs ? [...base.includeGlobs] : [],
    excludeGlobs: base.excludeGlobs ? [...base.excludeGlobs] : [],
    maxFiles: base.maxFiles ?? DEFAULT_MAX_FILES,
    version: 1,
    status: 'draft',
  }
  return createCorpusSource(body)
}
