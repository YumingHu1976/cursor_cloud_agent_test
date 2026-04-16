import {
  createJob,
  deleteJob,
  getCronStatus,
  getJobRawMdFileContent,
  getRunContent,
  httpStatusFromOpenClawError,
  listJobRawMdFiles,
  listJobs,
  listRuns,
  loadOpenClawAdminConfig,
  runJob,
  updateJob,
  writeJobRawMdFile,
} from './openclawAdminClient.mjs'
import {
  createMiningPresetDraftFromPublishedCandidate,
  createUserMiningPreset,
  deleteOrResetMiningPreset,
  getMergedMiningPreset,
  getResearchPresetForJob,
  listMergedMiningPresets,
  listResearchPresetMeta,
  listValidPresetKeysForErrorMessage,
  updateMiningPreset,
} from './miningPresetsStore.mjs'
import {
  createUserSmeltPromptProfile,
  deleteSmeltPromptProfile,
  duplicateSmeltPromptProfile,
  getMergedSmeltPromptProfile,
  listMergedSmeltPromptProfiles,
  updateSmeltPromptProfile,
} from './smeltPromptProfilesStore.mjs'
import {
  createUserContentDimensionSchema,
  deleteContentDimensionSchema,
  duplicateContentDimensionSchema,
  getMergedContentDimensionSchema,
  listMergedContentDimensionSchemas,
  updateContentDimensionSchema,
} from './contentDimensionSchemasStore.mjs'
import {
  createUserMiningPromptRefinementProfile,
  deleteMiningPromptRefinementProfile,
  duplicateMiningPromptRefinementProfile,
  getMergedMiningPromptRefinementProfile,
  listMergedMiningPromptRefinementProfiles,
  updateMiningPromptRefinementProfile,
} from './miningPromptRefinementProfilesStore.mjs'
import {
  createRawMineArchive,
  findRawMineArchiveByJobRun,
  getRawMineArchiveById,
  listRawMineArchivesMeta,
  listRawMineArchivesByJobId,
  patchRawMineArchiveRawFilePaths,
  upsertRawMineArchive,
  updateRawMineArchive,
} from './rawMineArchivesStore.mjs'
import {
  createLocalResearchJob,
  getLocalResearchJob,
  listLocalResearchJobs,
  patchLocalResearchJob,
  setLocalResearchJobOpenclawJobId,
  removeLocalResearchJob,
  updateLocalResearchJobExecStatus,
} from './researchJobsStore.mjs'
import { triggerResearchJobOnce } from './researchJobRunner.mjs'
import { logExecEvent, newExecTraceId } from './execLog.mjs'
import { constants as FS_CONSTANTS } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getLatestIngestAudit, setLatestIngestAudit } from './ingestAuditStore.mjs'
import { getLatestIngestReceipt, upsertLatestIngestReceipt } from './ingestReceiptStore.mjs'
import { writeRawMineToProjectFolder } from './rawMineWriter.mjs'
import {
  createUserEvaluationBenchmarkSet,
  deleteEvaluationBenchmarkSet,
  duplicateEvaluationBenchmarkSet,
  getMergedEvaluationBenchmarkSet,
  listMergedEvaluationBenchmarkSets,
  updateEvaluationBenchmarkSet,
} from './evaluationBenchmarkSetsStore.mjs'
import {
  archiveMiningPromptCandidate,
  createMiningPromptCandidate,
  deleteMiningPromptCandidate,
  duplicateMiningPromptCandidate,
  getMiningPromptCandidate,
  listMiningPromptCandidates,
  markMiningPromptCandidateAsCandidate,
  patchMiningPromptCandidateBenchmarkFields,
  publishMiningPromptCandidate,
  updateMiningPromptCandidate,
} from './miningPromptCandidatesStore.mjs'
import {
  appendMiningPromptBenchmarkRun,
  getMiningPromptBenchmarkRun,
  listMiningPromptBenchmarkRuns,
} from './miningPromptBenchmarkRunsStore.mjs'
import { executeMiningPromptBenchmark } from './miningPromptBenchmarkProtocol.mjs'
import { runMinimalSmeltProtocol } from './minimalSmeltProtocol.mjs'
import { runMiningPromptRefinementProtocol } from './miningPromptRefinementProtocol.mjs'
import { buildSmeltInputPackage } from './smeltInputPackage.mjs'
import {
  createCorpusSource,
  deleteCorpusSource,
  duplicateCorpusSource,
  getCorpusSource,
  listCorpusSources,
  updateCorpusSource,
} from './corpusSourcesStore.mjs'
import { queryCorpusSource, readCorpusFilesForSmelt } from './corpusSourceQuery.mjs'
import {
  appendSmeltExecutionHistory,
  listSmeltExecutionsByJob,
} from './smeltExecutionsHistoryStore.mjs'
import { buildRefinementResponseSourceRefs } from './normalizeResearchAssetIdentity.mjs'
import { normalizeResearchSaveDir, slugifyResearchSaveDirFromName } from './researchSaveDir.mjs'
import { buildRawMineRemoteMarkdownFilename } from './rawMineRemoteMdFilename.mjs'

function pickJobSaveDirFromUpstream(j) {
  if (!j || typeof j !== 'object') return ''
  const top = String(j.saveDir || j.save_dir || j.savedir || '').trim()
  if (top) return top.toLowerCase()
  const md = j.metadata && typeof j.metadata === 'object' ? j.metadata : null
  if (md) {
    const a = typeof md.saveDir === 'string' ? String(md.saveDir).trim() : ''
    if (a) return a.toLowerCase()
    const b = typeof md.save_dir === 'string' ? String(md.save_dir).trim() : ''
    if (b) return b.toLowerCase()
  }
  const meta = j.meta && typeof j.meta === 'object' ? j.meta : null
  if (meta) {
    const a = typeof meta.saveDir === 'string' ? String(meta.saveDir).trim() : ''
    if (a) return a.toLowerCase()
    const b = typeof meta.save_dir === 'string' ? String(meta.save_dir).trim() : ''
    if (b) return b.toLowerCase()
  }
  return ''
}

function ok(res, data) {
  return res.json({ ok: true, data })
}

function bad(res, status, code, message, details) {
  return res.status(status).json({
    ok: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  })
}

function normalizeScheduleType(x) {
  const s = String(x || '').trim()
  return s === 'every' ? 'every' : s === 'at' ? 'at' : 'cron'
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SERVER_DATA_DIR = path.join(__dirname, 'data')

function readBearerToken(req) {
  const h = req?.headers?.authorization
  if (typeof h !== 'string') return ''
  const m = /^Bearer\s+(.+)\s*$/i.exec(h)
  return m ? String(m[1] || '').trim() : ''
}

/**
 * 本地原矿兼容目录（与 migrate-local-raw-to-primary 一致）。
 * 真源：research_projects/<saveDir>/raw；历史可能仍在 jobs/<jobId>/raw 等子目录。
 */
function buildLocalRawFolderStrategies(saveDir, jobId, openclawJobId) {
  const flatRaw = path.join('research_projects', saveDir, 'raw')
  const legacyJob = path.join('research_projects', saveDir, 'jobs', jobId, 'raw')
  const ocid = String(openclawJobId || '').trim()
  const strategies = [
    { key: 'primary_saveDir_raw', rel: flatRaw },
    { key: 'legacy_jobs_jobId_raw', rel: legacyJob },
  ]
  if (ocid && ocid !== jobId) {
    strategies.push({
      key: 'legacy_jobs_openclawJobId_raw',
      rel: path.join('research_projects', saveDir, 'jobs', ocid, 'raw'),
    })
  }
  return strategies
}

async function resolveLocalRawMdAbsFile(p) {
  const serverDataDir = String(p?.serverDataDir || '')
  const saveDir = String(p?.saveDir || '').trim()
  const jobId = String(p?.jobId || '').trim()
  const fileId = String(p?.fileId || '').trim()
  if (!serverDataDir || !saveDir || !jobId || !fileId) return null
  const strategies = buildLocalRawFolderStrategies(saveDir, jobId, p?.openclawJobId)
  for (const s of strategies) {
    const absDir = path.join(serverDataDir, s.rel)
    const absFile = path.join(absDir, fileId)
    const resolvedDir = path.resolve(absDir)
    const resolvedFile = path.resolve(absFile)
    if (!resolvedFile.startsWith(resolvedDir + path.sep) && resolvedFile !== resolvedDir) continue
    try {
      const st = await fs.stat(resolvedFile)
      if (st.isFile()) {
        return {
          absFile: resolvedFile,
          strategy: s.key,
          sourceFolderPath: s.rel.replace(/\\/g, '/'),
        }
      }
    } catch {
      /* try next */
    }
  }
  return null
}

// NOTE: 原矿唯一落点已收口到 rawMineWriter.mjs（writeRawMineToProjectFolder）

const SMELT_DRAFT_MAX_FILES = 20

/**
 * 远端原矿 + 语料文件联合条数上限（smelt-drafts / smelt-executions 共用）。
 * @returns {{ ok: true } | { ok: false, status: number, code: string, message: string, details?: object }}
 */
function assertSmeltCombinedSelectionLimit(remoteCount, corpusCount) {
  const sum = Number(remoteCount) + Number(corpusCount)
  if (sum > SMELT_DRAFT_MAX_FILES) {
    return {
      ok: false,
      status: 400,
      code: 'smelt_input_combined_limit_exceeded',
      message: `远端原矿与语料文件合计最多 ${SMELT_DRAFT_MAX_FILES} 条，当前为 ${sum} 条。`,
      details: {
        remoteCount: Number(remoteCount) || 0,
        corpusCount: Number(corpusCount) || 0,
        max: SMELT_DRAFT_MAX_FILES,
      },
    }
  }
  return { ok: true }
}

/**
 * 熔矿输入：远端 selectedFileIds + 可选语料 selectedCorpus。
 * @returns {{ ok: true, fileIds: string[], corpusSourceKey: string, corpusRelativePaths: string[] } | { ok: false, status: number, code: string, message: string }}
 */
function normalizeSmeltDraftInputs(body) {
  const b = body && typeof body === 'object' ? body : {}
  const rawIds = b.selectedFileIds
  const fileOut = []
  if (rawIds === undefined) {
    /* 允许缺省，视为仅语料 */
  } else if (!Array.isArray(rawIds)) {
    return { ok: false, status: 400, code: 'invalid_body', message: 'selectedFileIds 须为数组（可为空）。' }
  } else {
    const seen = new Set()
    for (let i = 0; i < rawIds.length; i++) {
      const x = rawIds[i]
      if (typeof x !== 'string') {
        return {
          ok: false,
          status: 400,
          code: 'invalid_body',
          message: `selectedFileIds[${i}] 须为字符串。`,
        }
      }
      const t = x.trim()
      if (!t) {
        return {
          ok: false,
          status: 400,
          code: 'invalid_body',
          message: `selectedFileIds[${i}] 不能为空或仅空白。`,
        }
      }
      if (seen.has(t)) continue
      seen.add(t)
      fileOut.push(t)
    }
  }

  const corp = b.selectedCorpus && typeof b.selectedCorpus === 'object' ? b.selectedCorpus : null
  const corpusSourceKey = corp ? String(corp.corpusSourceKey || '').trim() : ''
  const corpusPaths = []
  if (corp) {
    const rp = corp.relativePaths
    if (!Array.isArray(rp)) {
      return { ok: false, status: 400, code: 'invalid_body', message: 'selectedCorpus.relativePaths 须为数组。' }
    }
    const pseen = new Set()
    for (let i = 0; i < rp.length; i++) {
      const x = rp[i]
      if (typeof x !== 'string') {
        return {
          ok: false,
          status: 400,
          code: 'invalid_body',
          message: `selectedCorpus.relativePaths[${i}] 须为字符串。`,
        }
      }
      const t = x.trim().replace(/\\/g, '/')
      if (!t || t.includes('..')) {
        return {
          ok: false,
          status: 400,
          code: 'invalid_body',
          message: `selectedCorpus.relativePaths[${i}] 非法路径。`,
        }
      }
      if (pseen.has(t)) continue
      pseen.add(t)
      corpusPaths.push(t)
    }
  }

  if (fileOut.length === 0 && corpusPaths.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_body',
      message: '请至少选择远端原矿文件，或选择语料来源下的文件。',
    }
  }
  if (corpusPaths.length > 0 && !corpusSourceKey) {
    return { ok: false, status: 400, code: 'invalid_body', message: '选择语料文件时须提供 selectedCorpus.corpusSourceKey。' }
  }
  const lim = assertSmeltCombinedSelectionLimit(fileOut.length, corpusPaths.length)
  if (!lim.ok) {
    return {
      ok: false,
      status: lim.status,
      code: lim.code,
      message: lim.message,
      ...(lim.details ? { details: lim.details } : {}),
    }
  }
  return { ok: true, fileIds: fileOut, corpusSourceKey, corpusRelativePaths: corpusPaths }
}

/** 读取语料正文；成功时附带 sourceName 供结果回溯。 */
async function buildCorpusPartForSmelt(corpusSourceKey, relativePaths) {
  const src = await getCorpusSource(corpusSourceKey)
  if (!src) {
    return { ok: false, status: 404, code: 'unknown_corpus_source', message: `未找到语料来源：${corpusSourceKey}` }
  }
  if (src.status !== 'published') {
    return { ok: false, status: 400, code: 'corpus_source_not_published', message: '仅已发布的语料来源可用于熔炼输入。' }
  }
  const read = await readCorpusFilesForSmelt(src, relativePaths)
  if (!read.ok) return read
  const sourceName = String(src.name || '').trim() || undefined
  return { ok: true, sourceKey: read.sourceKey, files: read.files, sourceName }
}

/**
 * OpenClaw Admin API：run 可能立即返回 accepted/upstream，不保证带 runId。
 * 触发成功：accepted === true 或 upstream.ok === true（或 success 且未显式拒绝）。
 */
function normalizeRunTriggerBody(upstream) {
  const u = upstream && typeof upstream === 'object' ? upstream : {}
  const accepted = u.accepted === true
  const upstreamOk = u.upstream && typeof u.upstream === 'object' && u.upstream.ok === true
  const triggered = accepted || upstreamOk

  const runId = String(u.runId || u.run_id || u.run?.id || '').trim()

  return { triggered, accepted, upstreamOk, runId, upstream: u }
}

function pickRunIdFromAdminRunRow(r) {
  const row = r && typeof r === 'object' ? r : {}
  const nested =
    row.run && typeof row.run === 'object' && !Array.isArray(row.run) ? row.run : null
  const candidates = [
    row.id,
    row.runId,
    row.run_id,
    row.executionId,
    row.execution_id,
    row.executionID,
    row.sessionId,
    row.session_id,
    nested?.id,
    nested?.runId,
    nested?.run_id,
    row.taskId,
    row.task_id,
  ]
  for (const v of candidates) {
    if (typeof v === 'string') {
      const t = v.trim()
      if (t) return t
    }
    if (typeof v === 'number' && Number.isFinite(v)) {
      const t = String(v).trim()
      if (t) return t
    }
  }
  return ''
}

function normalizeRunRowStatus(r) {
  const row = r && typeof r === 'object' ? r : {}
  return String(row.status ?? row.state ?? '').trim().toLowerCase()
}

function runRowLooksSuccessful(r) {
  const st = normalizeRunRowStatus(r)
  if (!st) return false
  if (st === 'ok' || st === 'success' || st === 'succeeded' || st === 'done' || st === 'completed') return true
  if (st === 'failed' || st === 'error' || st === 'canceled' || st === 'cancelled') return false
  const row = r && typeof r === 'object' ? r : {}
  const finishedAt = typeof row.finishedAt === 'string' ? row.finishedAt : typeof row.finished_at === 'string' ? row.finished_at : ''
  if (finishedAt && (st === '' || st === 'unknown')) return true
  return false
}

function sanitizeRunIdForFilename(runId) {
  const id = String(runId || '').trim()
  if (!id) return ''
  return id.replace(/[^a-zA-Z0-9._-]+/g, '_')
}

export function registerResearchRoutes(app) {
  const adminCfg = loadOpenClawAdminConfig(process.env)
  async function resolveOpenclawJobIdOrNull(localJobId) {
    const local = await getLocalResearchJob(localJobId)
    if (!local) return { ok: false, status: 404, code: 'not_found', message: '任务不存在。' }
    const ocid0 = String(local.openclawJobId || '').trim()
    const ocid = /^job-\d+/i.test(ocid0) ? '' : ocid0
    if (!ocid) {
      return { ok: true, localJob: local, openclawJobId: '', needsProvision: true }
    }
    return { ok: true, localJob: local, openclawJobId: ocid, needsProvision: false }
  }

  app.get('/api/research/presets', async (_req, res) => {
    try {
      const items = await listResearchPresetMeta()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_presets_error', msg)
    }
  })

  app.get('/api/research/mining-presets', async (_req, res) => {
    try {
      const items = await listMergedMiningPresets()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_presets_list_error', msg)
    }
  })

  app.get('/api/research/mining-presets/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getMergedMiningPreset(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该 MiningPreset。')
      return ok(res, { preset: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_presets_get_error', msg)
    }
  })

  app.post('/api/research/mining-presets', async (req, res) => {
    try {
      const r = await createUserMiningPreset(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { preset: r.preset })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_presets_create_error', msg)
    }
  })

  app.put('/api/research/mining-presets/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateMiningPreset(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { preset: r.preset })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_presets_update_error', msg)
    }
  })

  app.delete('/api/research/mining-presets/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteOrResetMiningPreset(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { mode: r.mode, key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_presets_delete_error', msg)
    }
  })

  app.get('/api/research/smelt-prompt-profiles', async (_req, res) => {
    try {
      const items = await listMergedSmeltPromptProfiles()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_prompt_profiles_list_error', msg)
    }
  })

  app.get('/api/research/smelt-prompt-profiles/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getMergedSmeltPromptProfile(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该熔炼 Prompt 配方。')
      return ok(res, { profile: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_prompt_profiles_get_error', msg)
    }
  })

  app.post('/api/research/smelt-prompt-profiles', async (req, res) => {
    try {
      const r = await createUserSmeltPromptProfile(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { profile: r.profile })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_prompt_profiles_create_error', msg)
    }
  })

  app.put('/api/research/smelt-prompt-profiles/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateSmeltPromptProfile(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { profile: r.profile })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_prompt_profiles_update_error', msg)
    }
  })

  app.delete('/api/research/smelt-prompt-profiles/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteSmeltPromptProfile(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_prompt_profiles_delete_error', msg)
    }
  })

  app.post('/api/research/smelt-prompt-profiles/:key/duplicate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await duplicateSmeltPromptProfile(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { profile: r.profile })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_prompt_profiles_duplicate_error', msg)
    }
  })

  app.get('/api/research/content-dimension-schemas', async (_req, res) => {
    try {
      const items = await listMergedContentDimensionSchemas()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'content_dimension_schemas_list_error', msg)
    }
  })

  app.get('/api/research/content-dimension-schemas/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getMergedContentDimensionSchema(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该内容维度 schema。')
      return ok(res, { schema: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'content_dimension_schemas_get_error', msg)
    }
  })

  app.post('/api/research/content-dimension-schemas', async (req, res) => {
    try {
      const r = await createUserContentDimensionSchema(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { schema: r.schema })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'content_dimension_schemas_create_error', msg)
    }
  })

  app.put('/api/research/content-dimension-schemas/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateContentDimensionSchema(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { schema: r.schema })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'content_dimension_schemas_update_error', msg)
    }
  })

  app.delete('/api/research/content-dimension-schemas/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteContentDimensionSchema(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'content_dimension_schemas_delete_error', msg)
    }
  })

  app.post('/api/research/content-dimension-schemas/:key/duplicate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await duplicateContentDimensionSchema(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { schema: r.schema })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'content_dimension_schemas_duplicate_error', msg)
    }
  })

  app.get('/api/research/mining-prompt-refinement-profiles', async (_req, res) => {
    try {
      const items = await listMergedMiningPromptRefinementProfiles()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinement_profiles_list_error', msg)
    }
  })

  app.get('/api/research/mining-prompt-refinement-profiles/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getMergedMiningPromptRefinementProfile(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该挖矿 Prompt 反推工艺。')
      return ok(res, { profile: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinement_profiles_get_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-refinement-profiles', async (req, res) => {
    try {
      const r = await createUserMiningPromptRefinementProfile(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { profile: r.profile })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinement_profiles_create_error', msg)
    }
  })

  app.put('/api/research/mining-prompt-refinement-profiles/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateMiningPromptRefinementProfile(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { profile: r.profile })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinement_profiles_update_error', msg)
    }
  })

  app.delete('/api/research/mining-prompt-refinement-profiles/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteMiningPromptRefinementProfile(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinement_profiles_delete_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-refinement-profiles/:key/duplicate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await duplicateMiningPromptRefinementProfile(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { profile: r.profile })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinement_profiles_duplicate_error', msg)
    }
  })

  /**
   * 熔炼结果 + 当前 MiningPreset 旧 prompt → 候选挖矿 Prompt 反推（显式一步，不写回 MiningPreset）。
   * POST body: { refinementProfileKey, currentMiningPresetKey, smeltExecution, jobId? }
   * 旧版 prompt 以服务端根据 currentMiningPresetKey 读取的 MiningPreset.prompt 为准。
   */
  app.post('/api/research/mining-prompt-refinements', async (req, res) => {
    try {
      const refinementProfileKey = String(req.body?.refinementProfileKey || '').trim()
      if (!refinementProfileKey) {
        return bad(res, 400, 'invalid_body', 'refinementProfileKey 不能为空。')
      }
      const currentMiningPresetKey = String(req.body?.currentMiningPresetKey || '').trim()
      if (!currentMiningPresetKey) {
        return bad(res, 400, 'invalid_body', 'currentMiningPresetKey 不能为空（须指定作为进化基线的 MiningPreset）。')
      }
      const smeltExecution = req.body?.smeltExecution
      if (!smeltExecution || typeof smeltExecution !== 'object' || Array.isArray(smeltExecution)) {
        return bad(res, 400, 'invalid_body', 'smeltExecution 须为对象（一次 smelt 执行结果）。')
      }

      const profile = await getMergedMiningPromptRefinementProfile(refinementProfileKey)
      if (!profile) {
        return bad(res, 404, 'unknown_refinement_profile', `未找到反推工艺：${refinementProfileKey}`)
      }
      if (profile.status !== 'published') {
        return bad(res, 400, 'refinement_profile_not_published', '该反推工艺为草稿，请先发布或换用已发布工艺。')
      }

      const baselinePreset = await getMergedMiningPreset(currentMiningPresetKey)
      if (!baselinePreset) {
        return bad(res, 404, 'unknown_mining_preset', `未找到 MiningPreset：${currentMiningPresetKey}`)
      }
      const currentMiningPromptMarkdown = String(baselinePreset.prompt || '').trim()
      if (!currentMiningPromptMarkdown) {
        return bad(
          res,
          400,
          'empty_baseline_prompt',
          '该 MiningPreset 的 prompt 为空，无法作为反推基线；请先在挖矿模板库补全 prompt。',
        )
      }

      let contentDimensionSchemaJson = '{}'
      try {
        const se = smeltExecution
        if (se?.contentDimensionSchemaSnapshot && typeof se.contentDimensionSchemaSnapshot === 'object') {
          contentDimensionSchemaJson = JSON.stringify(se.contentDimensionSchemaSnapshot)
        } else {
          contentDimensionSchemaJson = JSON.stringify({
            key: se?.contentDimensionSchemaKey,
            name: se?.contentDimensionSchemaName,
            version: se?.contentDimensionSchemaVersion,
          })
        }
      } catch {
        contentDimensionSchemaJson = '{}'
      }

      const jobId = String(req.body?.jobId || '').trim()
      const exec = await runMiningPromptRefinementProtocol({
        profile,
        smeltExecution,
        jobId: jobId || undefined,
        currentMiningPresetKey,
        currentMiningPromptMarkdown,
        contentDimensionSchemaJson,
      })
      if (!exec.ok) {
        return bad(res, exec.status, exec.code, exec.message, exec.details)
      }

      const se = smeltExecution
      const srcSmeltKey = typeof se.smeltPromptProfileKey === 'string' ? se.smeltPromptProfileKey.trim() : undefined
      const srcSmeltVer =
        typeof se.smeltPromptProfileVersion === 'number' && Number.isFinite(se.smeltPromptProfileVersion)
          ? se.smeltPromptProfileVersion
          : undefined
      const srcCdsKey =
        typeof se.contentDimensionSchemaKey === 'string' ? se.contentDimensionSchemaKey.trim() : undefined
      const srcCdsVer =
        typeof se.contentDimensionSchemaVersion === 'number' && Number.isFinite(se.contentDimensionSchemaVersion)
          ? se.contentDimensionSchemaVersion
          : undefined

      const sourceRefs = buildRefinementResponseSourceRefs(
        profile,
        baselinePreset,
        smeltExecution,
        currentMiningPresetKey,
      )
      return ok(res, {
        ...exec.data,
        refinementProfileKey: profile.key,
        refinementProfileName: profile.name,
        refinementProfileVersion: profile.version,
        sourceMiningPresetKey: currentMiningPresetKey,
        sourceMiningPresetName: String(baselinePreset.name || '').trim() || undefined,
        ...(sourceRefs.length ? { sourceRefs } : {}),
        ...(srcSmeltKey ? { sourceSmeltPromptProfileKey: srcSmeltKey } : {}),
        ...(srcSmeltVer !== undefined ? { sourceSmeltPromptProfileVersion: srcSmeltVer } : {}),
        ...(srcCdsKey ? { sourceContentDimensionSchemaKey: srcCdsKey } : {}),
        ...(srcCdsVer !== undefined ? { sourceContentDimensionSchemaVersion: srcCdsVer } : {}),
        message:
          '已基于当前 MiningPreset 旧 prompt + 本次熔炼结果生成候选反推（不会自动替换 MiningPreset）',
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_refinements_error', msg)
    }
  })

  app.get('/api/research/evaluation-benchmark-sets', async (_req, res) => {
    try {
      const items = await listMergedEvaluationBenchmarkSets()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'evaluation_benchmark_sets_list_error', msg)
    }
  })

  app.get('/api/research/evaluation-benchmark-sets/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getMergedEvaluationBenchmarkSet(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该评测基准集。')
      return ok(res, { benchmarkSet: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'evaluation_benchmark_sets_get_error', msg)
    }
  })

  app.post('/api/research/evaluation-benchmark-sets', async (req, res) => {
    try {
      const r = await createUserEvaluationBenchmarkSet(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { benchmarkSet: r.benchmarkSet })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'evaluation_benchmark_sets_create_error', msg)
    }
  })

  app.put('/api/research/evaluation-benchmark-sets/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateEvaluationBenchmarkSet(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { benchmarkSet: r.benchmarkSet })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'evaluation_benchmark_sets_update_error', msg)
    }
  })

  app.delete('/api/research/evaluation-benchmark-sets/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteEvaluationBenchmarkSet(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'evaluation_benchmark_sets_delete_error', msg)
    }
  })

  app.post('/api/research/evaluation-benchmark-sets/:key/duplicate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await duplicateEvaluationBenchmarkSet(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { benchmarkSet: r.benchmarkSet })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'evaluation_benchmark_sets_duplicate_error', msg)
    }
  })

  app.get('/api/research/mining-prompt-candidates', async (_req, res) => {
    try {
      const items = await listMiningPromptCandidates()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_list_error', msg)
    }
  })

  app.get('/api/research/mining-prompt-candidates/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getMiningPromptCandidate(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该挖矿 Prompt 候选。')
      return ok(res, { candidate: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_get_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-candidates', async (req, res) => {
    try {
      const r = await createMiningPromptCandidate(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { candidate: r.candidate })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_create_error', msg)
    }
  })

  app.put('/api/research/mining-prompt-candidates/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateMiningPromptCandidate(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { candidate: r.candidate })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_update_error', msg)
    }
  })

  app.delete('/api/research/mining-prompt-candidates/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteMiningPromptCandidate(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_delete_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-candidates/:key/duplicate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await duplicateMiningPromptCandidate(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { candidate: r.candidate })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_duplicate_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-candidates/:key/mark-candidate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await markMiningPromptCandidateAsCandidate(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { candidate: r.candidate })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_mark_candidate_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-candidates/:key/publish', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await publishMiningPromptCandidate(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { candidate: r.candidate })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_publish_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-candidates/:key/archive', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await archiveMiningPromptCandidate(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { candidate: r.candidate })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_candidates_archive_error', msg)
    }
  })

  /**
   * 已发布候选 → 新建 MiningPreset 自建记录（enabled=false，不自动替换/启用任何模板）。
   * POST body: { baseMiningPresetKey?: string }
   */
  app.post('/api/research/mining-prompt-candidates/:key/create-mining-preset-draft', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const baseMiningPresetKey =
        typeof req.body?.baseMiningPresetKey === 'string' ? req.body.baseMiningPresetKey.trim() : ''
      const r = await createMiningPresetDraftFromPublishedCandidate(key, {
        ...(baseMiningPresetKey ? { baseMiningPresetKey } : {}),
      })
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      const p = r.preset
      return ok(res, {
        message:
          '已生成 MiningPreset 草案（enabled=false，不会自动替换当前已启用的挖矿工艺；请到挖矿模板库审阅后再手动启用）。',
        createdMiningPreset: {
          key: p.key,
          name: p.name,
          enabled: p.enabled === true,
          status: 'draft',
        },
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_preset_from_candidate_error', msg)
    }
  })

  app.get('/api/research/mining-prompt-benchmark-runs', async (req, res) => {
    try {
      const candidateKey = String(req.query?.candidateKey || '').trim()
      const items = await listMiningPromptBenchmarkRuns({ candidateKey })
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_benchmark_runs_list_error', msg)
    }
  })

  app.get('/api/research/mining-prompt-benchmark-runs/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const row = await getMiningPromptBenchmarkRun(id)
      if (!row) return bad(res, 404, 'not_found', '未找到该 benchmark 运行记录。')
      return ok(res, { run: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_benchmark_runs_get_error', msg)
    }
  })

  app.post('/api/research/mining-prompt-benchmark-runs', async (req, res) => {
    try {
      const candidateKey = String(req.body?.candidateKey || '').trim()
      const benchmarkSetKey = String(req.body?.benchmarkSetKey || '').trim()
      if (!candidateKey || !benchmarkSetKey) {
        return bad(res, 400, 'invalid_body', 'candidateKey 与 benchmarkSetKey 不能为空。')
      }
      const candidate = await getMiningPromptCandidate(candidateKey)
      if (!candidate) return bad(res, 404, 'not_found', '未找到该挖矿 Prompt 候选。')
      if (candidate.status === 'archived') {
        return bad(res, 400, 'candidate_archived', '已归档候选无法运行 benchmark。')
      }
      const benchmarkSet = await getMergedEvaluationBenchmarkSet(benchmarkSetKey)
      if (!benchmarkSet) return bad(res, 404, 'not_found', '未找到该评测基准集。')
      if (benchmarkSet.status !== 'published') {
        return bad(res, 400, 'benchmark_not_published', '仅可对已发布的评测基准集运行 benchmark。')
      }

      const exec = await executeMiningPromptBenchmark({ candidate, benchmarkSet })
      if (!exec.ok) return bad(res, exec.status, exec.code, exec.message, exec.details)

      const { run, passedSampleCount, sampleCount } = exec
      await appendMiningPromptBenchmarkRun(run)
      const summary = {
        benchmarkSetKey: run.benchmarkSetKey,
        sampleCount,
        passedSampleCount,
        ...(run.averageScore !== undefined ? { averageScore: run.averageScore } : {}),
        recommendation: run.recommendation,
      }
      await patchMiningPromptCandidateBenchmarkFields(candidateKey, {
        latestBenchmarkRunId: run.id,
        latestBenchmarkSummary: summary,
      })
      const updated = await getMiningPromptCandidate(candidateKey)
      return ok(res, { run, candidate: updated })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'mining_prompt_benchmark_runs_create_error', msg)
    }
  })

  app.get('/api/research/jobs', async (req, res) => {
    try {
      const items = await listLocalResearchJobs()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_list_error', msg)
    }
  })

  app.get('/api/research/jobs/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      if (!id) return bad(res, 400, 'invalid_params', 'id 不能为空。')
      const job = await getLocalResearchJob(id)
      if (!job) return bad(res, 404, 'not_found', '任务不存在。')
      return ok(res, { job })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_get_error', msg)
    }
  })

  /**
   * OpenClaw push：任务完成后将最终 markdown 主动推送到 Story Forge（本服务）。
   * - Story Forge 根据 jobId 回查任务 saveDir，落盘到 research_projects/<saveDir>/raw/
   * - 同时 upsert RawMineArchive 记录，保证“真身文件”与“档案记录”一致
   */
  app.post('/api/research/jobs/:jobId/ingest-raw-mine', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) return bad(res, 400, 'invalid_params', 'jobId 不能为空。')

      const b0 = req.body && typeof req.body === 'object' ? req.body : {}
      const headerTraceId0 = String(req.headers['x-trace-id'] || '').trim()
      const bodyTraceId0 = String(b0.traceId || b0.execTraceId || '').trim()
      const traceId0 = bodyTraceId0 || headerTraceId0 || newExecTraceId('ingest')
      const source0 = String(b0.source || 'openclaw_push').trim() || 'openclaw_push'
      const runId0 = String(b0.runId || '').trim()
      const presetKey0 = String(b0.presetKey || '').trim()
      const content0 = String(b0.content ?? '')

      // receipt：只要请求到达就记录（即使后续失败也要留下痕迹）
      await upsertLatestIngestReceipt(jobId, {
        traceId: traceId0,
        receivedAt: new Date().toISOString(),
        source: source0,
        runId: runId0,
        presetKey: presetKey0,
        contentLength: content0.length,
        status: 'received',
        phase: 'request_received',
        errorCode: '',
        errorMessage: '',
      })

      const ingestToken = String(process.env.STORYFORGE_INGEST_TOKEN || '').trim()
      if (ingestToken) {
        const tok = readBearerToken(req)
        if (!tok) {
          await upsertLatestIngestReceipt(jobId, {
            status: 'failed',
            phase: 'request_received',
            errorCode: 'missing_token',
            errorMessage: '缺少 Bearer token。',
          })
          return bad(res, 401, 'missing_token', '缺少 Bearer token。')
        }
        if (tok !== ingestToken) {
          await upsertLatestIngestReceipt(jobId, {
            status: 'failed',
            phase: 'request_received',
            errorCode: 'invalid_token',
            errorMessage: 'token 无效。',
          })
          return bad(res, 403, 'invalid_token', 'token 无效。')
        }
      }

      const b = b0
      const runId = String(b.runId || '').trim()
      const title = typeof b.title === 'string' ? b.title.trim() : ''
      const presetKey = String(b.presetKey || '').trim()
      const content = String(b.content ?? '')
      const source = source0
      const pushedAt = b.pushedAt !== undefined ? Number(b.pushedAt) : undefined
      const traceId = traceId0

      if (!runId) {
        await upsertLatestIngestReceipt(jobId, {
          status: 'failed',
          phase: 'request_received',
          errorCode: 'invalid_body',
          errorMessage: 'runId 不能为空。',
        })
        return bad(res, 400, 'invalid_body', 'runId 不能为空。')
      }
      if (!presetKey) {
        await upsertLatestIngestReceipt(jobId, {
          status: 'failed',
          phase: 'request_received',
          errorCode: 'invalid_body',
          errorMessage: 'presetKey 不能为空。',
        })
        return bad(res, 400, 'invalid_body', 'presetKey 不能为空。')
      }
      if (!content.trim()) {
        await upsertLatestIngestReceipt(jobId, {
          status: 'failed',
          phase: 'request_received',
          errorCode: 'invalid_body',
          errorMessage: 'content 不能为空。',
        })
        return bad(res, 400, 'invalid_body', 'content 不能为空。')
      }

      await upsertLatestIngestReceipt(jobId, { status: 'processing', phase: 'local_job_lookup' })
      // 根据 jobId 回查 saveDir（不信任外部传入目录）
      const localJob = await getLocalResearchJob(jobId)
      if (!localJob) {
        await upsertLatestIngestReceipt(jobId, {
          status: 'failed',
          phase: 'local_job_lookup',
          errorCode: 'local_job_not_found',
          errorMessage: '未找到该 jobId 对应的任务。',
        })
        return bad(res, 404, 'not_found', '未找到该 jobId 对应的任务。')
      }
      const saveDir = String(localJob.saveDir || '').trim()
      if (!saveDir) {
        await upsertLatestIngestReceipt(jobId, {
          status: 'failed',
          phase: 'local_job_lookup',
          errorCode: 'save_dir_missing',
          errorMessage: '该任务未返回 saveDir，无法按项目目录落盘。',
        })
        return bad(res, 400, 'missing_save_dir', '该任务未返回 saveDir，无法按项目目录落盘。')
      }

      await upsertLatestIngestReceipt(jobId, {
        saveDirAtProcess: saveDir,
        openclawJobId: String(localJob.openclawJobId || '').trim() || '',
      })

      logExecEvent('info', 'research.ingest.received', {
        traceId,
        triggerSource: source,
        status: 'received',
        jobId,
        openclawJobId: localJob.openclawJobId || '',
        runId,
        presetKey,
        saveDir,
        scheduleType: localJob.scheduleType,
        scheduleValue: localJob.scheduleValue,
        timezone: localJob.timezone,
        contentLength: content.length,
      })

      await upsertLatestIngestReceipt(jobId, { status: 'processing', phase: 'build_target_path' })
      await upsertLatestIngestReceipt(jobId, { status: 'processing', phase: 'write_file' })
      const wr = await writeRawMineToProjectFolder({
        serverDataDir: SERVER_DATA_DIR,
        jobId,
        saveDir,
        jobName: String(localJob.name || '').trim(),
        runId,
        presetKey,
        title,
        rawMarkdown: content,
        source,
        pushedAtMs: pushedAt,
      })
      if (!wr.ok) {
        await upsertLatestIngestReceipt(jobId, {
          status: 'failed',
          phase: 'write_file',
          errorCode: wr.code,
          errorMessage: wr.message,
        })
        return bad(res, 400, wr.code, wr.message)
      }
      await upsertLatestIngestReceipt(jobId, {
        relativeFilePath: wr.relFile,
        absoluteFilePath: wr.absFile,
      })
      const writeSucceededAt = new Date().toISOString()

      // 与注释一致：ingest 成功时 upsert 原矿档案（供 /runs/:runId/content 与「原矿档案库」按 jobId+runId 命中正文）。
      // 此前仅落盘 .md 未写档案，导致新标签详情页只能打 OpenClaw /content（易 404）。
      let archiveUpsertOk = false
      let archiveIdForAudit = ''
      try {
        const ur = await upsertRawMineArchive({
          jobId,
          runId,
          presetKey,
          rawMarkdown: content,
          title,
          source,
          rawFilePath: wr.relFile,
          traceId,
        })
        archiveUpsertOk = Boolean(ur?.ok)
        if (ur?.ok && ur.archive && typeof ur.archive.id === 'string') {
          archiveIdForAudit = String(ur.archive.id).trim()
        }
        if (!ur?.ok) {
          logExecEvent('warn', 'research.ingest.archive_upsert_failed', {
            traceId,
            jobId,
            runId,
            code: ur?.code,
            message: ur?.message,
          })
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        logExecEvent('warn', 'research.ingest.archive_upsert_failed', {
          traceId,
          jobId,
          runId,
          errorMessage: msg,
        })
      }

      await setLatestIngestAudit(jobId, {
        traceId,
        triggerSource: source,
        jobId,
        saveDir,
        openclawJobId: String(localJob.openclawJobId || '').trim() || '',
        presetKey,
        runId,
        filename: wr.filename,
        relativeFilePath: wr.relFile,
        absoluteFilePath: wr.absFile,
        serverDataDir: SERVER_DATA_DIR,
        cwd: process.cwd(),
        dirname: __dirname,
        writeSucceededAt,
        archiveUpdated: archiveUpsertOk,
        archiveRawFilePath: wr.relFile,
        contentLength: content.length,
      })

      // 异步执行模型：以“成功回调 + 落盘成功”为 succeeded 的唯一判定
      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: 'succeeded',
        execTraceId: traceId,
        execRunId: runId,
        execFinishedAt: new Date().toISOString(),
        execErrorCode: '',
        execErrorMessage: '',
        execRawFilePath: wr.relFile,
      })

      logExecEvent('info', 'research.ingest.file_written', {
        traceId,
        triggerSource: source,
        status: 'ok',
        jobId,
        runId,
        presetKey,
        saveDir,
        filename: wr.filename,
        rawFilePath: wr.relFile,
        contentLength: content.length,
      })

      await upsertLatestIngestReceipt(jobId, {
        status: 'succeeded',
        phase: 'done',
        errorCode: '',
        errorMessage: '',
        writeSucceededAt,
        archiveRawFilePath: wr.relFile,
        archiveId: archiveIdForAudit,
        archiveMode: archiveUpsertOk ? 'upserted' : '',
      })

      // 仅返回相对路径；不暴露服务器绝对路径
      return ok(res, {
        ok: true,
        jobId,
        runId,
        presetKey,
        title: title || '',
        saveDir,
        filename: wr.filename,
        filePath: wr.relFile,
        traceId,
        rawMineArchiveUpserted: archiveUpsertOk,
        rawMineArchiveId: archiveIdForAudit,
        ingestAudit: {
          relativeFilePath: wr.relFile,
          absoluteFilePath: wr.absFile,
          serverDataDir: SERVER_DATA_DIR,
          cwd: process.cwd(),
          dirname: __dirname,
          writeSucceededAt,
          archiveRawFilePath: wr.relFile,
          archiveUpdated: archiveUpsertOk,
        },
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      logExecEvent('warn', 'research.ingest.failed', {
        status: 'failed',
        errorCode: 'research_ingest_raw_mine_error',
        errorMessage: msg,
      })
      try {
        const jobId = String(req.params.jobId || '').trim()
        if (jobId) {
          await upsertLatestIngestReceipt(jobId, {
            status: 'failed',
            phase: 'unexpected_error',
            errorCode: 'unexpected_error',
            errorMessage: msg,
          })
        }
      } catch {
        /* ignore */
      }
      return bad(res, 500, 'research_ingest_raw_mine_error', msg)
    }
  })

  /**
   * OpenClaw 失败/状态回调：run 执行状态变化时推回 Story Forge（异步，不依赖触发链路仍存活）
   * body: { status: 'failed' | 'running' | 'queued' | 'succeeded', runId?, traceId?, errorCode?, errorMessage? }
   */
  app.post('/api/research/jobs/:jobId/run-status', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) return bad(res, 400, 'invalid_params', 'jobId 不能为空。')

      const ingestToken = String(process.env.STORYFORGE_INGEST_TOKEN || '').trim()
      if (ingestToken) {
        const tok = readBearerToken(req)
        if (!tok) return bad(res, 401, 'missing_token', '缺少 Bearer token。')
        if (tok !== ingestToken) return bad(res, 403, 'invalid_token', 'token 无效。')
      }

      const b = req.body && typeof req.body === 'object' ? req.body : {}
      const headerTraceId0 = String(req.headers['x-trace-id'] || '').trim()
      const traceId = String(b.traceId || b.execTraceId || '').trim() || headerTraceId0 || newExecTraceId('cb')
      const runId = String(b.runId || '').trim()
      const status0 = String(b.status || '').trim().toLowerCase()
      const errorCode = String(b.errorCode || b.code || '').trim()
      const errorMessage = String(b.errorMessage || b.message || '').trim()

      const nextStatus =
        status0 === 'running'
          ? 'running'
          : status0 === 'queued'
            ? 'queued'
            : status0 === 'succeeded'
              ? 'succeeded'
              : 'failed'

      await updateLocalResearchJobExecStatus(jobId, {
        execStatus: nextStatus,
        execTraceId: traceId,
        execRunId: runId,
        ...(nextStatus === 'failed' || nextStatus === 'succeeded'
          ? { execFinishedAt: new Date().toISOString() }
          : {}),
        execErrorCode: nextStatus === 'failed' ? errorCode : '',
        execErrorMessage: nextStatus === 'failed' ? errorMessage : '',
      })

      return ok(res, { ok: true, jobId, status: nextStatus, runId, traceId })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_run_status_error', msg)
    }
  })

  /** 查询某 job 最近一次 ingest 请求接收/处理状态（phase/status/失败原因）。 */
  app.get('/api/research/jobs/:jobId/ingest-receipt', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      const row = await getLatestIngestReceipt(jobId)
      if (!row) return ok(res, { jobId, found: false })

      const abs = row.absoluteFilePath ? String(row.absoluteFilePath) : ''
      let fileExists = false
      if (abs) {
        try {
          await fs.stat(abs)
          fileExists = true
        } catch {
          fileExists = false
        }
      }

      const archiveRel = row.archiveRawFilePath ? String(row.archiveRawFilePath).replace(/\\/g, '/') : ''
      const archiveAbs = archiveRel ? path.join(SERVER_DATA_DIR, archiveRel.split('/').join(path.sep)) : ''
      let archiveRawFileExists = false
      if (archiveAbs) {
        try {
          await fs.stat(archiveAbs)
          archiveRawFileExists = true
        } catch {
          archiveRawFileExists = false
        }
      }

      return ok(res, {
        found: true,
        receipt: row,
        fileExists,
        archiveRawFileExists,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'ingest_receipt_error', msg)
    }
  })

  /** 查询某 job 最近一次 ingest 的真实写入审计（绝对路径/根目录对账）。 */
  app.get('/api/research/jobs/:jobId/ingest-audit', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      const row = await getLatestIngestAudit(jobId)
      if (!row) return ok(res, { jobId, found: false })

      const abs = row.absoluteFilePath ? String(row.absoluteFilePath) : ''
      let fileExists = false
      if (abs) {
        try {
          await fs.stat(abs)
          fileExists = true
        } catch {
          fileExists = false
        }
      }

      const archiveRel = row.archiveRawFilePath ? String(row.archiveRawFilePath).replace(/\\/g, '/') : ''
      const archiveAbs = archiveRel ? path.join(SERVER_DATA_DIR, archiveRel.split('/').join(path.sep)) : ''
      let archiveRawFileExists = false
      if (archiveAbs) {
        try {
          await fs.stat(archiveAbs)
          archiveRawFileExists = true
        } catch {
          archiveRawFileExists = false
        }
      }

      return ok(res, {
        found: true,
        audit: row,
        fileExists,
        archiveRawFileExists,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'ingest_audit_error', msg)
    }
  })

  app.get('/api/research/cron/status', async (_req, res) => {
    try {
      const r = await getCronStatus(adminCfg)
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_status_error', msg)
    }
  })

  app.post('/api/research/jobs', async (req, res) => {
    try {
      const body = req.body || {}
      const presetKey = String(body.presetKey || body.preset || '').trim()
      const scheduleType = normalizeScheduleType(body.scheduleType)
      const scheduleValue = String(body.scheduleValue || '').trim()
      const timezone = String(body.timezone || '').trim() || 'Asia/Shanghai'

      if (!presetKey) {
        return bad(res, 400, 'invalid_preset', 'presetKey 不能为空。')
      }
      const pr = await getResearchPresetForJob(presetKey)
      if (pr.error === 'unknown') {
        const allow = await listValidPresetKeysForErrorMessage()
        return bad(res, 400, 'invalid_preset', `未知或已禁用的 presetKey；当前可用：${allow.join(', ') || '（无）'}`)
      }
      if (pr.error === 'disabled') {
        return bad(res, 400, 'preset_disabled', '该挖矿模板已禁用，无法在定时研究中新建任务。')
      }
      const def = pr.preset
      const nameRaw = String(body.name || '').trim()
      const name = nameRaw || def.name
      if (!name) return bad(res, 400, 'invalid_job', 'name 不能为空。')
      if (!scheduleValue) return bad(res, 400, 'invalid_job', 'scheduleValue 不能为空。')

      const message = String(def.prompt || '').trim()
      if (!message) {
        return bad(res, 500, 'preset_missing_prompt', `preset ${presetKey} 未配置 prompt。`)
      }

      let saveDirCandidate =
        typeof body.saveDir === 'string' ? String(body.saveDir).trim() : ''
      if (!saveDirCandidate) saveDirCandidate = slugifyResearchSaveDirFromName(name)
      if (!saveDirCandidate) {
        return bad(
          res,
          400,
          'invalid_save_dir',
          '无法从任务名称生成保存目录标识，请手动填写 saveDir（仅小写字母、数字、下划线、连字符；此为目录分组标识，不是服务器绝对路径）。',
        )
      }
      const saveNorm = normalizeResearchSaveDir(saveDirCandidate)
      if (!saveNorm.ok) {
        return bad(res, 400, saveNorm.code, saveNorm.message)
      }
      // 任务定义真源：仅写入 story-forge-lab 本地 store；不要求立刻在 OpenClaw 创建任务
      const job = await createLocalResearchJob({
        name,
        presetKey,
        saveDir: saveNorm.saveDir,
        scheduleType,
        scheduleValue,
        timezone,
        enabled: true,
        openclawJobId: '',
      })
      return ok(res, { job, note: '已创建（任务定义已写入 story-forge-lab，本轮未同步创建 OpenClaw 任务；执行时将懒创建）。' })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_create_error', msg)
    }
  })

  app.patch('/api/research/jobs/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const patch = req.body || {}

      const enabled = patch.enabled === true || patch.enabled === false ? Boolean(patch.enabled) : undefined
      const scheduleType = patch.scheduleType !== undefined ? normalizeScheduleType(patch.scheduleType) : undefined
      const scheduleValue = typeof patch.scheduleValue === 'string' ? String(patch.scheduleValue).trim() : undefined
      const name = typeof patch.name === 'string' ? String(patch.name).trim() : undefined
      const timezone = typeof patch.timezone === 'string' ? String(patch.timezone).trim() : undefined
      const openclawJobId =
        Object.prototype.hasOwnProperty.call(patch, 'openclawJobId') && typeof patch.openclawJobId === 'string'
          ? String(patch.openclawJobId).trim()
          : undefined

      let saveDirOut
      if (Object.prototype.hasOwnProperty.call(patch, 'saveDir')) {
        if (typeof patch.saveDir !== 'string') {
          return bad(res, 400, 'invalid_save_dir', 'saveDir 须为字符串。')
        }
        const sn = normalizeResearchSaveDir(patch.saveDir)
        if (!sn.ok) return bad(res, 400, sn.code, sn.message)
        saveDirOut = sn.saveDir
      }
      const r = await patchLocalResearchJob(id, {
        ...(enabled !== undefined ? { enabled } : {}),
        ...(name ? { name } : {}),
        ...(scheduleType ? { scheduleType } : {}),
        ...(scheduleValue ? { scheduleValue } : {}),
        ...(timezone ? { timezone } : {}),
        ...(saveDirOut !== undefined ? { saveDir: saveDirOut } : {}),
        ...(openclawJobId !== undefined ? { openclawJobId } : {}),
      })
      if (!r.ok) return bad(res, r.code === 'not_found' ? 404 : 400, r.code, r.message)
      return ok(res, { job: r.job })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_patch_error', msg)
    }
  })

  app.post('/api/research/jobs/:id/run', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const traceId = newExecTraceId('exec')
      logExecEvent('info', 'research.manual.request', {
        traceId,
        triggerSource: 'manual',
        status: 'received',
        jobId: id,
      })
      const r = await triggerResearchJobOnce({ jobId: id, adminCfg, source: 'manual', traceId })
      if (!r.ok) return bad(res, r.status || 502, r.code, r.message, r.details)
      // 彻底修复：一旦触发链路拿到真实 openclawJobId，立即回写到本地 store，避免保存临时 job-xxx。
      const ocid = String(r.openclawJobId || '').trim()
      if (ocid) {
        try {
          await setLocalResearchJobOpenclawJobId(id, ocid)
        } catch {
          /* ignore */
        }
      }
      const norm = normalizeRunTriggerBody(r.upstream)
      return ok(res, { ...norm, localJobId: id, openclawJobId: r.openclawJobId, runId: r.runId || norm.runId || '' })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_run_error', msg)
    }
  })

  /** 按需拉取单条 run 完整正文（优先本机原矿档案，其次透传 Admin） */
  app.get('/api/research/jobs/:jobId/runs/:runId/content', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      const runId = String(req.params.runId || '').trim()
      if (!jobId || !runId) {
        return bad(res, 400, 'invalid_params', 'jobId 与 runId 均不能为空。')
      }
      // 新标签详情页：避免误信 OpenClaw /content（404、SESSION_MISSING）。优先本机档案/落盘文件。
      try {
        const arch = await findRawMineArchiveByJobRun(jobId, runId)
        let txt =
          arch && typeof arch.rawMarkdown === 'string' ? String(arch.rawMarkdown).trim() : ''
        if (!txt && arch && typeof arch.rawFilePath === 'string' && arch.rawFilePath.trim()) {
          const rel = String(arch.rawFilePath).trim()
          try {
            const abs = path.join(SERVER_DATA_DIR, rel.split('/').join(path.sep))
            txt = String(await fs.readFile(abs, 'utf8') || '').trim()
          } catch {
            txt = ''
          }
        }
        if (txt) {
          const summary =
            arch && typeof arch.sourceSummary === 'string' && arch.sourceSummary.trim()
              ? arch.sourceSummary.trim()
              : ''
          return ok(res, {
            ok: true,
            jobId,
            runId,
            summary,
            content: txt,
            contentSource: arch?.rawMarkdown && String(arch.rawMarkdown).trim() ? 'raw_mine_archive' : 'raw_mine_archive_file',
            contentLength: txt.length,
          })
        }
      } catch {
        /* fall through */
      }
      try {
        const localJob = await getLocalResearchJob(jobId)
        if (localJob) {
          const execRun = String(localJob.execRunId || '').trim()
          const rel = String(localJob.execRawFilePath || '').trim()
          if (rel && runId && execRun === runId) {
            const abs = path.join(SERVER_DATA_DIR, rel.split('/').join(path.sep))
            const body = await fs.readFile(abs, 'utf8')
            const diskTxt = String(body || '').trim()
            if (diskTxt) {
              return ok(res, {
                ok: true,
                jobId,
                runId,
                summary: String(localJob.lastSummary || '').trim(),
                content: diskTxt,
                contentSource: 'local_exec_raw_file',
                contentLength: diskTxt.length,
              })
            }
          }
        }
      } catch {
        /* fall through to Admin */
      }
      const rr = await resolveOpenclawJobIdOrNull(jobId)
      if (!rr.ok) return bad(res, rr.status, rr.code, rr.message)
      if (rr.needsProvision) {
        return bad(res, 400, 'job_not_provisioned', '该任务尚未在执行层创建（openclawJobId 为空）；请先手动运行一次以初始化执行层。')
      }
      const r = await getRunContent(adminCfg, rr.openclawJobId, runId)
      if (!r.ok) {
        const httpStatus = httpStatusFromOpenClawError(r.error)
        return bad(res, httpStatus, r.error.code, r.error.message, r.error.details)
      }
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_run_content_error', msg)
    }
  })

  /** 远端原矿 md 列表（薄代理 Admin GET .../raw-md-files） */
  app.get('/api/research/jobs/:jobId/remote-raw-md-files', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) {
        return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      }
      const rr = await resolveOpenclawJobIdOrNull(jobId)
      if (!rr.ok) return bad(res, rr.status, rr.code, rr.message)
      if (rr.needsProvision) {
        return ok(res, {
          jobId,
          folderSource: 'openclaw_admin',
          folderIsFallback: true,
          files: [],
          note: '该任务尚未在执行层创建（openclawJobId 为空）；此处为调试入口，先手动运行一次再看远端原矿。',
        })
      }
      const r = await listJobRawMdFiles(adminCfg, rr.openclawJobId)
      if (!r.ok) {
        // eslint-disable-next-line no-console
        console.error('[research] remote-raw-md-files list upstream failed', {
          jobId,
          code: r.error?.code,
          message: r.error?.message,
          details: r.error?.details,
        })
        const httpStatus = httpStatusFromOpenClawError(r.error)
        return bad(res, httpStatus, r.error.code, r.error.message, r.error.details)
      }
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_remote_raw_md_list_error', msg)
    }
  })

  /**
   * 本地原矿 md 列表（Story Forge 真源）：合并 server/data/research_projects/<saveDir>/raw 与历史兼容目录
   * 返回结构尽量与 remote-raw-md-files 对齐，便于前端最小切换。
   */
  app.get('/api/research/jobs/:jobId/local-raw-md-files', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) {
        return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      }
      const localJob = await getLocalResearchJob(jobId)
      if (!localJob) return bad(res, 404, 'not_found', '未找到该 jobId 对应的任务。')
      const saveDir = String(localJob.saveDir || '').trim()
      if (!saveDir) return bad(res, 400, 'missing_save_dir', '该任务未返回 saveDir，无法定位本地原矿目录。')

      async function listMdFilesInAbsDir(absDir) {
        try {
          const entries = await fs.readdir(absDir, { withFileTypes: true })
          const files = []
          for (const ent of entries) {
            if (!ent || ent.isDirectory()) continue
            const name = String(ent.name || '')
            if (!name.toLowerCase().endsWith('.md')) continue
            const abs = path.join(absDir, name)
            try {
              const st = await fs.stat(abs)
              files.push({
                id: name,
                name,
                relativePath: name,
                size: typeof st.size === 'number' ? st.size : 0,
                modifiedAt: st.mtime ? new Date(st.mtime).toISOString() : '',
              })
            } catch {
              /* skip unreadable */
            }
          }
          files.sort((a, b) => String(b.modifiedAt).localeCompare(String(a.modifiedAt)))
          return { ok: true, files }
        } catch (e) {
          const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
          if (code === 'ENOENT') return { ok: true, files: [], missing: true }
          return { ok: false, error: e }
        }
      }

      async function folderExists(absDir) {
        try {
          const st = await fs.stat(absDir)
          return Boolean(st && st.isDirectory && st.isDirectory())
        } catch (e) {
          const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
          if (code === 'ENOENT') return false
          return false
        }
      }

      const debug = {
        jobId,
        localJobId: String(localJob.id || '').trim() || jobId,
        saveDir,
        openclawJobId: String(localJob.openclawJobId || '').trim() || '',
      }

      const primaryFolderRel = path.join('research_projects', saveDir, 'raw')
      const primaryFolderAbs = path.join(SERVER_DATA_DIR, primaryFolderRel)
      const primaryExists = await folderExists(primaryFolderAbs)

      /**
       * 与 migrate-local-raw-to-primary 一致的兼容目录；列表合并时同名优先保留真源目录（saveDir/raw）。
       */
      const folderStrategies = buildLocalRawFolderStrategies(saveDir, jobId, localJob.openclawJobId)

      const scannedSources = []
      const byName = new Map()
      for (const s of folderStrategies) {
        const absDir = path.join(SERVER_DATA_DIR, s.rel)
        const lr = await listMdFilesInAbsDir(absDir)
        if (!lr.ok) throw lr.error
        const relPosix = s.rel.replace(/\\/g, '/')
        scannedSources.push({
          strategy: s.key,
          folderPath: relPosix,
          exists: await folderExists(absDir),
          fileCount: lr.files.length,
        })
        for (const f of lr.files) {
          if (!byName.has(f.name)) {
            byName.set(f.name, {
              ...f,
              sourceStrategy: s.key,
              sourceFolderPath: relPosix,
            })
          }
        }
      }

      const outFiles = [...byName.values()].sort((a, b) =>
        String(b.modifiedAt).localeCompare(String(a.modifiedAt)),
      )
      const outFolderPath = primaryFolderRel.replace(/\\/g, '/')
      const legacyCount = outFiles.filter((f) => f.sourceStrategy && f.sourceStrategy !== 'primary_saveDir_raw').length

      return ok(res, {
        jobId,
        saveDir,
        folderPath: outFolderPath,
        folderSource: 'story_forge_local',
        folderIsFallback: false,
        matchedStrategy: legacyCount > 0 ? 'merged_primary_and_legacy' : 'primary_saveDir_raw',
        primaryFolderPath: primaryFolderRel.replace(/\\/g, '/'),
        primaryExists,
        scannedSources,
        legacyFileCount: legacyCount,
        debug,
        files: outFiles,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_local_raw_md_list_error', msg)
    }
  })

  /** 删除本地原矿 md（仅限 raw 文件夹） */
  app.delete('/api/research/jobs/:jobId/local-raw-md-files/:fileId', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      const fileId = String(req.params.fileId || '').trim()
      if (!jobId || !fileId) return bad(res, 400, 'invalid_params', 'jobId 与 fileId 均不能为空。')
      if (fileId.includes('/') || fileId.includes('\\') || fileId.includes('..')) {
        return bad(res, 400, 'invalid_file_id', 'fileId 非法。')
      }

      const localJob = await getLocalResearchJob(jobId)
      if (!localJob) return bad(res, 404, 'not_found', '未找到该 jobId 对应的任务。')
      const saveDir = String(localJob.saveDir || '').trim()
      if (!saveDir) return bad(res, 400, 'missing_save_dir', '该任务未返回 saveDir，无法定位本地原矿目录。')

      const hit = await resolveLocalRawMdAbsFile({
        serverDataDir: SERVER_DATA_DIR,
        saveDir,
        jobId,
        openclawJobId: localJob.openclawJobId,
        fileId,
      })
      if (!hit) return bad(res, 404, 'not_found', '未找到该本地原矿文件。')
      await fs.rm(hit.absFile, { force: true })
      return ok(res, { ok: true, jobId, fileId, sourceFolderPath: hit.sourceFolderPath })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_local_raw_md_delete_error', msg)
    }
  })

  /** 本地原矿 md 正文（Story Forge 真源） */
  app.get('/api/research/jobs/:jobId/local-raw-md-files/:fileId/content', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      const fileId = String(req.params.fileId || '').trim()
      if (!jobId || !fileId) return bad(res, 400, 'invalid_params', 'jobId 与 fileId 均不能为空。')
      if (fileId.includes('/') || fileId.includes('\\') || fileId.includes('..')) {
        return bad(res, 400, 'invalid_file_id', 'fileId 非法。')
      }

      const localJob = await getLocalResearchJob(jobId)
      if (!localJob) return bad(res, 404, 'not_found', '未找到该 jobId 对应的任务。')
      const saveDir = String(localJob.saveDir || '').trim()
      if (!saveDir) return bad(res, 400, 'missing_save_dir', '该任务未返回 saveDir，无法定位本地原矿目录。')

      const hit = await resolveLocalRawMdAbsFile({
        serverDataDir: SERVER_DATA_DIR,
        saveDir,
        jobId,
        openclawJobId: localJob.openclawJobId,
        fileId,
      })
      if (!hit) return bad(res, 404, 'not_found', '未找到该本地原矿文件。')
      const content = await fs.readFile(hit.absFile, 'utf8')
      return ok(res, {
        jobId,
        fileId,
        name: fileId,
        content,
        contentSource: 'story_forge_local',
        sourceStrategy: hit.strategy,
        sourceFolderPath: hit.sourceFolderPath,
      })
    } catch (e) {
      const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
      if (code === 'ENOENT') return bad(res, 404, 'not_found', '未找到该本地原矿文件。')
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_local_raw_md_content_error', msg)
    }
  })

  /**
   * 将“兼容目录（fallback）”中的原矿 .md 复制到标准真源目录，并尽量修正 RawMineArchive.rawFilePath。
   * - copy 优先，不删除旧文件
   * - 不覆盖同名文件
   */
  app.post('/api/research/jobs/:jobId/migrate-local-raw-to-primary', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      const localJob = await getLocalResearchJob(jobId)
      if (!localJob) return bad(res, 404, 'not_found', '未找到该 jobId 对应的任务。')
      const saveDir = String(localJob.saveDir || '').trim()
      if (!saveDir) return bad(res, 400, 'missing_save_dir', '该任务未返回 saveDir，无法定位本地原矿目录。')

      // 真源目录：saveDir/raw（与 ingest、列表 API 一致）
      const primaryFolderRel = path.join('research_projects', saveDir, 'raw')
      const primaryFolderPath = primaryFolderRel.replace(/\\/g, '/')
      const primaryAbs = path.join(SERVER_DATA_DIR, primaryFolderRel)
      await fs.mkdir(primaryAbs, { recursive: true })

      async function listMdNames(absDir) {
        try {
          const ents = await fs.readdir(absDir, { withFileTypes: true })
          return ents
            .filter((x) => x && !x.isDirectory())
            .map((x) => String(x.name || ''))
            .filter((n) => n.toLowerCase().endsWith('.md'))
        } catch (e) {
          const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
          if (code === 'ENOENT') return []
          throw e
        }
      }

      async function folderHasAnyMd(relFolder) {
        const abs = path.join(SERVER_DATA_DIR, relFolder)
        const names = await listMdNames(abs)
        return { abs, names }
      }

      const scannedFolders = []
      async function tryPickSource(relFolder, strategy, isFallback) {
        const rel = relFolder.replace(/\\/g, '/')
        const abs = path.join(SERVER_DATA_DIR, relFolder)
        const names = await listMdNames(abs)
        scannedFolders.push({ strategy, folderPath: rel, fileCount: names.length })
        if (names.length > 0) return { matched: true, matchedStrategy: strategy, folderPath: rel, absDir: abs, isFallback }
        return { matched: false }
      }

      // 若真源目录已有文件，视为无需迁移
      let picked = await tryPickSource(primaryFolderRel, 'primary_saveDir_raw', false)
      if (picked.matched) {
        return ok(res, {
          ok: true,
          jobId,
          saveDir,
          status: 'noop',
          message: '当前已命中标准真源目录，无需迁移。',
          matchedStrategyBefore: 'primary_saveDir_raw',
          sourceFolderPath: primaryFolderPath,
          targetFolderPath: primaryFolderPath,
          copiedCount: 0,
          skippedExistingCount: 0,
          failedCount: 0,
          updatedArchiveCount: 0,
          copiedFiles: [],
          skippedFiles: [],
          failedFiles: [],
          scannedFolders,
        })
      }

      const ocid = String(localJob.openclawJobId || '').trim()
      if (!picked.matched) {
        picked = await tryPickSource(
          path.join('research_projects', saveDir, 'jobs', jobId, 'raw'),
          'legacy_jobs_jobId_raw',
          true,
        )
      }
      if (!picked.matched && ocid) {
        picked = await tryPickSource(
          path.join('research_projects', saveDir, 'jobs', ocid, 'raw'),
          'legacy_jobs_openclawJobId_raw',
          true,
        )
      }
      if (!picked.matched) {
        const rows = await listRawMineArchivesByJobId(jobId)
        const uniqDirs = new Set()
        for (const a of rows) {
          const p = String(a?.rawFilePath || '').trim()
          if (!p) continue
          const norm = p.replace(/\\/g, '/')
          if (!norm.startsWith('research_projects/')) continue
          const d = path.posix.dirname(norm)
          if (d && d !== '.' && d !== '/') uniqDirs.add(d)
        }
        for (const d of uniqDirs) {
          picked = await tryPickSource(d.split('/').join(path.sep), 'fallback_archive_rawFilePath', true)
          if (picked.matched) break
        }
      }
      if (!picked.matched) {
        // 限定扫描：仅在 research_projects/<saveDir>/jobs/*/raw 下找（最多 50 个 job 目录）
        const jobsRootRel = path.join('research_projects', saveDir, 'jobs')
        const jobsRootAbs = path.join(SERVER_DATA_DIR, jobsRootRel)
        try {
          const ents = await fs.readdir(jobsRootAbs, { withFileTypes: true })
          const dirs = ents.filter((x) => x && x.isDirectory()).map((x) => String(x.name || '')).filter(Boolean)
          const cap = dirs.slice(0, 50)
          for (const sub of cap) {
            if (sub === jobId) continue
            if (ocid && sub === ocid) continue
            picked = await tryPickSource(
              path.join('research_projects', saveDir, 'jobs', sub, 'raw'),
              'fallback_scanned_candidate',
              true,
            )
            if (picked.matched) break
          }
        } catch (e) {
          const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
          if (code !== 'ENOENT') throw e
        }
      }

      if (!picked.matched || !picked.isFallback) {
        return bad(res, 400, 'no_fallback_source', '未找到可迁移的兼容目录（fallback）；无需迁移或目录为空。', {
          primaryFolderPath,
          scannedFolders,
        })
      }

      const sourceFolderPath = String(picked.folderPath || '').trim()
      const sourceAbs = picked.absDir
      const targetFolderPath = primaryFolderPath

      const names = await listMdNames(sourceAbs)
      if (names.length === 0) {
        return bad(res, 400, 'empty_source_folder', '源目录下无 .md 文件，无法迁移。', {
          sourceFolderPath,
          primaryFolderPath,
          matchedStrategyBefore: picked.matchedStrategy,
          scannedFolders,
        })
      }

      const copiedFiles = []
      const skippedFiles = []
      const failedFiles = []

      for (const name of names) {
        const fromAbs = path.join(sourceAbs, name)
        const toAbs = path.join(primaryAbs, name)
        try {
          await fs.copyFile(fromAbs, toAbs, FS_CONSTANTS.COPYFILE_EXCL)
          copiedFiles.push(name)
        } catch (e) {
          const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
          if (code === 'EEXIST') {
            skippedFiles.push(name)
          } else {
            failedFiles.push({ name, code: code || 'copy_failed', message: e instanceof Error ? e.message : String(e) })
          }
        }
      }

      // 尽量修正 RawMineArchive.rawFilePath：仅更新 jobId 下、且 oldRawFilePath 命中本次迁移文件的条目
      const map = {}
      for (const name of copiedFiles) {
        const oldRel = path.posix.join(sourceFolderPath.replace(/\\/g, '/'), name)
        const nextRel = path.posix.join(targetFolderPath.replace(/\\/g, '/'), name)
        if (oldRel.startsWith('research_projects/') && nextRel.startsWith('research_projects/')) {
          map[oldRel] = nextRel
        }
      }
      const pr = await patchRawMineArchiveRawFilePaths(jobId, map)
      const updatedArchiveCount = pr.ok ? pr.updatedCount : 0

      return ok(res, {
        ok: true,
        jobId,
        saveDir,
        sourceFolderPath,
        targetFolderPath,
        matchedStrategyBefore: picked.matchedStrategy,
        copiedCount: copiedFiles.length,
        skippedExistingCount: skippedFiles.length,
        failedCount: failedFiles.length,
        updatedArchiveCount,
        copiedFiles,
        skippedFiles,
        failedFiles,
        scannedFolders,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'migrate_local_raw_error', msg)
    }
  })

  /**
   * 远端原矿 md 正文（薄代理 Admin）。
   * req.params.fileId 为解码后的原始文件名；转发 Admin 时必须再次 encodeURIComponent(fileId)。
   */
  app.get('/api/research/jobs/:jobId/remote-raw-md-files/:fileId/content', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      const fileId = String(req.params.fileId || '').trim()
      if (!jobId || !fileId) {
        return bad(res, 400, 'invalid_params', 'jobId 与 fileId 均不能为空。')
      }
      const rr = await resolveOpenclawJobIdOrNull(jobId)
      if (!rr.ok) return bad(res, rr.status, rr.code, rr.message)
      if (rr.needsProvision) {
        return bad(res, 400, 'job_not_provisioned', '该任务尚未在执行层创建（openclawJobId 为空）；请先手动运行一次以初始化执行层。')
      }
      const r = await getJobRawMdFileContent(adminCfg, rr.openclawJobId, fileId)
      if (!r.ok) {
        // eslint-disable-next-line no-console
        console.error('[research] remote-raw-md-files content upstream failed', {
          jobId,
          fileId,
          code: r.error?.code,
          message: r.error?.message,
          details: r.error?.details,
        })
        const httpStatus = httpStatusFromOpenClawError(r.error)
        return bad(res, httpStatus, r.error.code, r.error.message, r.error.details)
      }
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_remote_raw_md_content_error', msg)
    }
  })

  /**
   * 熔矿输入包组装（Phase 5）：远端 md + 可选语料目录文件；不执行大模型、不持久化。
   * POST body: { selectedFileIds?: string[], selectedCorpus?: { corpusSourceKey: string, relativePaths: string[] } }
   */
  app.post('/api/research/jobs/:jobId/smelt-drafts', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) {
        return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      }
      const norm = normalizeSmeltDraftInputs(req.body || {})
      if (!norm.ok) {
        return bad(res, norm.status, norm.code, norm.message, norm.details)
      }

      let corpusPart = null
      if (norm.corpusRelativePaths.length > 0) {
        const cr = await buildCorpusPartForSmelt(norm.corpusSourceKey, norm.corpusRelativePaths)
        if (!cr.ok) {
          return bad(res, cr.status, cr.code, cr.message)
        }
        corpusPart = {
          sourceKey: cr.sourceKey,
          files: cr.files,
          ...(cr.sourceName ? { sourceName: cr.sourceName } : {}),
          relativePathsPreview: norm.corpusRelativePaths.slice(0, 5),
        }
      }

      const built = await buildSmeltInputPackage(adminCfg, jobId, norm.fileIds, corpusPart)
      if (!built.ok) {
        return bad(res, built.status, built.code, built.message, built.details)
      }
      const p = built.pkg

      return ok(res, {
        jobId: p.jobId,
        selectedCount: p.resolvedFiles.length,
        resolvedFiles: p.resolvedFiles,
        totalContentLength: p.totalContentLength,
        combinedPreview: p.combinedPreview,
        combinedContent: p.combinedContentOmittedForResponse ? null : p.combinedContent,
        ...(p.combinedContentOmittedForResponse ? { combinedContentOmitted: true } : {}),
        message: '已完成熔矿输入包组装（最小阶段）',
        ...(p.folderSource !== undefined ? { folderSource: p.folderSource } : {}),
        ...(p.folderIsFallback !== undefined ? { folderIsFallback: p.folderIsFallback } : {}),
        ...(p.corpusSourceSummary ? { corpusSourceSummary: p.corpusSourceSummary } : {}),
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_smelt_drafts_error', msg)
    }
  })

  /**
   * 最小熔炼草案执行（Phase 6/7）：body 含 selectedFileIds（可选空）+ 可选 selectedCorpus + smeltPromptProfileKey + contentDimensionSchemaKey（可选）。
   */
  app.post('/api/research/jobs/:jobId/smelt-executions', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) {
        return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      }
      const norm = normalizeSmeltDraftInputs(req.body || {})
      if (!norm.ok) {
        return bad(res, norm.status, norm.code, norm.message, norm.details)
      }

      const profileKey = String(req.body?.smeltPromptProfileKey || '').trim()
      if (!profileKey) {
        return bad(res, 400, 'invalid_body', 'smeltPromptProfileKey 不能为空。')
      }
      const profile = await getMergedSmeltPromptProfile(profileKey)
      if (!profile) {
        return bad(res, 404, 'unknown_smelt_profile', `未找到熔炼配方：${profileKey}`)
      }
      if (profile.status !== 'published') {
        return bad(res, 400, 'smelt_profile_not_published', '该熔炼配方为草稿，请先发布或换用已发布配方。')
      }

      const rawSchemaKey = String(req.body?.contentDimensionSchemaKey || '').trim()
      let cds = null
      if (rawSchemaKey) {
        cds = await getMergedContentDimensionSchema(rawSchemaKey)
        if (!cds) {
          return bad(res, 404, 'unknown_content_dimension_schema', `未找到内容维度 schema：${rawSchemaKey}`)
        }
        if (cds.status !== 'published') {
          return bad(
            res,
            400,
            'content_dimension_schema_not_published',
            '该内容维度 schema 为草稿，请先发布或换用已发布 schema。',
          )
        }
      } else {
        cds = await getMergedContentDimensionSchema('content_dimension_baseline_v1')
        if (!cds || cds.status !== 'published') {
          const all = await listMergedContentDimensionSchemas()
          cds = all.find((x) => x.status === 'published') || null
        }
        if (!cds) {
          return bad(res, 400, 'no_published_content_dimension_schema', '没有已发布的内容维度 schema，无法熔炼。')
        }
      }

      let corpusPart = null
      if (norm.corpusRelativePaths.length > 0) {
        const cr = await buildCorpusPartForSmelt(norm.corpusSourceKey, norm.corpusRelativePaths)
        if (!cr.ok) {
          return bad(res, cr.status, cr.code, cr.message)
        }
        corpusPart = {
          sourceKey: cr.sourceKey,
          files: cr.files,
          ...(cr.sourceName ? { sourceName: cr.sourceName } : {}),
          relativePathsPreview: norm.corpusRelativePaths.slice(0, 5),
        }
      }

      const built = await buildSmeltInputPackage(adminCfg, jobId, norm.fileIds, corpusPart)
      if (!built.ok) {
        return bad(res, built.status, built.code, built.message, built.details)
      }
      const p = built.pkg

      const exec = await runMinimalSmeltProtocol({
        jobId: p.jobId,
        combinedContent: p.combinedContent,
        promptProfile: profile,
        contentDimensionSchema: cds,
      })
      if (!exec.ok) {
        return bad(res, exec.status, exec.code, exec.message, exec.details)
      }

      const smeltPromptProfileSnapshot = {
        analysisLayer: profile.analysisLayer,
        ...(Array.isArray(profile.focusInstructions) && profile.focusInstructions.length > 0
          ? { focusInstructions: [...profile.focusInstructions] }
          : {}),
        ...(Array.isArray(profile.forbiddenInstructions) && profile.forbiddenInstructions.length > 0
          ? { forbiddenInstructions: [...profile.forbiddenInstructions] }
          : {}),
      }

      const items = Array.isArray(cds.items) ? cds.items : []
      const contentDimensionSchemaSnapshot = {
        key: cds.key,
        name: cds.name,
        version: cds.version,
        items: items.map((it) => ({
          key: it.key,
          label: it.label,
          isRequired: !!it.isRequired,
          sortOrder: Number(it.sortOrder) || 0,
        })),
      }

      const smeltPayload = {
        runType: 'smelt_execution',
        jobId: p.jobId,
        selectedCount: p.resolvedFiles.length,
        resolvedFiles: p.resolvedFiles,
        totalContentLength: p.totalContentLength,
        commonPatterns: exec.data.commonPatterns,
        promptGapHints: exec.data.promptGapHints,
        nextMiningQuestions: exec.data.nextMiningQuestions,
        smeltMarkdown: exec.data.smeltMarkdown,
        dimensionCoverageGaps: Array.isArray(exec.data.dimensionCoverageGaps) ? exec.data.dimensionCoverageGaps : [],
        ...(exec.data.miningPromptMutations && typeof exec.data.miningPromptMutations === 'object'
          ? { miningPromptMutations: exec.data.miningPromptMutations }
          : {}),
        smeltPromptProfileKey: profile.key,
        smeltPromptProfileName: profile.name,
        smeltPromptProfileVersion: profile.version,
        smeltAnalysisLayer: profile.analysisLayer,
        smeltPromptProfileSnapshot,
        contentDimensionSchemaKey: cds.key,
        contentDimensionSchemaName: cds.name,
        contentDimensionSchemaVersion: cds.version,
        contentDimensionSchemaSnapshot,
        message: '已生成最小熔炼草案',
        ...(p.corpusSourceSummary ? { corpusSourceSummary: p.corpusSourceSummary } : {}),
      }
      try {
        await appendSmeltExecutionHistory(jobId, smeltPayload)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        console.error('[researchApi] appendSmeltExecutionHistory failed', { jobId, message: msg })
        /* 历史写入失败不阻断熔炼主流程 */
      }
      return ok(res, smeltPayload)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_smelt_executions_error', msg)
    }
  })

  /**
   * 列出某任务已记录的熔炼执行结果（新→旧），供反推执行台选择。
   */
  app.get('/api/research/jobs/:jobId/smelt-executions', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      const items = await listSmeltExecutionsByJob(jobId)
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'smelt_executions_list_error', msg)
    }
  })

  app.get('/api/research/corpus-sources', async (_req, res) => {
    try {
      const items = await listCorpusSources()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_list_error', msg)
    }
  })

  app.get('/api/research/corpus-sources/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const row = await getCorpusSource(key)
      if (!row) return bad(res, 404, 'not_found', '未找到该语料来源。')
      return ok(res, { corpusSource: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_get_error', msg)
    }
  })

  app.post('/api/research/corpus-sources', async (req, res) => {
    try {
      const r = await createCorpusSource(req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { corpusSource: r.corpusSource })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_create_error', msg)
    }
  })

  app.put('/api/research/corpus-sources/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await updateCorpusSource(key, req.body || {})
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { corpusSource: r.corpusSource })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_update_error', msg)
    }
  })

  app.delete('/api/research/corpus-sources/:key', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await deleteCorpusSource(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { key: r.key })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_delete_error', msg)
    }
  })

  app.post('/api/research/corpus-sources/:key/duplicate', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const r = await duplicateCorpusSource(key)
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { corpusSource: r.corpusSource })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_duplicate_error', msg)
    }
  })

  app.post('/api/research/corpus-sources/:key/query', async (req, res) => {
    try {
      const key = String(req.params.key || '').trim()
      const src = await getCorpusSource(key)
      if (!src) return bad(res, 404, 'not_found', '未找到该语料来源。')
      if (src.status !== 'published') {
        return bad(res, 400, 'corpus_source_not_published', '仅已发布语料来源可执行查询。')
      }
      const query = String(req.body?.query || '').trim()
      const limit = Number(req.body?.limit)
      const r = await queryCorpusSource(src, { query, limit })
      if (!r.ok) return bad(res, r.status, r.code, r.message)
      return ok(res, { items: r.items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'corpus_sources_query_error', msg)
    }
  })

  app.get('/api/research/jobs/:id/runs', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const limit = Number(req.query?.limit || 10)
      const rr = await resolveOpenclawJobIdOrNull(id)
      if (!rr.ok) return bad(res, rr.status, rr.code, rr.message)
      if (rr.needsProvision) {
        return ok(res, {
          jobId: id,
          limit,
          count: 0,
          runs: [],
          note: '该任务尚未在执行层创建（openclawJobId 为空）；请先手动运行一次以初始化执行层。',
        })
      }

      const r = await listRuns(adminCfg, rr.openclawJobId, limit)
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_runs_error', msg)
    }
  })

  app.get('/api/research/raw-mine-archives', async (_req, res) => {
    try {
      const items = await listRawMineArchivesMeta()
      return ok(res, { items })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'raw_mine_list_error', msg)
    }
  })

  app.get('/api/research/raw-mine-archives/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const row = await getRawMineArchiveById(id)
      if (!row) return bad(res, 404, 'not_found', '未找到该原矿档案。')
      return ok(res, { archive: row })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'raw_mine_get_error', msg)
    }
  })

  app.post('/api/research/raw-mine-archives', async (req, res) => {
    try {
      /**
       * 将某条 RawMineArchive 的 Markdown 补写到 Admin job 目录下（远端原矿 .md）。
       * @param {any} arch
       */
      async function tryWriteRemoteRawMdFromArchive(arch) {
        const jobId = String(arch?.jobId || '').trim()
        const rawMd = String(arch?.rawMarkdown || '').trim()
        if (!jobId || !rawMd) return null

        const filename = buildRawMineRemoteMarkdownFilename({
          title: arch?.title,
          presetKey: arch?.presetKey,
          runId: arch?.runId,
        })

        const wr = await writeJobRawMdFile(adminCfg, jobId, { filename, content: arch.rawMarkdown })
        if (wr.ok) {
          const u = wr.data && typeof wr.data === 'object' ? wr.data : {}
          const adminAccepted = u.ok !== false
          if (adminAccepted) {
            const out = {
              ok: true,
              jobId,
              filename,
              filePath: u.filePath != null ? String(u.filePath) : undefined,
              folderPath: u.folderPath != null ? String(u.folderPath) : undefined,
              folderSource: u.folderSource != null ? String(u.folderSource) : undefined,
              folderIsFallback: u.folderIsFallback === true,
              upstream: u,
            }
            console.log('[research] raw-mine-archive: remote .md written via admin', {
              jobId,
              filename,
              filePath: out.filePath,
              folderPath: out.folderPath,
              folderSource: out.folderSource,
              folderIsFallback: out.folderIsFallback,
            })
            return out
          }
          const rej = {
            ok: false,
            jobId,
            filename,
            error: {
              code: 'admin_raw_md_rejected',
              message: String(u.message || u.error || 'Admin 返回 ok=false，未写入远端原矿。'),
              details: u,
            },
          }
          console.warn('[research] raw-mine-archive: admin rejected remote .md write', {
            jobId,
            filename,
            body: u,
          })
          return rej
        }

        const err = { ok: false, jobId, filename, error: wr.error }
        console.warn('[research] raw-mine-archive: admin remote .md write failed', {
          jobId,
          filename,
          code: wr.error?.code,
          message: wr.error?.message,
        })
        return err
      }

      // 单文件夹原矿模型：不再提供“手动归档”为主流程能力
      return bad(
        res,
        410,
        'deprecated',
        '已废弃：不再支持“归档为原矿”。原矿仅由 OpenClaw 执行完成后自动 push 回本服务并写入 raw 文件夹。',
      )
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'raw_mine_create_error', msg)
    }
  })

  app.put('/api/research/raw-mine-archives/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const r = await updateRawMineArchive(id, req.body || {})
      if (!r.ok) {
        if (r.code === 'not_found') return bad(res, 404, r.code, r.message)
        return bad(res, 400, r.code, r.message, r.details)
      }
      return ok(res, { archive: r.archive })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'raw_mine_update_error', msg)
    }
  })

  app.delete('/api/research/jobs/:id', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const local = await getLocalResearchJob(id)
      const rm = await removeLocalResearchJob(id)
      if (!rm.ok) return bad(res, rm.code === 'not_found' ? 404 : 400, rm.code, rm.message)
      // 兼容：若已有执行层 jobId，尝试清理 Admin（失败不影响本地删除）
      if (local?.openclawJobId) {
        const rr = await deleteJob(adminCfg, local.openclawJobId)
        if (!rr.ok) {
          console.warn('[research] delete local job ok, but admin delete failed', {
            localJobId: id,
            openclawJobId: local.openclawJobId,
            code: rr.error?.code,
            message: rr.error?.message,
          })
        }
      }
      return ok(res, { job: rm.job })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_delete_error', msg)
    }
  })
}

