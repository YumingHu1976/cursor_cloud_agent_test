import fs from 'node:fs/promises'
import path from 'node:path'

function pad2(n) {
  return String(n).padStart(2, '0')
}

/**
 * 项目展示名（可含中文），用于文件名：去掉路径非法字符，限制长度。
 * @param {string} name
 * @param {string} saveDir
 */
export function sanitizeProjectFileLabel(name, saveDir) {
  let t = String(name ?? '').trim()
  if (!t) t = String(saveDir ?? '').trim() || 'project'
  t = t.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim()
  t = t.replace(/\.+$/g, '')
  if (!t) t = String(saveDir ?? 'project').trim() || 'project'
  return t.slice(0, 60)
}

/**
 * 项目名 + 日期(YYYYMMDD) + 两位序号，同目录同日前自增（01–99）。
 * @param {{
 *  serverDataDir: string
 *  saveDir: string
 *  jobName: string
 *  pushedAtMs?: number
 * }} p
 */
export async function allocRawMineFilename(p) {
  const serverDataDir = String(p?.serverDataDir || '')
  const saveDir = String(p?.saveDir || '').trim()
  const label = sanitizeProjectFileLabel(p?.jobName, saveDir)
  const d = p?.pushedAtMs !== undefined && Number.isFinite(Number(p.pushedAtMs)) ? new Date(Number(p.pushedAtMs)) : new Date()
  const dateYmd = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`
  const rawDir = path.join(serverDataDir, 'research_projects', saveDir, 'raw')
  let files = []
  try {
    files = await fs.readdir(rawDir)
  } catch {
    files = []
  }
  const prefix = `${label}-${dateYmd}-`
  const suffix = '.md'
  let maxSeq = 0
  for (const f of files) {
    if (!f.startsWith(prefix) || !f.toLowerCase().endsWith(suffix)) continue
    const mid = f.slice(prefix.length, -suffix.length)
    const n = parseInt(mid, 10)
    if (Number.isFinite(n) && n >= 1 && n <= 99) maxSeq = Math.max(maxSeq, n)
  }
  const next = Math.min(maxSeq + 1, 99)
  return `${prefix}${String(next).padStart(2, '0')}${suffix}`
}

async function writeUtf8FileEnsureDir(filePathAbs, content) {
  await fs.mkdir(path.dirname(filePathAbs), { recursive: true })
  await fs.writeFile(filePathAbs, String(content ?? ''), 'utf8')
}

function assertSafeRawMdBasename(name) {
  const n = String(name || '').trim()
  if (!n) return { ok: false, code: 'invalid_filename', message: 'filename 不能为空。' }
  if (!n.toLowerCase().endsWith('.md')) {
    return { ok: false, code: 'invalid_filename', message: 'filename 必须以 .md 结尾。' }
  }
  if (n.includes('/') || n.includes('\\') || n.includes('..')) {
    return { ok: false, code: 'invalid_filename', message: 'filename 不能包含路径分隔符或 ..' }
  }
  return { ok: true, filename: n }
}

/**
 * 原矿落点：research_projects/<saveDir>/raw/<项目名-日期-序号>.md（不按 jobId 分子目录）。
 * @param {{
 *  serverDataDir: string
 *  jobId: string
 *  saveDir: string
 *  jobName?: string
 *  runId: string
 *  presetKey: string
 *  rawMarkdown: string
 *  source?: string
 *  pushedAtMs?: number
 *  stableBasename?: string
 * }} p
 */
export async function writeRawMineToProjectFolder(p) {
  const jobId = String(p?.jobId || '').trim()
  const saveDir = String(p?.saveDir || '').trim()
  const runId = String(p?.runId || '').trim()
  const presetKey = String(p?.presetKey || '').trim()
  const rawMarkdown = String(p?.rawMarkdown ?? '')
  if (!jobId) return { ok: false, code: 'invalid_job_id', message: 'jobId 不能为空。' }
  if (!saveDir) return { ok: false, code: 'missing_save_dir', message: 'saveDir 不能为空。' }
  if (!runId) return { ok: false, code: 'invalid_run_id', message: 'runId 不能为空。' }
  if (!presetKey) return { ok: false, code: 'invalid_preset_key', message: 'presetKey 不能为空。' }
  if (!rawMarkdown.trim()) return { ok: false, code: 'invalid_raw_markdown', message: 'rawMarkdown 不能为空。' }

  const relDir = path.join('research_projects', saveDir, 'raw')
  const relDirPosix = relDir.replace(/\\/g, '/')

  const stable = assertSafeRawMdBasename(p?.stableBasename)
  if (p?.stableBasename != null && String(p.stableBasename || '').trim()) {
    if (!stable.ok) return stable
    const filename = stable.filename
    const relFile = path.join(relDir, filename).replace(/\\/g, '/')
    const absFile = path.join(String(p?.serverDataDir || ''), relDir, filename)

    const next = rawMarkdown.trimEnd()
    let prev = ''
    try {
      prev = await fs.readFile(absFile, 'utf8')
    } catch {
      prev = ''
    }
    const prevTrim = prev.trimEnd()
    if (prevTrim === next) {
      return {
        ok: true,
        skipped: true,
        reason: 'identical',
        filename,
        relDir: relDirPosix,
        relFile,
        absFile,
      }
    }
    if (prevTrim && prevTrim.length >= next.length) {
      return {
        ok: true,
        skipped: true,
        reason: 'existing_not_shorter',
        filename,
        relDir: relDirPosix,
        relFile,
        absFile,
      }
    }

    await writeUtf8FileEnsureDir(absFile, rawMarkdown)
    return {
      ok: true,
      skipped: false,
      wrote: true,
      upgraded: Boolean(prevTrim) && next.length > prevTrim.length,
      filename,
      relDir: relDirPosix,
      relFile,
      absFile,
    }
  }

  const filename = await allocRawMineFilename({
    serverDataDir: String(p?.serverDataDir || ''),
    saveDir,
    jobName: String(p?.jobName ?? '').trim(),
    pushedAtMs: p?.pushedAtMs,
  })
  const relFile = path.join(relDir, filename).replace(/\\/g, '/')
  const absFile = path.join(String(p?.serverDataDir || ''), relDir, filename)
  await writeUtf8FileEnsureDir(absFile, rawMarkdown)
  return { ok: true, skipped: false, wrote: true, filename, relDir: relDirPosix, relFile, absFile }
}

