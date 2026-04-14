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

  const filename = buildRawMineFilename({
    title,
    presetKey,
    runId,
    pushedAtMs: p?.pushedAtMs,
  })
  const relDir = path.join('research_projects', saveDir, 'jobs', jobId, 'raw')
  const relFile = path.join(relDir, filename).replace(/\\/g, '/')
  const absFile = path.join(String(p?.serverDataDir || ''), relDir, filename)
  await writeUtf8FileEnsureDir(absFile, rawMarkdown)
  return { ok: true, filename, relDir: relDir.replace(/\\/g, '/'), relFile, absFile }
}

