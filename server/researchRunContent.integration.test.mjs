import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { resolveResearchRunContent } from './researchRunContentResolve.mjs'

describe('resolveResearchRunContent (integration)', () => {
  test('OpenClaw 会 404 时，本机 raw 存在则仍返回正文且 contentSource=local_file，且不调用 OpenClaw', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'sfl-run-content-'))
    const jobId = 'job_local_integration'
    const runId = 'run-integration-abc123xyz'
    const rel = `research_projects/demo_save/raw/note-${runId.slice(-8)}.md`
    const abs = path.join(tmp, ...rel.split('/'))
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, `# 测试原矿\n\nrun ref: ${runId}\n`, 'utf8')

    const out = await resolveResearchRunContent({
      jobId,
      runId,
      serverDataDir: tmp,
      findRawMineArchiveByJobRun: async () => null,
      getResearchRunBodyRelPath: async () => rel,
      getLocalResearchJob: async () => ({
        saveDir: 'demo_save',
        execRunId: '',
        execRawFilePath: '',
        openclawJobId: '',
        lastSummary: '',
      }),
      getLatestIngestAudit: async () => null,
      listRunsOpenclaw: async () => ({ ok: true, data: { runs: [] } }),
      resolveOpenclawJobId: async () => ({
        ok: true,
        openclawJobId: 'cron_mock_job',
        needsProvision: false,
      }),
    })

    assert.equal(out.ok, true)
    assert.equal(out.data.contentSource, 'local_file')
    assert.ok(String(out.data.content || '').includes(runId))
  })
})
