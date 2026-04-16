import fs from 'node:fs/promises'
import path from 'node:path'
import { homedir } from 'node:os'
import { logExecEvent } from './execLog.mjs'
import { setResearchRunBodyRelPath } from './researchRunBodyIndex.mjs'

/**
 * OpenClaw Agent 等写入的完整报告目录（绝对路径）。
 * - 环境变量 `AGENT_REPORT_DIR`：显式指定根目录。
 * - 未设置时：`<用户主目录>/.learnings`（`os.homedir()`，跨平台）。
 */
function resolveAgentReportRootAbs() {
  const fromEnv = String(process.env.AGENT_REPORT_DIR || '').trim()
  if (fromEnv) return path.resolve(fromEnv)
  return path.resolve(path.join(homedir(), '.learnings'))
}

/**
 * 扫描候选目录：
 * - `rel`：相对 `serverDataDir` 的 `research_projects/.../raw`（及历史兼容路径）。
 * - `absDir`：Agent 报告根（绝对路径），与 Story Forge 数据目录分离。
 *
 * @returns {({ key: string, rel: string } | { key: string, absDir: string })[]}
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
  strategies.push({
    key: 'agent_report',
    absDir: resolveAgentReportRootAbs(),
  })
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

function parseRunIdFromFrontMatter(headText) {
  const s = String(headText || '')
  // YAML front-matter: ---
  // runId: run-...
  // ---
  if (!s.startsWith('---')) return ''
  const lines = s.split(/\r?\n/)
  if (!lines.length || lines[0].trim() !== '---') return ''
  for (let i = 1; i < Math.min(lines.length, 80); i++) {
    const line = lines[i]
    if (line && line.trim() === '---') break
    const m = /^\s*(runId|run_id)\s*:\s*(.+?)\s*$/.exec(String(line || ''))
    if (m) return String(m[2] || '').trim().replace(/^["']|["']$/g, '')
  }
  return ''
}

function parseRunTimestampMsFromRunId(runId) {
  const s = String(runId || '').trim()
  const m = /^run-(\d{10,})-/.exec(s)
  if (!m) return NaN
  const n = Number(m[1])
  return Number.isFinite(n) ? n : NaN
}

function isRawScanDebugEnabled() {
  const v = String(process.env.DEBUG_RAW_SCAN || '').trim().toLowerCase()
  return v === '1' || v === 'true' || v === 'yes'
}

/**
 * 本地 raw + Agent 报告目录扫描 + mtime 兜底。
 * @returns {Promise<{ ok: true, data: Record<string, unknown> } | null>}
 */
async function scanRawDir(ctx) {
  const { jobId: j, runId: r, serverDataDir, saveDir, openclawJobId: ocid, localJob, trace, missReasons } = ctx
  const dbg = isRawScanDebugEnabled()
  const dlog = (...args) => {
    if (dbg) console.debug('[scan]', ...args)
  }

  const strategies = buildLocalRawFolderStrategies(saveDir, j, ocid)
  const candidates = []
  let scanFileCount = 0
  let scanDirCount = 0
  for (const s of strategies) {
    const isAgent = 'absDir' in s && typeof s.absDir === 'string' && String(s.absDir).trim()
    const absDir = isAgent ? path.resolve(s.absDir) : absFromRel(serverDataDir, s.rel)
    const baseRoot = isAgent ? path.resolve(s.absDir) : path.resolve(String(serverDataDir || ''))
    const sourceDir = isAgent ? 'agent_report' : 'raw'
    let names = []
    try {
      names = await fs.readdir(absDir)
    } catch {
      continue
    }
    const mdNames = names.filter(
      (n) =>
        n.toLowerCase().endsWith('.md') && !n.includes('..') && !n.includes('/') && !n.includes('\\'),
    )
    dlog('target dir:', absDir, 'source_dir:', sourceDir, 'files found:', mdNames.length)
    scanDirCount += 1
    for (const n of mdNames) {
      const absFile = path.join(absDir, n)
      try {
        const resolvedFile = path.resolve(absFile)
        // 修复 Windows 盘根路径下的 startsWith 误判，同时严格防范路径穿越
        const relPath = path.relative(baseRoot, resolvedFile)
        if (relPath.startsWith('..') || path.isAbsolute(relPath)) continue
        const st = await fs.stat(absFile)
        if (!st.isFile()) continue
        dlog('checking', n, 'mtime:', st.mtimeMs, 'size:', st.size, 'source_dir:', sourceDir)
        const relPosix = isAgent
          ? path.join('agent_report', n).replace(/\\/g, '/')
          : path.join(s.rel, n).replace(/\\/g, '/')
        candidates.push({ abs: absFile, rel: relPosix, mtime: st.mtimeMs, sourceDir })
        scanFileCount += 1
      } catch {
        /* */
      }
    }
  }
  candidates.sort((a, b) => b.mtime - a.mtime)
  let scanMatched = 0
  let scanFrontMatterMatched = 0
  const runTs = parseRunTimestampMsFromRunId(r)
  for (const c of candidates) {
    try {
      const text = await fs.readFile(c.abs, 'utf8')
      const head = String(text || '').slice(0, 8192)
      const fmRunId = parseRunIdFromFrontMatter(head)
      const matchedByFrontMatter = fmRunId && fmRunId === r
      const matchedByContent = String(text || '').includes(r)
      if (matchedByFrontMatter || matchedByContent) {
        scanMatched += 1
        if (matchedByFrontMatter) scanFrontMatterMatched += 1
        const diskTxt = String(text || '').trim()
        if (!diskTxt) continue
        logContentSource(j, r, 'local_file', {
          contentLength: diskTxt.length,
          localRel: c.rel,
          source_dir: c.sourceDir,
          via: matchedByFrontMatter ? 'raw_dir_scan_front_matter' : 'raw_dir_scan',
        })
        try {
          if (c.sourceDir === 'raw') await setResearchRunBodyRelPath(j, r, c.rel)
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
            details: {
              via: matchedByFrontMatter ? 'raw_dir_scan_front_matter' : 'raw_dir_scan',
              source_dir: c.sourceDir,
              localRel: c.rel,
              diffMs: undefined,
            },
          },
        }
      }
    } catch {
      /* */
    }
  }
  trace('info', 'scan.done', {
    scannedDirs: scanDirCount,
    scannedFiles: scanFileCount,
    matchedByContent: scanMatched,
    matchedByFrontMatter: scanFrontMatterMatched,
  })

  if (scanFileCount && !scanMatched && candidates.length) {
    if (Number.isFinite(runTs)) {
      let best = null
      let bestDiff = Infinity
      for (const c of candidates) {
        const diff = Math.abs(Number(c.mtime) - Number(runTs))
        if (diff <= 60_000 && diff < bestDiff) {
          best = c
          bestDiff = diff
        }
      }
      if (best) {
        try {
          const text = await fs.readFile(best.abs, 'utf8')
          const diskTxt = String(text || '').trim()
          if (diskTxt) {
            dlog('fallback hit via', 'raw_dir_scan_mtime_close', 'diffMs:', bestDiff, 'picked:', best.rel)
            trace('warn', 'scan.fallback.pick', {
              mode: 'mtime_close_to_run_ts',
              pickedRel: best.rel,
              diffMs: bestDiff,
            })
            logContentSource(j, r, 'local_file', {
              contentLength: diskTxt.length,
              localRel: best.rel,
              source_dir: best.sourceDir,
              via: 'raw_dir_scan_mtime_close',
              diffMs: bestDiff,
            })
            try {
              if (best.sourceDir === 'raw') await setResearchRunBodyRelPath(j, r, best.rel)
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
                details: {
                  via: 'raw_dir_scan_mtime_close',
                  source_dir: best.sourceDir,
                  localRel: best.rel,
                  diffMs: bestDiff,
                },
              },
            }
          }
        } catch {
          /* fall through */
        }
      }
    }

    const newest = candidates[0]
    if (newest) {
      try {
        const text = await fs.readFile(newest.abs, 'utf8')
        const diskTxt = String(text || '').trim()
        if (diskTxt) {
          dlog('fallback hit via', 'raw_dir_scan_mtime_latest', 'picked:', newest.rel)
          trace('warn', 'scan.fallback.pick', { mode: 'mtime_latest', pickedRel: newest.rel })
          logContentSource(j, r, 'local_file', {
            contentLength: diskTxt.length,
            localRel: newest.rel,
            source_dir: newest.sourceDir,
            via: 'raw_dir_scan_mtime_latest',
          })
          try {
            if (newest.sourceDir === 'raw') await setResearchRunBodyRelPath(j, r, newest.rel)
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
              details: {
                via: 'raw_dir_scan_mtime_latest',
                source_dir: newest.sourceDir,
                localRel: newest.rel,
                diffMs: undefined,
              },
            },
          }
        }
      } catch {
        /* fall through */
      }
    }
  }

  missReasons.push(
    scanFileCount ? (scanMatched ? 'scan_matched_but_empty' : 'scan_content_mismatch') : 'scan_no_files',
  )
  return null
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
  } = deps

  const j = String(jobId || '').trim()
  const r = String(runId || '').trim()
  if (!j || !r) {
    return { ok: false, status: 400, code: 'invalid_params', message: 'jobId 与 runId 均不能为空。' }
  }

  const missReasons = []
  const trace = (level, step, data = {}) => {
    const payload = { jobId: j, runId: r, step, ...data }
    // eslint-disable-next-line no-console
    if (level === 'warn') console.warn('[research.run_content.trace]', payload)
    // eslint-disable-next-line no-console
    else console.info('[research.run_content.trace]', payload)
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
  missReasons.push('archive_miss')

  const tryReadRelAsLocalFile = async (rel, summary, sourceTag) => {
    const relPosix = String(rel || '').trim().replace(/\\/g, '/')
    if (!relPosix || relPosix.includes('..')) return null
    try {
      trace('info', 'local_file.try', { via: sourceTag, rel: relPosix })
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
      // 关键：读不到文件时暴露路径与错误码，便于判断“索引命中但文件不存在/权限”
      try {
        const abs = absFromRel(serverDataDir, relPosix)
        const baseRoot = path.resolve(String(serverDataDir || ''))
        const resolvedFile = path.resolve(abs)
        if (!resolvedFile.startsWith(baseRoot + path.sep) && resolvedFile !== baseRoot) {
          trace('warn', 'local_file.fail', { via: sourceTag, rel: relPosix, reason: 'path_outside_root' })
        } else {
          const st = await fs.stat(abs)
          trace('warn', 'local_file.fail', {
            via: sourceTag,
            rel: relPosix,
            reason: st && st.isFile && st.isFile() ? 'read_failed' : 'not_a_file',
          })
        }
      } catch (e) {
        trace('warn', 'local_file.fail', {
          via: sourceTag,
          rel: relPosix,
          errorCode: e && typeof e === 'object' && 'code' in e ? e.code : undefined,
          error: e instanceof Error ? e.message : String(e),
        })
      }
      return null
    }
  }

  let localJob = null
  try {
    localJob = await getLocalResearchJob(j)
  } catch {
    localJob = null
  }

  // 2a) 本地 raw 目录扫描优先（Worker 落盘 .md 与 Admin /runs/.../content 解耦后的主路径）
  if (localJob) {
    const saveDir = String(localJob.saveDir || '').trim()
    const ocid = String(localJob.openclawJobId || '').trim()
    trace('info', 'scan.start', {
      phase: 'primary_local_raw',
      saveDir: saveDir || '',
      openclawJobId: ocid || '',
    })
    if (saveDir && r.length >= 6) {
      const scanned = await scanRawDir({
        jobId: j,
        runId: r,
        serverDataDir,
        saveDir,
        openclawJobId: ocid,
        localJob,
        trace,
        missReasons,
      })
      if (scanned) return scanned
    } else {
      missReasons.push('scan_not_applicable')
    }
  } else {
    trace('warn', 'local_job.miss')
    missReasons.push('local_job_missing')
  }

  // 2b) researchRunBodyIndex（精确映射，次于扫描以避免“索引陈旧指向已删文件”长期占优）
  trace('info', 'index.lookup.start')
  const idxRel = await getResearchRunBodyRelPath(j, r)
  if (idxRel) {
    trace('info', 'index.lookup.hit', { rel: String(idxRel) })
    const out = await tryReadRelAsLocalFile(idxRel, '', 'body_index')
    if (out) return out
    missReasons.push('index_hit_but_unreadable')
  } else {
    trace('info', 'index.lookup.miss')
    missReasons.push('index_missing')
  }

  if (localJob) {
    const execRun = String(localJob.execRunId || '').trim()
    const execRel = String(localJob.execRawFilePath || '').trim().replace(/\\/g, '/')
    trace('info', 'exec.check', { execRunId: execRun || '', execRawFilePath: execRel || '' })
    if (execRel && r && execRun === r) {
      const summary = String(localJob.lastSummary || '').trim()
      const out = await tryReadRelAsLocalFile(execRel, summary, 'exec_raw_file')
      if (out) return out
      missReasons.push('exec_hit_but_unreadable')
    } else {
      missReasons.push('exec_not_applicable')
    }

    let audit = null
    try {
      audit = await getLatestIngestAudit(j)
    } catch {
      audit = null
    }
    trace('info', 'audit.check', {
      auditFound: Boolean(audit),
      auditRunId: audit ? String(audit.runId || '').trim() : '',
      auditRel: audit ? String(audit.relativeFilePath || '').trim() : '',
    })
    if (audit && String(audit.runId || '').trim() === r) {
      const relA = String(audit.relativeFilePath || '').trim().replace(/\\/g, '/')
      if (relA) {
        const summary =
          typeof audit.presetKey === 'string'
            ? String(audit.presetKey).trim()
            : String(localJob.lastSummary || '').trim()
        const out = await tryReadRelAsLocalFile(relA, summary, 'ingest_audit')
        if (out) return out
        missReasons.push('audit_hit_but_unreadable')
      } else {
        missReasons.push('audit_missing_rel')
      }
    } else {
      missReasons.push('audit_not_applicable')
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
  missReasons.push('list_output_miss')

  // 4) 架构级降级：不再调用 Admin GET .../runs/:runId/content 传输正文（与 Worker 独立落盘 .md 解耦，避免稳定 404）
  if (rr.needsProvision) {
    return {
      ok: false,
      status: 400,
      code: 'job_not_provisioned',
      message: '该任务尚未在执行层创建（openclawJobId 为空）；请先手动运行一次以初始化执行层。',
    }
  }
  trace('warn', 'run_body.unresolved', { miss_reason: missReasons.join(',') })
  return {
    ok: false,
    status: 404,
    code: 'local_run_body_not_found',
    message:
      '未在本机 raw、索引、exec 落点、ingest 审计或 listRuns.outputText 中解析到该 run 的正文。Admin GET /runs/:runId/content 已停用；请确认 ingest 已落盘或检查 saveDir/raw 目录。',
    details: {
      missReason: missReasons.join(','),
      openclawJobId: String(rr.openclawJobId || '').trim(),
      hint: '若 Worker 与 Story Forge 非同机，请确保 ingest 回调指向本服务且 server/data 下存在对应 md。',
    },
  }
}
