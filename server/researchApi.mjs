import {
  createJob,
  deleteJob,
  getCronStatus,
  getJobRawMdFileContent,
  getRunContent,
  listJobRawMdFiles,
  listJobs,
  listRuns,
  loadOpenClawAdminConfig,
  runJob,
  updateJob,
} from './openclawAdminClient.mjs'
import {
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
  createRawMineArchive,
  getRawMineArchiveById,
  listRawMineArchivesMeta,
  updateRawMineArchive,
} from './rawMineArchivesStore.mjs'
import { runMinimalSmeltProtocol } from './minimalSmeltProtocol.mjs'
import { buildSmeltInputPackage } from './smeltInputPackage.mjs'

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

const SMELT_DRAFT_MAX_FILES = 20

/**
 * 最小熔矿入口：校验 selectedFileIds（非空数组、每项非空字符串、trim、去重、数量上限）。
 * @returns {{ ok: true, fileIds: string[] } | { ok: false, status: number, code: string, message: string }}
 */
function normalizeSmeltDraftFileIds(body) {
  const raw = body && typeof body === 'object' ? body.selectedFileIds : undefined
  if (!Array.isArray(raw)) {
    return { ok: false, status: 400, code: 'invalid_body', message: 'selectedFileIds 须为非空数组。' }
  }
  const out = []
  const seen = new Set()
  for (let i = 0; i < raw.length; i++) {
    const x = raw[i]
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
    out.push(t)
  }
  if (out.length === 0) {
    return { ok: false, status: 400, code: 'invalid_body', message: '至少提供一个有效的文件 id。' }
  }
  if (out.length > SMELT_DRAFT_MAX_FILES) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_body',
      message: `selectedFileIds 去重后数量不能超过 ${SMELT_DRAFT_MAX_FILES}。`,
    }
  }
  return { ok: true, fileIds: out }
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

export function registerResearchRoutes(app) {
  const adminCfg = loadOpenClawAdminConfig(process.env)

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

  app.get('/api/research/jobs', async (req, res) => {
    try {
      const r = await listJobs(adminCfg)
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      const items = Array.isArray(r.data?.items) ? r.data.items : []
      const mapped = items.map((j) => ({
        id: String(j.id || j.jobId || '').trim(),
        name: String(j.name || '').trim(),
        enabled: Boolean(j.enabled ?? true),
        scheduleType: normalizeScheduleType(j.scheduleType || j?.schedule?.type),
        scheduleValue: String(j.scheduleValue || j?.schedule?.value || '').trim(),
        timezone: String(j.timezone || j.tz || 'Asia/Shanghai').trim(),
        openclawJobId: String(j.id || j.jobId || '').trim(),
        presetKey: String(j.preset || j.presetKey || 'ai_strategy_research_hourly').trim(),
        lastRunId: String(j.lastRunId || '').trim(),
        lastRunAt: j.lastRunAt || null,
        lastRunStatus: String(j.lastRunStatus || '').trim(),
        lastSummary: String(j.lastSummary || '').trim(),
        createdAt: String(j.createdAt || '').trim() || '',
        updatedAt: String(j.updatedAt || '').trim() || '',
      }))
      return ok(res, {
        items: mapped,
        total: Number(r.data?.total ?? mapped.length),
        offset: Number(r.data?.offset ?? 0),
        limit: Number(r.data?.limit ?? mapped.length),
        hasMore: Boolean(r.data?.hasMore ?? false),
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_list_error', msg)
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

      const r = await createJob(adminCfg, {
        presetKey,
        name,
        message,
        scheduleType,
        scheduleValue,
        timezone,
      })
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      const jobId = String(r.data?.jobId || r.data?.id || '').trim()
      return ok(res, {
        job: {
          id: jobId,
          name: String(r.data?.name || name).trim(),
          enabled: true,
          scheduleType,
          scheduleValue,
          timezone,
          openclawJobId: jobId,
          presetKey,
          lastRunId: '',
          lastRunAt: null,
          lastRunStatus: '',
          lastSummary: '',
          createdAt: '',
          updatedAt: '',
        },
        upstream: r.data,
      })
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

      const r = await updateJob(adminCfg, id, {
        ...(enabled !== undefined ? { enabled } : {}),
        ...(name ? { name } : {}),
        ...(scheduleType ? { scheduleType } : {}),
        ...(scheduleValue ? { scheduleValue } : {}),
        ...(timezone ? { timezone } : {}),
      })
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      return ok(res, { upstream: r.data })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_patch_error', msg)
    }
  })

  app.post('/api/research/jobs/:id/run', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const r = await runJob(adminCfg, id)
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      const norm = normalizeRunTriggerBody(r.data)
      return ok(res, {
        triggered: norm.triggered,
        accepted: norm.accepted,
        upstreamOk: norm.upstreamOk,
        ...(norm.runId ? { runId: norm.runId } : {}),
        upstream: norm.upstream,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_run_error', msg)
    }
  })

  /** 按需拉取单条 run 完整正文（透传 Admin，不裁剪 content） */
  app.get('/api/research/jobs/:jobId/runs/:runId/content', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      const runId = String(req.params.runId || '').trim()
      if (!jobId || !runId) {
        return bad(res, 400, 'invalid_params', 'jobId 与 runId 均不能为空。')
      }
      const r = await getRunContent(adminCfg, jobId, runId)
      if (!r.ok) {
        const st =
          r.error?.details && typeof r.error.details === 'object' && 'status' in r.error.details
            ? Number((r.error.details).status)
            : NaN
        const httpStatus = Number.isFinite(st) && st >= 400 && st < 600 ? st : 502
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
      const r = await listJobRawMdFiles(adminCfg, jobId)
      if (!r.ok) {
        const st =
          r.error?.details && typeof r.error.details === 'object' && 'status' in r.error.details
            ? Number(r.error.details.status)
            : NaN
        const httpStatus = Number.isFinite(st) && st >= 400 && st < 600 ? st : 502
        return bad(res, httpStatus, r.error.code, r.error.message, r.error.details)
      }
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_remote_raw_md_list_error', msg)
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
      const r = await getJobRawMdFileContent(adminCfg, jobId, fileId)
      if (!r.ok) {
        const st =
          r.error?.details && typeof r.error.details === 'object' && 'status' in r.error.details
            ? Number(r.error.details.status)
            : NaN
        const httpStatus = Number.isFinite(st) && st >= 400 && st < 600 ? st : 502
        return bad(res, httpStatus, r.error.code, r.error.message, r.error.details)
      }
      return ok(res, r.data ?? {})
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_remote_raw_md_content_error', msg)
    }
  })

  /**
   * 熔矿输入包组装（Phase 5）：校验 selectedFileIds 后，经 Admin 逐个拉取远端 md 正文并合并；
   * 不执行大模型、不持久化。
   * POST body: { selectedFileIds: string[] }
   */
  app.post('/api/research/jobs/:jobId/smelt-drafts', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) {
        return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      }
      const norm = normalizeSmeltDraftFileIds(req.body || {})
      if (!norm.ok) {
        return bad(res, norm.status, norm.code, norm.message)
      }

      const built = await buildSmeltInputPackage(adminCfg, jobId, norm.fileIds)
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
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_smelt_drafts_error', msg)
    }
  })

  /**
   * 最小熔炼草案执行（Phase 6/7）：body 含 selectedFileIds + smeltPromptProfileKey；按配方调用 LLM。
   * POST body: { selectedFileIds: string[], smeltPromptProfileKey: string }
   */
  app.post('/api/research/jobs/:jobId/smelt-executions', async (req, res) => {
    try {
      const jobId = String(req.params.jobId || '').trim()
      if (!jobId) {
        return bad(res, 400, 'invalid_params', 'jobId 不能为空。')
      }
      const norm = normalizeSmeltDraftFileIds(req.body || {})
      if (!norm.ok) {
        return bad(res, norm.status, norm.code, norm.message)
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

      const built = await buildSmeltInputPackage(adminCfg, jobId, norm.fileIds)
      if (!built.ok) {
        return bad(res, built.status, built.code, built.message, built.details)
      }
      const p = built.pkg

      const exec = await runMinimalSmeltProtocol({
        jobId: p.jobId,
        combinedContent: p.combinedContent,
        promptProfile: profile,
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

      return ok(res, {
        jobId: p.jobId,
        selectedCount: p.resolvedFiles.length,
        resolvedFiles: p.resolvedFiles,
        totalContentLength: p.totalContentLength,
        commonPatterns: exec.data.commonPatterns,
        promptGapHints: exec.data.promptGapHints,
        nextMiningQuestions: exec.data.nextMiningQuestions,
        smeltMarkdown: exec.data.smeltMarkdown,
        smeltPromptProfileKey: profile.key,
        smeltPromptProfileName: profile.name,
        smeltPromptProfileVersion: profile.version,
        smeltAnalysisLayer: profile.analysisLayer,
        smeltPromptProfileSnapshot,
        message: '已生成最小熔炼草案',
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_smelt_executions_error', msg)
    }
  })

  app.get('/api/research/jobs/:id/runs', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim()
      const limit = Number(req.query?.limit || 10)

      const r = await listRuns(adminCfg, id, limit)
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
      const r = await createRawMineArchive(req.body || {})
      if (!r.ok) {
        if (r.code === 'raw_mine_duplicate') {
          return bad(res, 409, r.code, r.message, r.details)
        }
        return bad(res, 400, r.code, r.message, r.details)
      }
      return ok(res, { archive: r.archive })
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
      const r = await deleteJob(adminCfg, id)
      if (!r.ok) return bad(res, 502, r.error.code, r.error.message, r.error.details)
      return ok(res, { upstream: r.data })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return bad(res, 500, 'research_delete_error', msg)
    }
  })
}

