import fs from 'node:fs/promises'
import path from 'node:path'

function sanitizeFilenameBase(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

export function buildRawMineFilename({ title, presetKey, runId, pushedAtMs }) {
  const d = pushedAtMs ? new Date(Number(pushedAtMs)) : new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`
  const base = sanitizeFilenameBase(title) || sanitizeFilenameBase(presetKey) || 'raw-mine'
  const runShort =
    String(runId || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '')
      .slice(0, 14) || 'run'
  const rand = Math.random().toString(36).slice(2, 6)
  return `raw-${stamp}-${base}-${runShort}-${rand}.md`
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
 * 原矿唯一正确落点：research_projects/<saveDir>/jobs/<jobId>/raw/<filename>.md
 * @param {{
 *  serverDataDir: string
 *  jobId: string
 *  saveDir: string
 *  runId: string
 *  presetKey: string
 *  title?: string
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
  const title = typeof p?.title === 'string' ? p.title.trim() : ''
  const rawMarkdown = String(p?.rawMarkdown ?? '')
  if (!jobId) return { ok: false, code: 'invalid_job_id', message: 'jobId 不能为空。' }
  if (!saveDir) return { ok: false, code: 'missing_save_dir', message: 'saveDir 不能为空。' }
  if (!runId) return { ok: false, code: 'invalid_run_id', message: 'runId 不能为空。' }
  if (!presetKey) return { ok: false, code: 'invalid_preset_key', message: 'presetKey 不能为空。' }
  if (!rawMarkdown.trim()) return { ok: false, code: 'invalid_raw_markdown', message: 'rawMarkdown 不能为空。' }

  const relDir = path.join('research_projects', saveDir, 'jobs', jobId, 'raw')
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

  const filename = buildRawMineFilename({
    title,
    presetKey,
    runId,
    pushedAtMs: p?.pushedAtMs,
  })
  const relFile = path.join(relDir, filename).replace(/\\/g, '/')
  const absFile = path.join(String(p?.serverDataDir || ''), relDir, filename)
  await writeUtf8FileEnsureDir(absFile, rawMarkdown)
  return { ok: true, skipped: false, wrote: true, filename, relDir: relDirPosix, relFile, absFile }
}

