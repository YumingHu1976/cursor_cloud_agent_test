/**
 * 本地 Mock：创建 research_projects/{{SAVE_DIR}}/raw/*.md，用 mtime 贴近 runId 时间戳，触发 scanRawDir 的 mtime_close。
 *
 * 在 Cursor 终端中运行（项目根目录）：
 *   set DEBUG_RAW_SCAN=1
 *   node scripts/mock-local-raw-resolve.mjs
 * PowerShell:
 *   $env:DEBUG_RAW_SCAN='1'; node scripts/mock-local-raw-resolve.mjs
 *
 * 可选环境变量：
 *   MOCK_SERVER_DATA_DIR — 默认 <项目根>/server/data/_mock_resolve（不写真实 server/data）
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveResearchRunContent } from '../server/researchRunContentResolve.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')

const RUN_ID = 'run-1776272682658-0ol1ns'
const RUN_TS_MS = 1776272682658
const JOB_ID = 'job_mock_local_verify'
const SAVE_DIR = 'test_job_01'

async function main() {
  const base =
    String(process.env.MOCK_SERVER_DATA_DIR || '').trim() ||
    path.join(projectRoot, 'server', 'data', '_mock_resolve')
  const rawDir = path.join(base, 'research_projects', SAVE_DIR, 'raw')
  await fs.mkdir(rawDir, { recursive: true })

  const mdPath = path.join(rawDir, 'mock-run-body.md')
  // 故意不在正文写 runId，迫使走 mtime 与 runId 时间戳对齐（raw_dir_scan_mtime_close）
  const body = `# mock\n\n(no runId in body — mtime-only match)\n`
  await fs.writeFile(mdPath, body, 'utf8')

  // mtime 与 runId 内时间戳对齐（1 分钟内），触发 raw_dir_scan_mtime_close
  const t = new Date(RUN_TS_MS)
  await fs.utimes(mdPath, t, t)

  console.log('Mock 数据已写入:', mdPath)
  console.log('DEBUG_RAW_SCAN =', process.env.DEBUG_RAW_SCAN || '(unset)')

  const out = await resolveResearchRunContent({
    jobId: JOB_ID,
    runId: RUN_ID,
    serverDataDir: base,
    findRawMineArchiveByJobRun: async () => null,
    getResearchRunBodyRelPath: async () => null,
    getLocalResearchJob: async () => ({
      id: JOB_ID,
      saveDir: SAVE_DIR,
      execRunId: '',
      execRawFilePath: '',
      openclawJobId: '',
      lastSummary: 'mock',
    }),
    getLatestIngestAudit: async () => null,
    listRunsOpenclaw: async () => ({ ok: true, data: { runs: [] } }),
    resolveOpenclawJobId: async () => ({
      ok: true,
      openclawJobId: 'cron_mock',
      needsProvision: false,
    }),
  })

  console.log('resolveResearchRunContent result:', JSON.stringify(out, null, 2))
  if (!out.ok) {
    process.exitCode = 1
    return
  }
  const via = out.data?.contentSource
  console.log('contentSource:', via)
  console.log('（若已设 DEBUG_RAW_SCAN=1，应出现 [scan] fallback hit via raw_dir_scan_mtime_close …）')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
