/**
 * MiningPreset 运行时：内置（researchPresets.mjs） + server/data/miningPresets.json 覆盖/自建。
 * 用户覆盖优先，内置兜底；不与 PromptTemplate 混用。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getBuiltinMiningPresetsMap, isBuiltinMiningPresetKey } from './researchPresets.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'miningPresets.json')

const KEY_RE = /^[a-z][a-z0-9_]{1,62}$/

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
    const version = typeof j?.version === 'number' ? j.version : 1
    const overrides =
      j?.overrides && typeof j.overrides === 'object' && !Array.isArray(j.overrides) ? j.overrides : {}
    const user = Array.isArray(j?.user) ? j.user : []
    return { version, overrides, user }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { version: 1, overrides: {}, user: [] }
    }
    throw e
  }
}

async function writePersisted(doc) {
  await atomicWriteJson(DATA_PATH, { version: 1, ...doc })
}

function shallowMerge(base, patch) {
  if (!patch || typeof patch !== 'object') return { ...base }
  const out = { ...base }
  for (const k of Object.keys(patch)) {
    if (patch[k] !== undefined) out[k] = patch[k]
  }
  out.key = base.key
  if (base.origin === 'builtin') out.origin = 'builtin'
  return out
}

function normalizeBool(v, fallback) {
  if (v === true || v === false) return v
  return fallback
}

/** 合并单条 user 记录（持久化层）为完整 MiningPreset */
function normalizeUserRecord(raw, fallbackTimes) {
  const t = fallbackTimes || nowIso()
  const key = String(raw?.key || '').trim()
  return {
    key,
    name: String(raw?.name || '').trim(),
    description: String(raw?.description || '').trim(),
    prompt: String(raw?.prompt || '').trim(),
    defaultCron: String(raw?.defaultCron || '').trim(),
    defaultTimezone: String(raw?.defaultTimezone || '').trim() || 'Asia/Shanghai',
    enabled: normalizeBool(raw?.enabled, true),
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
    origin: 'user',
  }
}

export function validateMiningPresetKey(key) {
  const k = String(key || '').trim()
  if (!k) return { ok: false, message: 'key 不能为空' }
  if (!KEY_RE.test(k)) return { ok: false, message: 'key 须匹配 ^[a-z][a-z0-9_]{1,62}$' }
  return { ok: true, key: k }
}

export function validateMiningPresetBody(body, { partial } = { partial: false }) {
  const errs = []
  const name = body?.name !== undefined ? String(body.name).trim() : undefined
  const description = body?.description !== undefined ? String(body.description).trim() : undefined
  const prompt = body?.prompt !== undefined ? String(body.prompt).trim() : undefined
  const defaultCron = body?.defaultCron !== undefined ? String(body.defaultCron).trim() : undefined
  const defaultTimezone = body?.defaultTimezone !== undefined ? String(body.defaultTimezone).trim() : undefined
  let enabled = body?.enabled
  if (enabled !== undefined && typeof enabled !== 'boolean') errs.push('enabled 须为布尔')

  if (!partial || prompt !== undefined) {
    if (!prompt || !String(prompt).trim()) errs.push('prompt 不能为空')
  }
  if (!partial || defaultCron !== undefined) {
    if (!defaultCron || !String(defaultCron).trim()) errs.push('defaultCron 不能为空')
  }
  if (!partial || defaultTimezone !== undefined) {
    if (!defaultTimezone || !String(defaultTimezone).trim()) errs.push('defaultTimezone 不能为空')
  }
  if (!partial && (!name || !name.trim())) errs.push('name 不能为空')

  return {
    ok: errs.length === 0,
    errors: errs,
    fields: { name, description, prompt, defaultCron, defaultTimezone, enabled },
  }
}

export async function listMergedMiningPresets() {
  const builtins = getBuiltinMiningPresetsMap()
  const { overrides, user } = await readPersisted()
  const builtinOrder = Object.keys(builtins)
  const mergedBuiltin = builtinOrder.map((k) => {
    const base = builtins[k]
    const ov = overrides[k] && typeof overrides[k] === 'object' ? overrides[k] : {}
    return shallowMerge(base, ov)
  })
  const userList = user.map((u) => normalizeUserRecord(u, u?.createdAt))
  const seen = new Set(builtinOrder)
  const extra = []
  for (const row of userList) {
    if (!row.key || seen.has(row.key)) continue
    seen.add(row.key)
    extra.push(row)
  }
  return [...mergedBuiltin, ...extra]
}

export async function getMergedMiningPreset(key) {
  const k = String(key || '').trim()
  const all = await listMergedMiningPresets()
  return all.find((x) => x.key === k) || null
}

/** 定时研究下拉：合并后元信息，不含 prompt；仅 enabled */
export async function listResearchPresetMeta() {
  const rows = await listMergedMiningPresets()
  return rows
    .filter((p) => p.enabled !== false)
    .map((p) => ({
      key: p.key,
      name: p.name,
      description: p.description,
      defaultCron: p.defaultCron,
      defaultTimezone: p.defaultTimezone,
      enabled: p.enabled !== false,
    }))
}

/** 供 researchApi 创建任务：取 prompt；禁用的模板不允许新建任务 */
export async function getResearchPresetForJob(presetKey) {
  const p = await getMergedMiningPreset(presetKey)
  if (!p) return { preset: null, error: 'unknown' }
  if (p.enabled === false) return { preset: null, error: 'disabled' }
  return { preset: p, error: null }
}

export async function listValidPresetKeysForErrorMessage() {
  const rows = await listMergedMiningPresets()
  return rows.filter((x) => x.enabled !== false).map((x) => x.key)
}

export async function getMiningPresetStorePath() {
  return DATA_PATH
}

export async function createUserMiningPreset(body) {
  const keyRes = validateMiningPresetKey(body?.key)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinMiningPresetKey(keyRes.key)) {
    return { ok: false, status: 400, code: 'invalid_key', message: '该 key 为内置模板，请使用更新接口覆盖内容。' }
  }
  const doc = await readPersisted()
  if (doc.user.some((u) => String(u?.key).trim() === keyRes.key)) {
    return { ok: false, status: 409, code: 'duplicate_key', message: 'key 已存在。' }
  }
  const v = validateMiningPresetBody(body, { partial: false })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const t = nowIso()
  const row = {
    key: keyRes.key,
    name: v.fields.name,
    description: v.fields.description ?? '',
    prompt: v.fields.prompt,
    defaultCron: v.fields.defaultCron,
    defaultTimezone: v.fields.defaultTimezone || 'Asia/Shanghai',
    enabled: v.fields.enabled !== undefined ? Boolean(v.fields.enabled) : true,
    createdAt: t,
    updatedAt: t,
    origin: 'user',
  }
  doc.user.push(row)
  await writePersisted(doc)
  return { ok: true, preset: row }
}

export async function updateMiningPreset(key, body) {
  const k = String(key || '').trim()
  const keyRes = validateMiningPresetKey(k)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }

  const v = validateMiningPresetBody(body, { partial: true })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const doc = await readPersisted()
  const builtins = getBuiltinMiningPresetsMap()

  if (isBuiltinMiningPresetKey(k)) {
    const base = builtins[k]
    const prevOv = (doc.overrides[k] && typeof doc.overrides[k] === 'object' ? doc.overrides[k] : {}) || {}
    const patch = { ...prevOv }
    if (v.fields.name !== undefined) patch.name = v.fields.name
    if (v.fields.description !== undefined) patch.description = v.fields.description
    if (v.fields.prompt !== undefined) patch.prompt = v.fields.prompt
    if (v.fields.defaultCron !== undefined) patch.defaultCron = v.fields.defaultCron
    if (v.fields.defaultTimezone !== undefined) patch.defaultTimezone = v.fields.defaultTimezone
    if (v.fields.enabled !== undefined) patch.enabled = Boolean(body.enabled)
    patch.updatedAt = nowIso()
    doc.overrides[k] = patch
    await writePersisted(doc)
    const merged = shallowMerge(base, patch)
    if (!String(merged.prompt || '').trim()) {
      return { ok: false, status: 400, code: 'invalid_body', message: '合并后 prompt 不能为空。' }
    }
    if (!String(merged.defaultCron || '').trim() || !String(merged.defaultTimezone || '').trim()) {
      return { ok: false, status: 400, code: 'invalid_body', message: '合并后 defaultCron / defaultTimezone 不能为空。' }
    }
    return { ok: true, preset: merged }
  }

  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx < 0) return { ok: false, status: 404, code: 'not_found', message: '未找到该自建模板。' }
  const cur = normalizeUserRecord(doc.user[idx], doc.user[idx]?.createdAt)
  const next = {
    ...cur,
    ...(v.fields.name !== undefined ? { name: v.fields.name } : {}),
    ...(v.fields.description !== undefined ? { description: v.fields.description } : {}),
    ...(v.fields.prompt !== undefined ? { prompt: v.fields.prompt } : {}),
    ...(v.fields.defaultCron !== undefined ? { defaultCron: v.fields.defaultCron } : {}),
    ...(v.fields.defaultTimezone !== undefined ? { defaultTimezone: v.fields.defaultTimezone } : {}),
    ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
    updatedAt: nowIso(),
    origin: 'user',
  }
  const v2 = validateMiningPresetBody(next, { partial: false })
  if (!v2.ok) return { ok: false, status: 400, code: 'invalid_body', message: v2.errors.join('；') }
  doc.user[idx] = next
  await writePersisted(doc)
  return { ok: true, preset: next }
}

export async function deleteOrResetMiningPreset(key) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  if (isBuiltinMiningPresetKey(k)) {
    if (doc.overrides[k]) {
      delete doc.overrides[k]
      await writePersisted(doc)
    }
    return { ok: true, mode: 'reset_builtin', key: k }
  }
  const nextUser = doc.user.filter((u) => String(u?.key).trim() !== k)
  if (nextUser.length === doc.user.length) {
    return { ok: false, status: 404, code: 'not_found', message: '未找到该自建模板。' }
  }
  doc.user = nextUser
  await writePersisted(doc)
  return { ok: true, mode: 'deleted_user', key: k }
}
