import fs from 'node:fs/promises'
import path from 'node:path'
import { httpStatusFromOpenClawError } from './openclawAdminClient.mjs'
import { logExecEvent } from './execLog.mjs'
import { setResearchRunBodyRelPath } from './researchRunBodyIndex.mjs'

/**
 * 与 researchApi 内 buildLocalRawFolderStrategies 对齐：本机原矿 raw 目录候选。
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

function absFromRel(serverDataDir, rel) {
  const r = String(rel || '').trim().replace(/\\/g, '/')
  if (!r) return ''
  return path.join(String(serverDataDir || ''), r.split('/').join(path.sep))
}

function logContentSource(jobId, runId, contentSource, extra = {}) {
  logExecEvent('info', 'research.run_content.source', {
    jobId,
    runId,
    contentSource,
    ...extra,
  })
}

/**
 * @param {{
 *   jobId: string
 *   runId: string
 *   serverDataDir: string
 *   findRawMineArchiveByJobRun: (jobId: string, runId: string) => Promise<any | null>
 *   getResearchRunBodyRelPath: (jobId: string, runId: string) => Promise<string | null>
 *   getLocalResearchJob: (jobId: string) => Promise<any | null>
 *   getLatestIngestAudit: (jobId: string) => Promise<any | null>
 *   listRunsOpenclaw: (openclawJobId: string, limit: number) => Promise<any>
 *   resolveOpenclawJobId: (jobId: string) => Promise<{ ok: boolean, status?: number, code?: string, message?: string, openclawJobId?: string, needsProvision?: boolean }>
 *   getRunContentOpenclaw: (openclawJobId: string, runId: string) => Promise<any>
 * }} deps
 * @returns {Promise<{ ok: true, data: Record<string, unknown> } | { ok: false, status: number, code: string, message: string, details?: unknown }>}
 */
export async function resolveResearchRunContent(deps) {
  const {
    jobId,
    runId,
    serverDataDir,
    findRawMineArchiveByJobRun,
    getResearchRunBodyRelPath,
    getLocalResearchJob,
    getLatestIngestAudit,
    listRunsOpenclaw,
    resolveOpenclawJobId,
    getRunContentOpenclaw,
  } = deps

  const j = String(jobId || '').trim()
  const r = String(runId || '').trim()
  if (!j || !r) {
    return { ok: false, status: 400, code: 'invalid_params', message: 'jobId 与 runId 均不能为空。' }
  }

  // 1) RawMineArchive（rawMarkdown 或档案上的 rawFilePath）
  try {
    const arch = await findRawMineArchiveByJobRun(j, r)
    let txt =
      arch && typeof arch.rawMarkdown === 'string' ? String(arch.rawMarkdown).trim() : ''
    if (!txt && arch && typeof arch.rawFilePath === 'string' && arch.rawFilePath.trim()) {
      const rel = String(arch.rawFilePath).trim().replace(/\\/g, '/')
      try {
        const abs = absFromRel(serverDataDir, rel)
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
      logContentSource(j, r, 'archive', { contentLength: txt.length })
      return {
        ok: true,
        data: {
          ok: true,
          jobId: j,
          runId: r,
          summary,
          content: txt,
          contentSource: 'archive',
          contentLength: txt.length,
        },
      }
    }
  } catch {
    /* continue */
  }

  const tryReadRelAsLocalFile = async (rel, summary, sourceTag) => {
    const relPosix = String(rel || '').trim().replace(/\\/g, '/')
    if (!relPosix || relPosix.includes('..')) return null
    try {
      const abs = absFromRel(serverDataDir, relPosix)
      const baseRoot = path.resolve(String(serverDataDir || ''))
      const resolvedFile = path.resolve(abs)
      if (!resolvedFile.startsWith(baseRoot + path.sep) && resolvedFile !== baseRoot) return null
      const body = await fs.readFile(abs, 'utf8')
      const diskTxt = String(body || '').trim()
      if (!diskTxt) return null
      logContentSource(j, r, 'local_file', { contentLength: diskTxt.length, localRel: relPosix, via: sourceTag })
      // 索引已命中时不必回写；audit/scan/exec 命中则补写索引便于下次直跳。
      if (sourceTag !== 'body_index') {
        try {
          await setResearchRunBodyRelPath(j, r, relPosix)
        } catch {
          /* ignore backfill */
        }
      }
      return {
        ok: true,
        data: {
          ok: true,
          jobId: j,
          runId: r,
          summary: String(summary || '').trim(),
          content: diskTxt,
          contentSource: 'local_file',
          contentLength: diskTxt.length,
        },
      }
    } catch {
      return null
    }
  }

  // 2) research_projects/<saveDir>/raw/… — 索引、exec 落点、ingest audit、目录扫描
  const idxRel = await getResearchRunBodyRelPath(j, r)
  if (idxRel) {
    const out = await tryReadRelAsLocalFile(idxRel, '', 'body_index')
    if (out) return out
  }

  let localJob = null
  try {
    localJob = await getLocalResearchJob(j)
  } catch {
    localJob = null
  }

  if (localJob) {
    const execRun = String(localJob.execRunId || '').trim()
    const execRel = String(localJob.execRawFilePath || '').trim().replace(/\\/g, '/')
    if (execRel && r && execRun === r) {
      const summary = String(localJob.lastSummary || '').trim()
      const out = await tryReadRelAsLocalFile(execRel, summary, 'exec_raw_file')
      if (out) return out
    }

    let audit = null
    try {
      audit = await getLatestIngestAudit(j)
    } catch {
      audit = null
    }
    if (audit && String(audit.runId || '').trim() === r) {
      const relA = String(audit.relativeFilePath || '').trim().replace(/\\/g, '/')
      if (relA) {
        const summary =
          typeof audit.presetKey === 'string'
            ? String(audit.presetKey).trim()
            : String(localJob.lastSummary || '').trim()
        const out = await tryReadRelAsLocalFile(relA, summary, 'ingest_audit')
        if (out) return out
      }
    }

    const saveDir = String(localJob.saveDir || '').trim()
    const ocid = String(localJob.openclawJobId || '').trim()
    if (saveDir && r.length >= 6) {
      const strategies = buildLocalRawFolderStrategies(saveDir, j, ocid)
      const candidates = []
      for (const s of strategies) {
        const absDir = absFromRel(serverDataDir, s.rel)
        let names = []
        try {
          names = await fs.readdir(absDir)
        } catch {
          continue
        }
        for (const n of names) {
          if (!n.toLowerCase().endsWith('.md')) continue
          if (n.includes('..') || n.includes('/') || n.includes('\\')) continue
          const absFile = path.join(absDir, n)
          try {
            const baseRoot = path.resolve(String(serverDataDir || ''))
            const resolvedFile = path.resolve(absFile)
            if (!resolvedFile.startsWith(baseRoot + path.sep) && resolvedFile !== baseRoot) continue
            const st = await fs.stat(absFile)
            if (!st.isFile()) continue
            const relPosix = path.join(s.rel, n).replace(/\\/g, '/')
            candidates.push({ abs: absFile, rel: relPosix, mtime: st.mtimeMs })
          } catch {
            /* */
          }
        }
      }
      candidates.sort((a, b) => b.mtime - a.mtime)
      for (const c of candidates) {
        try {
          const text = await fs.readFile(c.abs, 'utf8')
          if (text.includes(r)) {
            const diskTxt = String(text || '').trim()
            if (!diskTxt) continue
            logContentSource(j, r, 'local_file', {
              contentLength: diskTxt.length,
              localRel: c.rel,
              via: 'raw_dir_scan',
            })
            try {
              await setResearchRunBodyRelPath(j, r, c.rel)
            } catch {
              /* */
            }
            return {
              ok: true,
              data: {
                ok: true,
                jobId: j,
                runId: r,
                summary: String(localJob.lastSummary || '').trim(),
                content: diskTxt,
                contentSource: 'local_file',
                contentLength: diskTxt.length,
              },
            }
          }
        } catch {
          /* */
        }
      }
    }
  }

  // 3) listRuns.outputText
  let rr = null
  try {
    rr = await resolveOpenclawJobId(j)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, status: 500, code: 'research_run_content_error', message: msg }
  }
  if (!rr.ok) {
    return { ok: false, status: rr.status || 500, code: rr.code || 'error', message: rr.message || '' }
  }
  if (!rr.needsProvision && rr.openclawJobId) {
    try {
      const lr = await listRunsOpenclaw(rr.openclawJobId, 500)
      if (lr && lr.ok && lr.data) {
        const rows = Array.isArray(lr.data.runs) ? lr.data.runs : []
        const row = rows.find((x) => x && String(x.runId || '').trim() === r) || null
        const ot = row && typeof row.outputText === 'string' ? String(row.outputText).trim() : ''
        if (ot) {
          const summary =
            row && typeof row.summary === 'string' && row.summary.trim() ? row.summary.trim() : ''
          logContentSource(j, r, 'list_output', { contentLength: ot.length })
          return {
            ok: true,
            data: {
              ok: true,
              jobId: j,
              runId: r,
              summary,
              content: ot,
              contentSource: 'list_output',
              contentLength: ot.length,
            },
          }
        }
      }
    } catch {
      /* fall through */
    }
  }

  // 4) OpenClaw Admin /runs/:runId/content（仅本机均未命中时）
  if (rr.needsProvision) {
    return {
      ok: false,
      status: 400,
      code: 'job_not_provisioned',
      message: '该任务尚未在执行层创建（openclawJobId 为空）；请先手动运行一次以初始化执行层。',
    }
  }
  let upstream = null
  try {
    upstream = await getRunContentOpenclaw(rr.openclawJobId, r)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return { ok: false, status: 500, code: 'research_run_content_error', message: msg }
  }
  if (!upstream.ok) {
    return {
      ok: false,
      status: httpStatusFromOpenClawError(upstream.error),
      code: upstream.error?.code || 'openclaw_error',
      message: upstream.error?.message || 'OpenClaw 拉取失败。',
      details: upstream.error?.details,
    }
  }
  const payload =
    upstream.data && typeof upstream.data === 'object' ? { ...upstream.data } : { ok: true, jobId: j, runId: r }
  const merged = {
    ...payload,
    jobId: j,
    runId: r,
    contentSource: 'openclaw_fallback',
  }
  const len =
    typeof merged.content === 'string'
      ? merged.content.length
      : typeof merged.markdown === 'string'
        ? merged.markdown.length
        : typeof merged.body === 'string'
          ? merged.body.length
          : 0
  logContentSource(j, r, 'openclaw_fallback', { contentLength: len })
  return { ok: true, data: merged }
}
