/**
 * ContentDimensionSchema：内容分析维度表（服务端 JSON），与 SmeltPromptProfile 分轨。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  getBuiltinContentDimensionSchemas,
  isBuiltinContentDimensionSchemaKey,
} from './builtinContentDimensionSchemas.mjs'
import { enrichContentDimensionSchema } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'contentDimensionSchemas.json')

const KEY_RE = /^[a-z][a-z0-9_]{1,62}$/

const DOMAIN = 'content_analysis'
const STATUSES = new Set(['draft', 'published'])

const ITEM_KEYS = new Set([
  'core_premise',
  'entry_hook',
  'retention_hook',
  'emotional_payoff',
  'payoff_structure',
  'opening_structure',
  'protagonist_response',
  'relationship_engine',
  'conflict_escalation',
  'refresh_lever',
  'sliceability',
  'platform_fit',
])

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

export function validateContentDimensionSchemaKey(key) {
  const k = String(key || '').trim()
  if (!k) return { ok: false, message: 'key 不能为空' }
  if (!KEY_RE.test(k)) return { ok: false, message: 'key 须匹配 ^[a-z][a-z0-9_]{1,62}$' }
  return { ok: true, key: k }
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

function validateItems(rawItems) {
  const errs = []
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    errs.push('items 须为非空数组')
    return { ok: false, errors: errs, items: [] }
  }
  const seen = new Set()
  const out = []
  for (let i = 0; i < rawItems.length; i++) {
    const it = rawItems[i]
    if (!it || typeof it !== 'object') {
      errs.push(`items[${i}] 须为对象`)
      continue
    }
    const key = String(it.key || '').trim()
    if (!ITEM_KEYS.has(key)) {
      errs.push(`items[${i}].key 须为预置内容维度 key 之一`)
    }
    if (seen.has(key)) {
      errs.push(`items 内 key 重复：${key}`)
    }
    if (key) seen.add(key)
    const label = String(it.label || '').trim()
    const description = String(it.description || '').trim()
    const gq = normalizeStringArray(it.guidingQuestions)
    const isRequired = it.isRequired === true
    const sortOrder = Number(it.sortOrder)
    if (!label) errs.push(`items[${i}].label 不能为空`)
    if (!description) errs.push(`items[${i}].description 不能为空`)
    if (gq.length === 0) errs.push(`items[${i}].guidingQuestions 至少一条`)
    if (!Number.isFinite(sortOrder) || !Number.isInteger(sortOrder)) {
      errs.push(`items[${i}].sortOrder 须为整数`)
    }
    out.push({
      key,
      label,
      description,
      guidingQuestions: gq,
      isRequired,
      sortOrder,
    })
  }
  if (errs.length) return { ok: false, errors: errs, items: [] }
  out.sort((a, b) => a.sortOrder - b.sortOrder)
  return { ok: true, errors: [], items: out }
}

function validateBody(body, { partial } = { partial: false }) {
  const errs = []
  const name = body?.name !== undefined ? String(body.name).trim() : undefined
  const description = body?.description !== undefined ? String(body.description).trim() : undefined
  let version = body?.version
  if (!partial && (version === undefined || version === null)) version = 1
  let status = body?.status
  if (!partial && (status === undefined || status === null || String(status).trim() === '')) {
    status = 'draft'
  }
  let items = body?.items

  if (!partial || version !== undefined) {
    const n = Number(version)
    if (!Number.isFinite(n) || n < 1 || !Number.isInteger(n)) errs.push('version 须为正整数')
  }
  if (!partial || status !== undefined) {
    const s = String(status || '').trim()
    if (!STATUSES.has(s)) errs.push('status 须为 draft 或 published')
  }
  if (!partial) {
    const iv = validateItems(items)
    if (!iv.ok) errs.push(...iv.errors)
  } else if (items !== undefined) {
    const iv = validateItems(items)
    if (!iv.ok) errs.push(...iv.errors)
  }

  if (!partial && (!name || !name.trim())) errs.push('name 不能为空')

  let normalizedItems
  if (!partial) {
    const iv = validateItems(items)
    normalizedItems = iv.items
  } else if (items !== undefined) {
    const iv = validateItems(items)
    if (iv.ok) normalizedItems = iv.items
  }

  return {
    ok: errs.length === 0,
    errors: errs,
    fields: {
      name,
      description,
      version: Number(version),
      status: String(status || '').trim(),
      items: normalizedItems,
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
  return {
    id,
    key,
    name: f.name,
    description: f.description ?? '',
    domain: DOMAIN,
    status: f.status === 'draft' || f.status === 'published' ? f.status : 'draft',
    version: f.version,
    items: f.items,
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
    origin: 'user',
  }
}

export async function listMergedContentDimensionSchemas() {
  const builtins = getBuiltinContentDimensionSchemas()
  const { user } = await readPersisted()
  const userNorm = user
    .map((u) => {
      try {
        return normalizeUserRecord(u, u?.createdAt)
      } catch {
        return null
      }
    })
    .filter(Boolean)
  const seen = new Set(builtins.map((b) => b.key))
  const extra = []
  for (const row of userNorm) {
    if (!row.key || seen.has(row.key)) continue
    seen.add(row.key)
    extra.push(row)
  }
  return [...builtins, ...extra].map(enrichContentDimensionSchema)
}

export async function getMergedContentDimensionSchema(key) {
  const k = String(key || '').trim()
  const all = await listMergedContentDimensionSchemas()
  return all.find((x) => x.key === k) || null
}

export async function createUserContentDimensionSchema(body) {
  const keyRes = validateContentDimensionSchemaKey(body?.key)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinContentDimensionSchemaKey(keyRes.key)) {
    return { ok: false, status: 400, code: 'invalid_key', message: '该 key 为内置 schema 保留，请换用其它 key。' }
  }
  const doc = await readPersisted()
  const merged = await listMergedContentDimensionSchemas()
  if (merged.some((x) => x.key === keyRes.key)) {
    return { ok: false, status: 409, code: 'duplicate_key', message: 'key 已存在。' }
  }
  const v = validateBody(body, { partial: false })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const t = nowIso()
  const row = normalizeUserRecord(
    {
      ...body,
      key: keyRes.key,
      id: randomUUID(),
      domain: DOMAIN,
      createdAt: t,
      updatedAt: t,
      origin: 'user',
    },
    t,
  )
  doc.user.push(row)
  await writePersisted(doc)
  return { ok: true, schema: row }
}

export async function updateContentDimensionSchema(key, body) {
  const k = String(key || '').trim()
  const keyRes = validateContentDimensionSchemaKey(k)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinContentDimensionSchemaKey(k)) {
    return { ok: false, status: 400, code: 'read_only_builtin', message: '内置内容维度 schema 不可直接修改，请使用「复制为新建」。' }
  }
  const v = validateBody(body, { partial: true })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该自建 schema。' }

  const prev = doc.user[idx]
  const t = nowIso()
  const next = {
    ...prev,
    ...Object.fromEntries(Object.entries(body || {}).filter(([, val]) => val !== undefined)),
  }
  next.key = k
  next.domain = DOMAIN
  next.updatedAt = t
  next.origin = 'user'

  const vFull = validateBody(next, { partial: false })
  if (!vFull.ok) return { ok: false, status: 400, code: 'invalid_body', message: vFull.errors.join('；') }
  const f = vFull.fields
  const row = {
    id: String(prev.id || randomUUID()),
    key: k,
    name: f.name,
    description: f.description ?? '',
    domain: DOMAIN,
    status: f.status === 'published' || f.status === 'draft' ? f.status : 'draft',
    version: f.version,
    items: f.items,
    createdAt: String(prev.createdAt || t).trim(),
    updatedAt: t,
    origin: 'user',
  }
  doc.user[idx] = row
  await writePersisted(doc)
  return { ok: true, schema: row }
}

export async function deleteContentDimensionSchema(key) {
  const k = String(key || '').trim()
  if (isBuiltinContentDimensionSchemaKey(k)) {
    return { ok: false, status: 400, code: 'read_only_builtin', message: '内置 schema 不可删除。' }
  }
  const doc = await readPersisted()
  const next = doc.user.filter((u) => String(u?.key).trim() !== k)
  if (next.length === doc.user.length) {
    return { ok: false, status: 404, code: 'not_found', message: '未找到该自建 schema。' }
  }
  doc.user = next
  await writePersisted(doc)
  return { ok: true, key: k }
}

export async function duplicateContentDimensionSchema(fromKey) {
  const k0 = String(fromKey || '').trim()
  const base = await getMergedContentDimensionSchema(k0)
  if (!base) return { ok: false, status: 404, code: 'not_found', message: '未找到要复制的 schema。' }

  const suffix = `_copy_${Date.now()}`
  const baseKey = base.key.slice(0, Math.max(1, 62 - suffix.length))
  let candidate = `${baseKey}${suffix}`.replace(/[^a-z0-9_]/g, '_').slice(0, 63)
  if (!/^[a-z]/.test(candidate)) candidate = `u${candidate}`.slice(0, 63)
  const keyRes = validateContentDimensionSchemaKey(candidate)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }

  const merged = await listMergedContentDimensionSchemas()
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
    domain: DOMAIN,
    items: Array.isArray(base.items) ? structuredClone(base.items) : [],
    version: 1,
    status: 'draft',
  }
  return createUserContentDimensionSchema(body)
}
