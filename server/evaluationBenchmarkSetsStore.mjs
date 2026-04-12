/**
 * EvaluationBenchmarkSet：评测基准集（内置 + server/data/evaluationBenchmarkSets.json）。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  getBuiltinEvaluationBenchmarkSets,
  isBuiltinEvaluationBenchmarkSetKey,
} from './builtinEvaluationBenchmarkSets.mjs'
import { enrichEvaluationBenchmarkSet } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'evaluationBenchmarkSets.json')

const KEY_RE = /^[a-z][a-z0-9_]{1,62}$/
const STATUSES = new Set(['draft', 'published'])
const MAX_SMELT_JSON_CHARS = 200000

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

export function validateEvaluationBenchmarkSetKey(key) {
  const k = String(key || '').trim()
  if (!k) return { ok: false, message: 'key 不能为空' }
  if (!KEY_RE.test(k)) return { ok: false, message: 'key 须匹配 ^[a-z][a-z0-9_]{1,62}$' }
  return { ok: true, key: k }
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

function validateSamples(rawSamples, partial) {
  const errs = []
  if (!Array.isArray(rawSamples)) {
    if (partial) return { ok: true, samples: undefined }
    errs.push('samples 须为数组')
    return { ok: false, errors: errs, samples: [] }
  }
  if (!partial && rawSamples.length === 0) {
    errs.push('samples 须至少包含 1 条')
    return { ok: false, errors: errs, samples: [] }
  }
  const seen = new Set()
  const out = []
  for (let i = 0; i < rawSamples.length; i++) {
    const s = rawSamples[i]
    if (!s || typeof s !== 'object') {
      errs.push(`samples[${i}] 须为对象`)
      continue
    }
    const id = String(s.id || '').trim()
    const label = String(s.label || '').trim()
    const smeltExecutionJson = String(s.smeltExecutionJson || '').trim()
    const notes = s.notes !== undefined ? String(s.notes).trim() : ''
    const expectedFocus = normalizeStringArray(s.expectedFocus)
    if (!id) errs.push(`samples[${i}].id 不能为空`)
    if (seen.has(id) && id) errs.push(`samples 内 id 重复：${id}`)
    if (id) seen.add(id)
    if (!label) errs.push(`samples[${i}].label 不能为空`)
    if (!smeltExecutionJson) errs.push(`samples[${i}].smeltExecutionJson 不能为空`)
    if (smeltExecutionJson.length > MAX_SMELT_JSON_CHARS) {
      errs.push(`samples[${i}].smeltExecutionJson 超过 ${MAX_SMELT_JSON_CHARS} 字符`)
    }
    try {
      JSON.parse(smeltExecutionJson)
    } catch {
      errs.push(`samples[${i}].smeltExecutionJson 须为合法 JSON 字符串`)
    }
    out.push({
      id,
      label,
      smeltExecutionJson,
      ...(notes ? { notes } : {}),
      ...(expectedFocus.length ? { expectedFocus } : {}),
    })
  }
  if (errs.length) return { ok: false, errors: errs, samples: [] }
  return { ok: true, samples: out }
}

function validateBody(body, { partial }) {
  const errs = []
  const name = String(body?.name || '').trim()
  const description = body?.description !== undefined ? String(body.description).trim() : ''
  const status = String(body?.status || '').trim()
  const version = Number(body?.version)
  const evaluationPrompt = String(body?.evaluationPrompt || '').trim()

  if (!partial || body?.name !== undefined) {
    if (!name) errs.push('name 不能为空')
  }
  if (!partial || body?.status !== undefined) {
    if (!STATUSES.has(status)) errs.push('status 须为 draft 或 published')
  }
  if (!partial || body?.version !== undefined) {
    if (!Number.isFinite(version) || version < 1 || !Number.isInteger(version)) errs.push('version 须为 >=1 的整数')
  }
  if (!partial || body?.evaluationPrompt !== undefined) {
    if (!evaluationPrompt) errs.push('evaluationPrompt 不能为空')
  }

  let samples
  if (!partial || body?.samples !== undefined) {
    const sv = validateSamples(body?.samples, partial && body?.samples === undefined)
    if (!sv.ok) errs.push(...sv.errors)
    else samples = sv.samples
  }

  if (errs.length) return { ok: false, errors: errs }
  return {
    ok: true,
    fields: {
      name: partial && body?.name === undefined ? undefined : name,
      description: partial && body?.description === undefined ? undefined : description,
      status: partial && body?.status === undefined ? undefined : status,
      version: partial && body?.version === undefined ? undefined : version,
      evaluationPrompt: partial && body?.evaluationPrompt === undefined ? undefined : evaluationPrompt,
      samples,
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
    status: f.status === 'published' || f.status === 'draft' ? f.status : 'draft',
    version: f.version,
    samples: f.samples,
    evaluationPrompt: f.evaluationPrompt,
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
    origin: 'user',
  }
}

export async function listMergedEvaluationBenchmarkSets() {
  const builtins = getBuiltinEvaluationBenchmarkSets()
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
  return [...builtins, ...extra].map(enrichEvaluationBenchmarkSet)
}

export async function getMergedEvaluationBenchmarkSet(key) {
  const k = String(key || '').trim()
  const all = await listMergedEvaluationBenchmarkSets()
  return all.find((x) => x.key === k) || null
}

export async function createUserEvaluationBenchmarkSet(body) {
  const keyRes = validateEvaluationBenchmarkSetKey(body?.key)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinEvaluationBenchmarkSetKey(keyRes.key)) {
    return { ok: false, status: 400, code: 'invalid_key', message: '该 key 为内置基准集保留，请换用其它 key。' }
  }
  const merged = await listMergedEvaluationBenchmarkSets()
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
      createdAt: t,
      updatedAt: t,
      origin: 'user',
    },
    t,
  )
  const doc = await readPersisted()
  doc.user.push(row)
  await writePersisted(doc)
  return { ok: true, benchmarkSet: row }
}

export async function updateEvaluationBenchmarkSet(key, body) {
  const k = String(key || '').trim()
  const keyRes = validateEvaluationBenchmarkSetKey(k)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinEvaluationBenchmarkSetKey(k)) {
    return { ok: false, status: 400, code: 'read_only_builtin', message: '内置评测基准集不可直接修改，请使用「复制为新建」。' }
  }
  const v = validateBody(body, { partial: true })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该自建评测基准集。' }

  const prev = doc.user[idx]
  const t = nowIso()
  const next = {
    ...prev,
    ...Object.fromEntries(Object.entries(body || {}).filter(([, val]) => val !== undefined)),
  }
  next.key = k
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
    status: f.status === 'published' || f.status === 'draft' ? f.status : 'draft',
    version: f.version,
    samples: f.samples,
    evaluationPrompt: f.evaluationPrompt,
    createdAt: String(prev.createdAt || t).trim(),
    updatedAt: t,
    origin: 'user',
  }
  doc.user[idx] = row
  await writePersisted(doc)
  return { ok: true, benchmarkSet: row }
}

export async function deleteEvaluationBenchmarkSet(key) {
  const k = String(key || '').trim()
  if (isBuiltinEvaluationBenchmarkSetKey(k)) {
    return { ok: false, status: 400, code: 'read_only_builtin', message: '内置评测基准集不可删除。' }
  }
  const doc = await readPersisted()
  const next = doc.user.filter((u) => String(u?.key).trim() !== k)
  if (next.length === doc.user.length) {
    return { ok: false, status: 404, code: 'not_found', message: '未找到该自建评测基准集。' }
  }
  doc.user = next
  await writePersisted(doc)
  return { ok: true, key: k }
}

export async function duplicateEvaluationBenchmarkSet(fromKey) {
  const k0 = String(fromKey || '').trim()
  const base = await getMergedEvaluationBenchmarkSet(k0)
  if (!base) return { ok: false, status: 404, code: 'not_found', message: '未找到要复制的评测基准集。' }

  const suffix = `_copy_${Date.now()}`
  const baseKey = base.key.slice(0, Math.max(1, 62 - suffix.length))
  let candidate = `${baseKey}${suffix}`.replace(/[^a-z0-9_]/g, '_').slice(0, 63)
  if (!/^[a-z]/.test(candidate)) candidate = `u${candidate}`.slice(0, 63)
  const keyRes = validateEvaluationBenchmarkSetKey(candidate)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }

  const merged = await listMergedEvaluationBenchmarkSets()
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
    samples: Array.isArray(base.samples) ? structuredClone(base.samples) : [],
    evaluationPrompt: base.evaluationPrompt || '',
    version: 1,
    status: 'draft',
  }
  return createUserEvaluationBenchmarkSet(body)
}
