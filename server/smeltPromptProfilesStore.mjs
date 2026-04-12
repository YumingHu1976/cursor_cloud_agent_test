/**
 * SmeltPromptProfile：熔炼 Prompt 配方（服务端 JSON），与 MiningPreset 分轨。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { getBuiltinSmeltPromptProfiles, isBuiltinSmeltPromptProfileKey } from './builtinSmeltPromptProfiles.mjs'
import { enrichSmeltPromptProfile } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'smeltPromptProfiles.json')

const KEY_RE = /^[a-z][a-z0-9_]{1,62}$/

const ANALYSIS_LAYERS = new Set(['content_only', 'technical_only', 'cross_domain', 'strategy_only'])
const STATUSES = new Set(['draft', 'published'])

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

export function validateSmeltPromptProfileKey(key) {
  const k = String(key || '').trim()
  if (!k) return { ok: false, message: 'key 不能为空' }
  if (!KEY_RE.test(k)) return { ok: false, message: 'key 须匹配 ^[a-z][a-z0-9_]{1,62}$' }
  return { ok: true, key: k }
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

function normalizeOutputSchema(raw) {
  const d = raw && typeof raw === 'object' ? raw : {}
  return {
    commonPatterns: d.commonPatterns === 'string[]' ? 'string[]' : 'string[]',
    promptGapHints: d.promptGapHints === 'string[]' ? 'string[]' : 'string[]',
    nextMiningQuestions: d.nextMiningQuestions === 'string[]' ? 'string[]' : 'string[]',
    ...(d.dimensionCoverageGaps === 'string[]' ? { dimensionCoverageGaps: 'string[]' } : {}),
    ...(d.miningPromptMutations === 'object' ? { miningPromptMutations: 'object' } : {}),
  }
}

function validateBody(body, { partial } = { partial: false }) {
  const errs = []
  const name = body?.name !== undefined ? String(body.name).trim() : undefined
  const description = body?.description !== undefined ? String(body.description).trim() : undefined
  const analysisLayer = body?.analysisLayer !== undefined ? String(body.analysisLayer).trim() : undefined
  const systemPrompt = body?.systemPrompt !== undefined ? String(body.systemPrompt) : undefined
  const userPromptTemplate = body?.userPromptTemplate !== undefined ? String(body.userPromptTemplate) : undefined
  const outputFormat = body?.outputFormat !== undefined ? String(body.outputFormat).trim() : undefined
  let version = body?.version
  if (!partial && (version === undefined || version === null)) version = 1
  let status = body?.status
  if (!partial && (status === undefined || status === null || String(status).trim() === '')) {
    status = 'draft'
  }
  let focusInstructions = body?.focusInstructions
  let forbiddenInstructions = body?.forbiddenInstructions
  let outputSchema = body?.outputSchema

  if (!partial || analysisLayer !== undefined) {
    if (!analysisLayer || !ANALYSIS_LAYERS.has(analysisLayer)) {
      errs.push('analysisLayer 须为 content_only | technical_only | cross_domain | strategy_only')
    }
  }
  if (!partial || systemPrompt !== undefined) {
    if (!systemPrompt || !String(systemPrompt).trim()) errs.push('systemPrompt 不能为空')
  }
  if (!partial || userPromptTemplate !== undefined) {
    if (!userPromptTemplate || !String(userPromptTemplate).trim()) errs.push('userPromptTemplate 不能为空')
    else if (!String(userPromptTemplate).includes('{{COMBINED_CONTENT}}')) {
      errs.push('userPromptTemplate 须包含占位符 {{COMBINED_CONTENT}}（必需）')
    }
  }
  let of = outputFormat
  if (!partial && (of === undefined || String(of).trim() === '')) of = 'json'
  if (!partial || outputFormat !== undefined) {
    if (of !== undefined && of !== 'json') errs.push('outputFormat 目前仅支持 json')
  }
  if (!partial || version !== undefined) {
    const n = Number(version)
    if (!Number.isFinite(n) || n < 1 || !Number.isInteger(n)) errs.push('version 须为正整数')
  }
  if (!partial || status !== undefined) {
    const s = String(status || '').trim()
    if (!STATUSES.has(s)) errs.push('status 须为 draft 或 published')
  }
  if (focusInstructions !== undefined && !Array.isArray(focusInstructions)) errs.push('focusInstructions 须为数组')
  if (forbiddenInstructions !== undefined && !Array.isArray(forbiddenInstructions)) {
    errs.push('forbiddenInstructions 须为数组')
  }
  if (outputSchema !== undefined && (typeof outputSchema !== 'object' || Array.isArray(outputSchema))) {
    errs.push('outputSchema 须为对象')
  }

  if (!partial && (!name || !name.trim())) errs.push('name 不能为空')

  return {
    ok: errs.length === 0,
    errors: errs,
    fields: {
      name,
      description,
      analysisLayer,
      systemPrompt,
      userPromptTemplate,
      outputFormat: 'json',
      outputSchema:
        outputSchema !== undefined ? normalizeOutputSchema(outputSchema) : !partial ? normalizeOutputSchema({}) : undefined,
      version: Number(version),
      status: String(status || '').trim(),
      focusInstructions: focusInstructions !== undefined ? normalizeStringArray(focusInstructions) : undefined,
      forbiddenInstructions:
        forbiddenInstructions !== undefined ? normalizeStringArray(forbiddenInstructions) : undefined,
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
    analysisLayer: f.analysisLayer,
    systemPrompt: f.systemPrompt,
    userPromptTemplate: f.userPromptTemplate,
    outputFormat: 'json',
    outputSchema: f.outputSchema || normalizeOutputSchema({}),
    focusInstructions: f.focusInstructions ?? normalizeStringArray(raw?.focusInstructions),
    forbiddenInstructions: f.forbiddenInstructions ?? normalizeStringArray(raw?.forbiddenInstructions),
    version: f.version,
    status: f.status === 'draft' || f.status === 'published' ? f.status : 'draft',
    createdAt: String(raw?.createdAt || t).trim(),
    updatedAt: String(raw?.updatedAt || t).trim(),
    origin: 'user',
  }
}

export async function listMergedSmeltPromptProfiles() {
  const builtins = getBuiltinSmeltPromptProfiles()
  const { user } = await readPersisted()
  const userNorm = user.map((u) => {
    try {
      return normalizeUserRecord(u, u?.createdAt)
    } catch {
      return null
    }
  }).filter(Boolean)
  const seen = new Set(builtins.map((b) => b.key))
  const extra = []
  for (const row of userNorm) {
    if (!row.key || seen.has(row.key)) continue
    seen.add(row.key)
    extra.push(row)
  }
  return [...builtins, ...extra].map(enrichSmeltPromptProfile)
}

export async function getMergedSmeltPromptProfile(key) {
  const k = String(key || '').trim()
  const all = await listMergedSmeltPromptProfiles()
  return all.find((x) => x.key === k) || null
}

export async function createUserSmeltPromptProfile(body) {
  const keyRes = validateSmeltPromptProfileKey(body?.key)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinSmeltPromptProfileKey(keyRes.key)) {
    return { ok: false, status: 400, code: 'invalid_key', message: '该 key 为内置配方保留，请换用其它 key。' }
  }
  const doc = await readPersisted()
  const merged = await listMergedSmeltPromptProfiles()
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
  doc.user.push(row)
  await writePersisted(doc)
  return { ok: true, profile: row }
}

export async function updateSmeltPromptProfile(key, body) {
  const k = String(key || '').trim()
  const keyRes = validateSmeltPromptProfileKey(k)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (isBuiltinSmeltPromptProfileKey(k)) {
    return { ok: false, status: 400, code: 'read_only_builtin', message: '内置熔炼配方不可直接修改，请使用「复制为新建」。' }
  }
  const v = validateBody(body, { partial: true })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该自建熔炼配方。' }

  const prev = doc.user[idx]
  const t = nowIso()
  const next = {
    ...prev,
    ...Object.fromEntries(Object.entries(body || {}).filter(([, val]) => val !== undefined)),
  }
  next.key = k
  next.outputFormat = 'json'
  next.outputSchema =
    next.outputSchema && typeof next.outputSchema === 'object' && !Array.isArray(next.outputSchema)
      ? normalizeOutputSchema(next.outputSchema)
      : normalizeOutputSchema({})
  next.focusInstructions = normalizeStringArray(next.focusInstructions)
  next.forbiddenInstructions = normalizeStringArray(next.forbiddenInstructions)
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
    analysisLayer: f.analysisLayer,
    systemPrompt: f.systemPrompt,
    userPromptTemplate: f.userPromptTemplate,
    outputFormat: 'json',
    outputSchema: f.outputSchema || normalizeOutputSchema({}),
    focusInstructions: normalizeStringArray(next.focusInstructions),
    forbiddenInstructions: normalizeStringArray(next.forbiddenInstructions),
    version: f.version,
    status: f.status === 'published' || f.status === 'draft' ? f.status : 'draft',
    createdAt: String(prev.createdAt || t).trim(),
    updatedAt: t,
    origin: 'user',
  }
  doc.user[idx] = row
  await writePersisted(doc)
  return { ok: true, profile: row }
}

export async function deleteSmeltPromptProfile(key) {
  const k = String(key || '').trim()
  if (isBuiltinSmeltPromptProfileKey(k)) {
    return { ok: false, status: 400, code: 'read_only_builtin', message: '内置配方不可删除。' }
  }
  const doc = await readPersisted()
  const next = doc.user.filter((u) => String(u?.key).trim() !== k)
  if (next.length === doc.user.length) {
    return { ok: false, status: 404, code: 'not_found', message: '未找到该自建熔炼配方。' }
  }
  doc.user = next
  await writePersisted(doc)
  return { ok: true, key: k }
}

export async function duplicateSmeltPromptProfile(fromKey) {
  const k0 = String(fromKey || '').trim()
  const base = await getMergedSmeltPromptProfile(k0)
  if (!base) return { ok: false, status: 404, code: 'not_found', message: '未找到要复制的配方。' }

  const suffix = `_copy_${Date.now()}`
  const baseKey = base.key.slice(0, Math.max(1, 62 - suffix.length))
  let candidate = `${baseKey}${suffix}`.replace(/[^a-z0-9_]/g, '_').slice(0, 63)
  if (!/^[a-z]/.test(candidate)) candidate = `u${candidate}`.slice(0, 63)
  const keyRes = validateSmeltPromptProfileKey(candidate)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }

  const merged = await listMergedSmeltPromptProfiles()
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
    analysisLayer: base.analysisLayer,
    systemPrompt: base.systemPrompt,
    userPromptTemplate: base.userPromptTemplate,
    outputFormat: 'json',
    outputSchema: base.outputSchema || normalizeOutputSchema({}),
    focusInstructions: base.focusInstructions || [],
    forbiddenInstructions: base.forbiddenInstructions || [],
    version: 1,
    status: 'draft',
  }
  return createUserSmeltPromptProfile(body)
}
