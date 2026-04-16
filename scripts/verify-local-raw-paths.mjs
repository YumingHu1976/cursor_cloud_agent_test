/**
 * 本地路径探测：打印 research_projects 根、各 saveDir/raw、.md 与索引文件状态。
 * 在 Cursor 终端中运行（项目根目录）：
 *   node scripts/verify-local-raw-paths.mjs
 * 可选：
 *   set DEBUG=1 && node scripts/verify-local-raw-paths.mjs   （Windows: set DEBUG=1& node ...）
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')

async function tryLoadDotEnv() {
  const p = path.join(projectRoot, '.env')
  try {
    const raw = await fs.readFile(p, 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim()
      if (!t || t.startsWith('#')) continue
      const eq = t.indexOf('=')
      if (eq <= 0) continue
      const key = t.slice(0, eq).trim()
      let val = t.slice(eq + 1).trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1)
      }
      if (key && process.env[key] === undefined) process.env[key] = val
    }
  } catch {
    /* 无 .env 可忽略 */
  }
}

function resolveServerDataDir() {
  const fromEnv = String(process.env.SERVER_DATA_DIR || '').trim()
  if (fromEnv) return path.resolve(fromEnv)
  return path.join(projectRoot, 'server', 'data')
}

async function safeStat(p) {
  try {
    return await fs.stat(p)
  } catch {
    return null
  }
}

async function listTopLevelDirs(absDir) {
  try {
    const entries = await fs.readdir(absDir, { withFileTypes: true })
    return entries.filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return []
  }
}

async function summarizeRawDir(rawAbs) {
  const st = await safeStat(rawAbs)
  if (!st) return { exists: false, mdCount: 0, latest: null }
  if (!st.isDirectory()) return { exists: false, mdCount: 0, latest: null }
  let names = []
  try {
    names = await fs.readdir(rawAbs)
  } catch {
    return { exists: true, mdCount: 0, latest: null }
  }
  const mds = names.filter((n) => n.toLowerCase().endsWith('.md'))
  let latest = null
  for (const n of mds) {
    const fp = path.join(rawAbs, n)
    const s = await safeStat(fp)
    if (!s || !s.isFile()) continue
    const mtimeMs = s.mtimeMs
    if (!latest || mtimeMs > latest.mtimeMs) {
      latest = { name: n, mtimeMs, size: s.size, mtimeIso: new Date(mtimeMs).toISOString() }
    }
  }
  return { exists: true, mdCount: mds.length, latest }
}

async function main() {
  await tryLoadDotEnv()
  const serverDataDir = resolveServerDataDir()
  const rpRoot = path.join(serverDataDir, 'research_projects')
  const indexPath = path.join(serverDataDir, 'researchRunBodyIndex.json')

  console.log('=== verify-local-raw-paths ===')
  console.log('SERVER_DATA_DIR (effective):', serverDataDir)
  console.log('research_projects (abs):', rpRoot)

  const rpSt = await safeStat(rpRoot)
  if (!rpSt || !rpSt.isDirectory()) {
    console.log('research_projects: 不存在或非目录 → 下一步请检查 SERVER_DATA_DIR 或确认是否已在本机 ingest 落盘。')
    console.log('（Story Forge 默认数据目录为 <项目根>/server/data，与 researchApi 中 SERVER_DATA_DIR 一致。）')
    return
  }

  const saveDirs = await listTopLevelDirs(rpRoot)
  console.log('子目录（视为 saveDir 候选）:', saveDirs.length ? saveDirs.join(', ') : '(空)')

  for (const sd of saveDirs) {
    const rawAbs = path.join(rpRoot, sd, 'raw')
    const sum = await summarizeRawDir(rawAbs)
    console.log(`--- saveDir: ${sd} ---`)
    console.log('  raw 路径:', rawAbs)
    console.log('  raw 存在:', sum.exists, '| .md 数量:', sum.mdCount)
    if (sum.latest) {
      console.log('  最新 .md:', sum.latest.name, '| size:', sum.latest.size, '| mtime:', sum.latest.mtimeIso, '| mtimeMs:', sum.latest.mtimeMs)
    } else if (sum.exists) {
      console.log('  最新 .md: (无)')
    }
  }

  const idxSt = await safeStat(indexPath)
  console.log('--- researchRunBodyIndex.json ---')
  console.log('  路径:', indexPath)
  console.log('  存在:', Boolean(idxSt && idxSt.isFile()))
  if (idxSt && idxSt.isFile()) {
    console.log('  mtime:', new Date(idxSt.mtimeMs).toISOString(), '| size:', idxSt.size)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
