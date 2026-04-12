/**
 * CorpusSource：本地目录枚举、朴素关键词检索、熔炼前安全读文件。
 */
import fs from 'node:fs/promises'
import path from 'node:path'

const MAX_WALK_ENTRIES = 2500
const MAX_READ_FOR_QUERY = 120_000
const MAX_READ_FOR_SMELT = 60_000
const SNIPPET_LEN = 420
const DEFAULT_INCLUDES = ['**/*.md', '**/*.txt', '**/*.json']

function posixRel(p) {
  return String(p || '').split(path.sep).join('/')
}

/** @param {string} rootAbs 已 resolve 的根目录 */
export function isPathUnderRoot(rootAbs, targetAbs) {
  const root = path.resolve(rootAbs)
  const target = path.resolve(targetAbs)
  if (root === target) return true
  const rel = path.relative(root, target)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function matchSimpleGlob(relPosix, pattern) {
  const r = relPosix.toLowerCase()
  const p = pattern.replace(/\\/g, '/').toLowerCase().trim()
  if (!p) return false
  if (p === '**/*') return true
  if (p.startsWith('**/')) {
    const suf = p.slice(3)
    if (suf.startsWith('*.')) {
      return r.endsWith(suf.slice(1).toLowerCase())
    }
    return r.endsWith(`/${suf}`) || r === suf
  }
  if (p.startsWith('*.')) return r.endsWith(p.slice(1))
  return r === p || r.endsWith(`/${p}`)
}

function matchesAny(rel, globs) {
  if (!globs.length) return DEFAULT_INCLUDES.some((g) => matchSimpleGlob(rel, g))
  return globs.some((g) => matchSimpleGlob(rel, g))
}

function excluded(rel, globs) {
  if (!globs.length) return false
  return globs.some((g) => matchSimpleGlob(rel, g))
}

/**
 * @param {string} rootAbs
 * @returns {Promise<{ rel: string, full: string }[]>}
 */
async function collectFiles(rootAbs, cap) {
  const out = []
  async function walk(dir) {
    if (out.length >= cap) return
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const ent of entries) {
      if (out.length >= cap) return
      if (ent.name === '.git' || ent.name === 'node_modules') continue
      const full = path.join(dir, ent.name)
      if (!isPathUnderRoot(rootAbs, full)) continue
      if (ent.isDirectory()) {
        await walk(full)
      } else if (ent.isFile()) {
        out.push({ full, rel: posixRel(path.relative(rootAbs, full)) })
      }
    }
  }
  await walk(rootAbs)
  return out
}

function tokenizeQuery(q) {
  return String(q || '')
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .filter((x) => x.length >= 2)
}

function countFilenameHits(fileName, tokens) {
  if (!tokens.length) return 0
  const f = String(fileName || '').toLowerCase()
  let n = 0
  for (const t of tokens) {
    if (f.includes(t)) n += 1
  }
  return n
}

function countBodyHits(text, tokens) {
  if (!tokens.length) return 0
  const body = String(text || '').toLowerCase()
  let total = 0
  for (const w of tokens) {
    let i = 0
    while (i < body.length) {
      const j = body.indexOf(w, i)
      if (j === -1) break
      total += 1
      i = j + Math.max(1, w.length)
    }
  }
  return total
}

function headSnippetHit(text, queryRaw) {
  const q = String(queryRaw || '').trim().toLowerCase()
  if (!q) return false
  const head = String(text || '').slice(0, 200).toLowerCase()
  const frag = q.slice(0, Math.min(48, q.length))
  return frag.length >= 2 && head.includes(frag)
}

function matchReasonFrom(emptyQuery, fnHits, bodyHits, headHit) {
  if (emptyQuery) return '无关键词·按修改时间与路径排序'
  if (fnHits > 0 && bodyHits > 0) return '文件名+正文同时命中'
  if (fnHits > 0) return '文件名命中'
  if (bodyHits > 1) return '正文多次命中'
  if (bodyHits === 1) return '正文命中'
  if (headHit) return '片段靠前命中'
  return '按路径回退排序'
}

function compareCorpusRows(a, b) {
  if (a.emptyQuery && b.emptyQuery) {
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs
    return a.path.localeCompare(b.path)
  }
  if (b.fnHits !== a.fnHits) return b.fnHits - a.fnHits
  if (b.bodyHits !== a.bodyHits) return b.bodyHits - a.bodyHits
  if (b.headHit !== a.headHit) return b.headHit - a.headHit
  if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs
  return a.path.localeCompare(b.path)
}

function snippetAround(text, query, maxLen) {
  const t = String(text || '')
  const q = String(query || '')
    .trim()
  if (!t) return ''
  if (!q) return t.slice(0, maxLen) + (t.length > maxLen ? '…' : '')
  const idx = t.toLowerCase().indexOf(q.slice(0, 24).toLowerCase())
  if (idx === -1) return t.slice(0, maxLen) + (t.length > maxLen ? '…' : '')
  const start = Math.max(0, idx - 80)
  const slice = t.slice(start, start + maxLen)
  return (start > 0 ? '…' : '') + slice + (start + maxLen < t.length ? '…' : '')
}

/**
 * @param {object} source normalize 后的 CorpusSource
 * @param {{ query: string, limit: number }} opts
 */
export async function queryCorpusSource(source, opts) {
  const rootAbs = path.resolve(String(source?.rootPath || ''))
  const query = String(opts?.query || '').trim()
  const limit = Math.min(50, Math.max(1, Number(opts?.limit) || 10))
  const maxList = Math.min(500, Math.max(20, Number(source?.maxFiles) || 80) * 3)

  let st
  try {
    st = await fs.stat(rootAbs)
  } catch {
    return { ok: false, status: 400, code: 'corpus_root_unreadable', message: 'rootPath 不可读或不存在。' }
  }
  if (!st.isDirectory()) {
    return { ok: false, status: 400, code: 'corpus_root_not_dir', message: 'rootPath 不是目录。' }
  }

  const includes = Array.isArray(source.includeGlobs) && source.includeGlobs.length ? source.includeGlobs : []
  const excludes = Array.isArray(source.excludeGlobs) ? source.excludeGlobs : []

  const all = await collectFiles(rootAbs, MAX_WALK_ENTRIES)
  const matched = []
  for (const { full, rel } of all) {
    if (!matchesAny(rel, includes)) continue
    if (excluded(rel, excludes)) continue
    matched.push({ full, rel })
    if (matched.length >= maxList) break
  }

  const tokens = tokenizeQuery(query)
  const emptyQuery = tokens.length === 0

  const rows = []
  for (const { full, rel } of matched) {
    let mtimeMs = 0
    try {
      const stf = await fs.stat(full)
      mtimeMs = Number(stf.mtimeMs) || 0
    } catch {
      mtimeMs = 0
    }
    let text = ''
    try {
      const buf = await fs.readFile(full, 'utf8')
      text = buf.slice(0, MAX_READ_FOR_QUERY)
    } catch {
      continue
    }
    const fileName = path.basename(full)
    const fnHits = countFilenameHits(fileName, tokens)
    const bodyHits = countBodyHits(text, tokens)
    const headHit = headSnippetHit(text, query)
    const snippet = snippetAround(text, query, SNIPPET_LEN)
    const matchReason = matchReasonFrom(emptyQuery, fnHits, bodyHits, headHit)
    rows.push({
      path: rel,
      fileName,
      snippet,
      mtimeMs,
      fnHits,
      bodyHits,
      headHit: headHit ? 1 : 0,
      emptyQuery,
      matchReason,
    })
  }

  rows.sort(compareCorpusRows)
  const top = rows.slice(0, limit)
  const n = top.length || 1
  const items = top.map((x, idx) => ({
    path: x.path,
    fileName: x.fileName,
    snippet: x.snippet,
    score: Math.round(((n - idx) / n) * 1000) / 1000,
    matchReason: x.matchReason,
  }))
  return { ok: true, items }
}

/**
 * @param {object} source
 * @param {string[]} relativePaths 必须为 corpus 根下相对路径
 */
export async function readCorpusFilesForSmelt(source, relativePaths) {
  const rootAbs = path.resolve(String(source?.rootPath || ''))
  let st
  try {
    st = await fs.stat(rootAbs)
  } catch {
    return { ok: false, status: 400, code: 'corpus_root_unreadable', message: 'rootPath 不可读或不存在。' }
  }
  if (!st.isDirectory()) {
    return { ok: false, status: 400, code: 'corpus_root_not_dir', message: 'rootPath 不是目录。' }
  }

  const files = []
  for (const relRaw of relativePaths) {
    const rel = posixRel(String(relRaw || '').trim())
    if (!rel || rel.includes('..')) {
      return { ok: false, status: 400, code: 'invalid_corpus_path', message: '非法相对路径。' }
    }
    const full = path.resolve(rootAbs, rel)
    if (!isPathUnderRoot(rootAbs, full)) {
      return { ok: false, status: 400, code: 'path_traversal', message: '路径不允许超出语料根目录。' }
    }
    let content = ''
    try {
      content = await fs.readFile(full, 'utf8')
    } catch {
      return { ok: false, status: 400, code: 'corpus_file_unreadable', message: `无法读取：${rel}` }
    }
    if (content.length > MAX_READ_FOR_SMELT) {
      content = `${content.slice(0, MAX_READ_FOR_SMELT)}\n\n…（已截断至 ${MAX_READ_FOR_SMELT} 字符）`
    }
    files.push({
      relPath: rel,
      name: path.basename(full) || rel,
      content,
    })
  }
  return { ok: true, sourceKey: String(source.key || '').trim(), files }
}
