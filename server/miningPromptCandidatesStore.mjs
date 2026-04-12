/**
 * MiningPromptCandidate：候选挖矿 Prompt 资产（仅 user 持久化，不自动写回 MiningPreset）。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { enrichMiningPromptCandidate } from './normalizeResearchAssetIdentity.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_PATH = path.join(__dirname, 'data', 'miningPromptCandidates.json')

const KEY_RE = /^[a-z][a-z0-9_]{1,62}$/
const STATUSES = new Set(['draft', 'candidate', 'published', 'archived'])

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

export function validateMiningPromptCandidateKey(key) {
  const k = String(key || '').trim()
  if (!k) return { ok: false, message: 'key 不能为空' }
  if (!KEY_RE.test(k)) return { ok: false, message: 'key 须匹配 ^[a-z][a-z0-9_]{1,62}$' }
  return { ok: true, key: k }
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

function generateUniqueKey(merged) {
  for (let i = 0; i < 80; i++) {
    const raw = `mpc_${Date.now()}_${randomUUID().replace(/-/g, '').slice(0, 10)}_${i}`
    let k = raw.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 63)
    if (!/^[a-z]/.test(k)) k = `c_${k}`.slice(0, 63)
    if (KEY_RE.test(k) && !merged.some((x) => x.key === k)) return k
  }
  const fallback = `mpc_${randomUUID().replace(/-/g, '')}`.toLowerCase().slice(0, 63)
  return /^[a-z]/.test(fallback) ? fallback : `c_${fallback}`.slice(0, 63)
}

function validateBody(body, { partial }) {
  const errs = []
  const name = String(body?.name || '').trim()
  const description = body?.description !== undefined ? String(body.description).trim() : ''
  const status = String(body?.status || '').trim()
  const version = Number(body?.version)
  const candidateMiningPromptMarkdown = String(body?.candidateMiningPromptMarkdown || '').trim()
  const refinementMarkdown = body?.refinementMarkdown !== undefined ? String(body.refinementMarkdown).trim() : ''

  if (!partial || body?.name !== undefined) {
    if (!name) errs.push('name 不能为空')
  }
  if (!partial || body?.status !== undefined) {
    if (!STATUSES.has(status)) errs.push('status 须为 draft、candidate、published 或 archived')
  }
  if (!partial || body?.version !== undefined) {
    if (!Number.isFinite(version) || version < 1 || !Number.isInteger(version)) errs.push('version 须为 >=1 的整数')
  }
  if (!partial || body?.candidateMiningPromptMarkdown !== undefined) {
    if (!candidateMiningPromptMarkdown) errs.push('candidateMiningPromptMarkdown 不能为空')
  }

  const dimensionsToAdd = normalizeStringArray(body?.dimensionsToAdd)
  const anglesToStrengthen = normalizeStringArray(body?.anglesToStrengthen)
  const questionsToRemove = normalizeStringArray(body?.questionsToRemove)
  const retrievalHints = normalizeStringArray(body?.retrievalHints)

  const optNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const optStr = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

  if (errs.length) return { ok: false, errors: errs }

  return {
    ok: true,
    fields: {
      name: partial && body?.name === undefined ? undefined : name,
      description: partial && body?.description === undefined ? undefined : description,
      status: partial && body?.status === undefined ? undefined : status,
      version: partial && body?.version === undefined ? undefined : version,
      candidateMiningPromptMarkdown:
        partial && body?.candidateMiningPromptMarkdown === undefined ? undefined : candidateMiningPromptMarkdown,
      refinementMarkdown: partial && body?.refinementMarkdown === undefined ? undefined : refinementMarkdown,
      dimensionsToAdd: partial && body?.dimensionsToAdd === undefined ? undefined : dimensionsToAdd,
      anglesToStrengthen: partial && body?.anglesToStrengthen === undefined ? undefined : anglesToStrengthen,
      questionsToRemove: partial && body?.questionsToRemove === undefined ? undefined : questionsToRemove,
      retrievalHints: partial && body?.retrievalHints === undefined ? undefined : retrievalHints,
      sourceRefinementProfileKey:
        partial && body?.sourceRefinementProfileKey === undefined ? undefined : optStr(body?.sourceRefinementProfileKey),
      sourceRefinementProfileVersion:
        partial && body?.sourceRefinementProfileVersion === undefined
          ? undefined
          : optNum(body?.sourceRefinementProfileVersion),
      sourceSmeltPromptProfileKey:
        partial && body?.sourceSmeltPromptProfileKey === undefined ? undefined : optStr(body?.sourceSmeltPromptProfileKey),
      sourceSmeltPromptProfileVersion:
        partial && body?.sourceSmeltPromptProfileVersion === undefined
          ? undefined
          : optNum(body?.sourceSmeltPromptProfileVersion),
      sourceContentDimensionSchemaKey:
        partial && body?.sourceContentDimensionSchemaKey === undefined
          ? undefined
          : optStr(body?.sourceContentDimensionSchemaKey),
      sourceContentDimensionSchemaVersion:
        partial && body?.sourceContentDimensionSchemaVersion === undefined
          ? undefined
          : optNum(body?.sourceContentDimensionSchemaVersion),
    },
  }
}

function rowFromFields(prev, f, t) {
  return {
    id: String(prev?.id || randomUUID()),
    key: String(prev?.key || '').trim(),
    name: f.name,
    description: f.description ?? '',
    status: f.status,
    version: f.version,
    candidateMiningPromptMarkdown: f.candidateMiningPromptMarkdown,
    ...(f.refinementMarkdown ? { refinementMarkdown: f.refinementMarkdown } : {}),
    dimensionsToAdd: f.dimensionsToAdd,
    anglesToStrengthen: f.anglesToStrengthen,
    questionsToRemove: f.questionsToRemove,
    retrievalHints: f.retrievalHints,
    ...(f.sourceRefinementProfileKey ? { sourceRefinementProfileKey: f.sourceRefinementProfileKey } : {}),
    ...(f.sourceRefinementProfileVersion !== undefined
      ? { sourceRefinementProfileVersion: f.sourceRefinementProfileVersion }
      : {}),
    ...(f.sourceSmeltPromptProfileKey ? { sourceSmeltPromptProfileKey: f.sourceSmeltPromptProfileKey } : {}),
    ...(f.sourceSmeltPromptProfileVersion !== undefined
      ? { sourceSmeltPromptProfileVersion: f.sourceSmeltPromptProfileVersion }
      : {}),
    ...(f.sourceContentDimensionSchemaKey ? { sourceContentDimensionSchemaKey: f.sourceContentDimensionSchemaKey } : {}),
    ...(f.sourceContentDimensionSchemaVersion !== undefined
      ? { sourceContentDimensionSchemaVersion: f.sourceContentDimensionSchemaVersion }
      : {}),
    ...(prev?.latestBenchmarkRunId ? { latestBenchmarkRunId: prev.latestBenchmarkRunId } : {}),
    ...(prev?.latestBenchmarkSummary ? { latestBenchmarkSummary: structuredClone(prev.latestBenchmarkSummary) } : {}),
    createdAt: String(prev?.createdAt || t).trim(),
    updatedAt: t,
    origin: 'user',
  }
}

export async function listMiningPromptCandidates() {
  const { user } = await readPersisted()
  return user.map((u) => enrichMiningPromptCandidate({ ...u }))
}

export async function getMiningPromptCandidate(key) {
  const k = String(key || '').trim()
  const { user } = await readPersisted()
  const row = user.find((x) => String(x?.key).trim() === k)
  return row ? enrichMiningPromptCandidate(row) : null
}

export async function createMiningPromptCandidate(body) {
  const merged = await listMiningPromptCandidates()
  let key = String(body?.key || '').trim()
  if (!key) {
    key = generateUniqueKey(merged)
  } else {
    const keyRes = validateMiningPromptCandidateKey(key)
    if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
    key = keyRes.key
    if (merged.some((x) => x.key === key)) {
      return { ok: false, status: 409, code: 'duplicate_key', message: 'key 已存在。' }
    }
  }

  const t = nowIso()
  const draftBody = {
    ...body,
    key,
    status: 'draft',
    version: 1,
    id: randomUUID(),
    createdAt: t,
    updatedAt: t,
    origin: 'user',
  }
  const v = validateBody(draftBody, { partial: false })
  if (!v.ok) return { ok: false, status: 400, code: 'invalid_body', message: v.errors.join('；') }

  const f = v.fields
  const row = rowFromFields({ id: draftBody.id, key, createdAt: t }, { ...f, status: 'draft', version: 1 }, t)
  const doc = await readPersisted()
  doc.user.push(row)
  await writePersisted(doc)
  return { ok: true, candidate: enrichMiningPromptCandidate(row) }
}

export async function updateMiningPromptCandidate(key, body) {
  const k = String(key || '').trim()
  const keyRes = validateMiningPromptCandidateKey(k)
  if (!keyRes.ok) return { ok: false, status: 400, code: 'invalid_key', message: keyRes.message }
  if (body && Object.prototype.hasOwnProperty.call(body, 'status')) {
    return {
      ok: false,
      status: 400,
      code: 'status_immutable_via_put',
      message: '状态请使用 mark-candidate / publish / archive 接口更新，勿在 PUT 中传 status。',
    }
  }

  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该候选。' }

  const prev = doc.user[idx]
  const t = nowIso()
  const next = {
    ...prev,
    ...Object.fromEntries(Object.entries(body || {}).filter(([, val]) => val !== undefined)),
  }
  next.key = k

  const vFull = validateBody(next, { partial: false })
  if (!vFull.ok) return { ok: false, status: 400, code: 'invalid_body', message: vFull.errors.join('；') }
  const f = vFull.fields
  const row = rowFromFields(prev, f, t)
  doc.user[idx] = row
  await writePersisted(doc)
  return { ok: true, candidate: enrichMiningPromptCandidate(row) }
}

export async function deleteMiningPromptCandidate(key) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  const next = doc.user.filter((u) => String(u?.key).trim() !== k)
  if (next.length === doc.user.length) {
    return { ok: false, status: 404, code: 'not_found', message: '未找到该候选。' }
  }
  doc.user = next
  await writePersisted(doc)
  return { ok: true, key: k }
}

export async function duplicateMiningPromptCandidate(fromKey) {
  const k0 = String(fromKey || '').trim()
  const base = await getMiningPromptCandidate(k0)
  if (!base) return { ok: false, status: 404, code: 'not_found', message: '未找到要复制的候选。' }

  const merged = await listMiningPromptCandidates()
  const key = generateUniqueKey(merged)
  const t = nowIso()
  const body = {
    key,
    name: `${base.name}（副本）`,
    description: base.description || '',
    status: 'draft',
    version: 1,
    candidateMiningPromptMarkdown: base.candidateMiningPromptMarkdown || '',
    refinementMarkdown: base.refinementMarkdown || '',
    dimensionsToAdd: base.dimensionsToAdd || [],
    anglesToStrengthen: base.anglesToStrengthen || [],
    questionsToRemove: base.questionsToRemove || [],
    retrievalHints: base.retrievalHints || [],
    sourceRefinementProfileKey: base.sourceRefinementProfileKey,
    sourceRefinementProfileVersion: base.sourceRefinementProfileVersion,
    sourceSmeltPromptProfileKey: base.sourceSmeltPromptProfileKey,
    sourceSmeltPromptProfileVersion: base.sourceSmeltPromptProfileVersion,
    sourceContentDimensionSchemaKey: base.sourceContentDimensionSchemaKey,
    sourceContentDimensionSchemaVersion: base.sourceContentDimensionSchemaVersion,
  }
  return createMiningPromptCandidate(body)
}

export async function markMiningPromptCandidateAsCandidate(key) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该候选。' }
  const prev = doc.user[idx]
  if (prev.status === 'archived') {
    return { ok: false, status: 400, code: 'invalid_status_transition', message: '已归档的候选无法标记为 candidate。' }
  }
  if (prev.status === 'candidate' || prev.status === 'published') {
    return { ok: true, candidate: enrichMiningPromptCandidate({ ...prev }) }
  }
  if (prev.status !== 'draft') {
    return { ok: false, status: 400, code: 'invalid_status_transition', message: '仅 draft 可标记为 candidate。' }
  }
  const t = nowIso()
  const next = { ...prev, status: 'candidate', updatedAt: t }
  doc.user[idx] = next
  await writePersisted(doc)
  return { ok: true, candidate: enrichMiningPromptCandidate(next) }
}

export async function publishMiningPromptCandidate(key) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该候选。' }
  const prev = doc.user[idx]
  if (prev.status === 'published') {
    return { ok: true, candidate: enrichMiningPromptCandidate({ ...prev }) }
  }
  if (prev.status !== 'candidate') {
    return {
      ok: false,
      status: 400,
      code: 'invalid_status_transition',
      message: '仅 candidate 状态可发布为 published（不可从 draft 直发）。',
    }
  }
  const t = nowIso()
  const next = { ...prev, status: 'published', updatedAt: t }
  doc.user[idx] = next
  await writePersisted(doc)
  return { ok: true, candidate: enrichMiningPromptCandidate(next) }
}

export async function archiveMiningPromptCandidate(key) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该候选。' }
  const prev = doc.user[idx]
  if (prev.status === 'archived') {
    return { ok: true, candidate: enrichMiningPromptCandidate({ ...prev }) }
  }
  const t = nowIso()
  const next = { ...prev, status: 'archived', updatedAt: t }
  doc.user[idx] = next
  await writePersisted(doc)
  return { ok: true, candidate: enrichMiningPromptCandidate(next) }
}

/**
 * @param {string} key
 * @param {{ latestBenchmarkRunId: string, latestBenchmarkSummary: object }} patch
 */
export async function patchMiningPromptCandidateBenchmarkFields(key, patch) {
  const k = String(key || '').trim()
  const doc = await readPersisted()
  const idx = doc.user.findIndex((u) => String(u?.key).trim() === k)
  if (idx === -1) return { ok: false, status: 404, code: 'not_found', message: '未找到该候选。' }
  const prev = doc.user[idx]
  const t = nowIso()
  const next = {
    ...prev,
    latestBenchmarkRunId: patch.latestBenchmarkRunId,
    latestBenchmarkSummary: patch.latestBenchmarkSummary,
    updatedAt: t,
  }
  doc.user[idx] = next
  await writePersisted(doc)
  return { ok: true, candidate: enrichMiningPromptCandidate(next) }
}
