import express from 'express'
import dotenv from 'dotenv'
import OpenAI from 'openai'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import http from 'node:http'
import { createMiningStorage } from './miningStorage.mjs'
import { registerResearchRoutes } from './researchApi.mjs'
import { startResearchScheduler } from './researchScheduler.mjs'
import {
  loadOpenClawConfig,
  mapCallbackPayload,
  resolveCallbackUrl,
  triggerMiningRun,
  verifyCallbackSecret,
} from './openclawClient.mjs'

dotenv.config()
// 让进程环境变量优先，避免被 .env.local 覆盖（便于本地联调时临时注入 OPENCLAW_* 等变量）
dotenv.config({ path: '.env.local', override: false })

function hasEnvValue(v) {
  return String(v || '').trim().length > 0
}

function printConfigHints() {
  const hasLocal = fs.existsSync(path.resolve('.env.local'))
  const hasLocalExample = fs.existsSync(path.resolve('.env.local.example'))
  const apiKey = String(process.env.DASHSCOPE_API_KEY || process.env.BAILIAN_API_KEY || '').trim()

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.warn('[storyforge][config] 缺少 LLM API Key：DASHSCOPE_API_KEY（或 BAILIAN_API_KEY）')
    // eslint-disable-next-line no-console
    console.warn('[storyforge][config] 修复：请在项目根目录配置 .env.local（不要提交到 git）')
    if (!hasLocal && hasLocalExample) {
      // eslint-disable-next-line no-console
      console.warn('[storyforge][config] 建议：复制 .env.local.example → .env.local，然后填写真实 key')
    } else if (!hasLocal) {
      // eslint-disable-next-line no-console
      console.warn('[storyforge][config] 提示：仓库已提供 .env.example / .env.local.example 作为模板')
    }
  }
}

const app = express()
app.use(express.json({ limit: '1mb' }))

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DIST_DIR = path.resolve(__dirname, '..', 'dist')

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.post('/api/llm/chat', async (req, res) => {
  try {
    const apiKey = String(
      process.env.DASHSCOPE_API_KEY || process.env.BAILIAN_API_KEY || '',
    ).trim()
    const baseUrl = resolveDashScopeBaseURL()

    if (!apiKey) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'missing_api_key',
          message:
            '未配置 DASHSCOPE_API_KEY。请在本地 .env.local（或 .env）中设置后再试（不要写进前端代码）。',
        },
      })
    }

    const body = req.body || {}
    const model = resolveDashScopeModel(body.model)
    const messages = body.messages
    const temperature = body.temperature
    const max_tokens = body.max_tokens

    if (!model) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'missing_model',
          message:
            '缺少 model（可在 LLM 测试台填写，或用环境变量 DASHSCOPE_MODEL）。',
        },
      })
    }
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        ok: false,
        error: { code: 'missing_messages', message: 'messages 不能为空。' },
      })
    }

    // 与 personal-work-archive-server 对齐：OpenAI SDK + DashScope compatible-mode baseURL
    const client = new OpenAI({ apiKey, baseURL: baseUrl })
    const upstream = await client.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens,
    })

    const content = upstream?.choices?.[0]?.message?.content ?? ''

    return res.json({
      ok: true,
      data: {
        text: content,
        raw: upstream,
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return res.status(500).json({
      ok: false,
      error: {
        code: 'proxy_exception',
        message: msg,
      },
    })
  }
})

// -----------------------------------------------------------------------------
// Mining（OpenClaw 挖矿闭环）v0.1
// -----------------------------------------------------------------------------

function resolveListenHost(env) {
  const raw = String(env.STORYFORGE_SERVER_HOST || env.HOST || '').trim()
  return raw || '0.0.0.0'
}

function resolveListenPort(env) {
  const raw = String(env.PORT || env.STORYFORGE_SERVER_PORT || '').trim()
  const n = raw ? Number(raw) : NaN
  if (Number.isFinite(n) && n > 0 && n < 65536) return n
  return 8787
}

const host = resolveListenHost(process.env)
const port = resolveListenPort(process.env)
const miningStoragePath = String(
  process.env.MINING_STORAGE_PATH || './.data/mining-store.v0.1.json',
).trim()
const miningStore = createMiningStorage(miningStoragePath)
const openclawCfg = loadOpenClawConfig(process.env)

// -----------------------------------------------------------------------------
// OpenClaw 定时资讯研究任务控制台 v1（Cron 控制面）
// -----------------------------------------------------------------------------

registerResearchRoutes(app)
startResearchScheduler({ logger: console })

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

app.post('/api/mining/tasks', async (req, res) => {
  try {
    const body = req.body || {}
    const topic = String(body.topic || '').trim()
    const goal = String(body.goal || '').trim()
    const frequency = body.frequency
    if (!topic || !goal) {
      return bad(res, 400, 'invalid_task', 'topic 与 goal 不能为空。')
    }
    if (
      frequency !== undefined &&
      frequency !== null &&
      String(frequency).trim() &&
      String(frequency) !== 'manual' &&
      String(frequency) !== 'daily'
    ) {
      return bad(res, 400, 'invalid_frequency', 'frequency 仅允许 manual / daily。')
    }
    const created = await miningStore.createTask({
      topic,
      goal,
      sourceScope: String(body.sourceScope || '').trim(),
      frequency,
      outputTemplate: String(body.outputTemplate || '').trim(),
    })
    return ok(res, { task: created })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // eslint-disable-next-line no-console
    console.error(`[mining.tasks.create] ${msg}`)
    return bad(res, 500, 'mining_storage_error', msg)
  }
})

app.get('/api/mining/tasks', async (_req, res) => {
  try {
    const items = await miningStore.listTasks()
    return ok(res, { items })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // eslint-disable-next-line no-console
    console.error(`[mining.tasks.list] ${msg}`)
    return bad(res, 500, 'mining_storage_error', msg)
  }
})

app.get('/api/mining/tasks/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim()
    const task = await miningStore.getTask(id)
    if (!task) return bad(res, 404, 'task_not_found', '任务不存在。')

    const executions = await miningStore.listExecutionsByTask(id)
    const latestExecution = executions[0] || null
    return ok(res, { task, latestExecution })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // eslint-disable-next-line no-console
    console.error(`[mining.tasks.get] ${msg}`)
    return bad(res, 500, 'mining_storage_error', msg)
  }
})

app.get('/api/mining/tasks/:id/executions', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim()
    const items = await miningStore.listExecutionsByTask(id)
    return ok(res, { items })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // eslint-disable-next-line no-console
    console.error(`[mining.executions.list] ${msg}`)
    return bad(res, 500, 'mining_storage_error', msg)
  }
})

app.post('/api/mining/tasks/:id/run', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim()
    const created = await miningStore.createExecutionForRun(id, 'manual')
    if (!created.ok) return bad(res, 404, created.error.code, created.error.message)

    const callbackUrl = resolveCallbackUrl(openclawCfg, port)

    // run 语义：成功仅代表本地 execution 已创建、已尝试触发 OpenClaw、状态进入 running；最终 success/failed 只能由 callback 更新。
    const trigger = await triggerMiningRun({
      cfg: openclawCfg,
      task: created.task,
      execution: created.execution,
      callbackUrl,
      logger: {
        info: (m) => console.log(m),
        error: (m) => console.error(m),
      },
    })

    await miningStore.updateExecutionAfterTrigger(created.execution.id, {
      requestPayload: trigger.requestPayload ?? null,
      responsePayload: trigger.responsePayload ?? null,
    })

    if (!trigger.ok) {
      const errMsg = trigger.error?.message || 'OpenClaw 触发失败。'
      await miningStore.markExecutionAndTaskFailed(created.execution.id, errMsg)
      return bad(res, 502, trigger.error.code || 'openclaw_trigger_failed', errMsg, trigger.error?.details)
    }

    return ok(res, {
      task: created.task,
      execution: created.execution,
      note: '已创建 execution 并尝试触发 OpenClaw；最终结果以 callback 为准。',
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // eslint-disable-next-line no-console
    console.error(`[mining.tasks.run] ${msg}`)
    return bad(res, 500, 'mining_run_error', msg)
  }
})

app.post('/api/mining/openclaw/callback', async (req, res) => {
  try {
    const v = verifyCallbackSecret(req, openclawCfg)
    if (!v.ok) return bad(res, 401, v.error.code, v.error.message)

    const rawBody = req.body
    const mapped = mapCallbackPayload(rawBody)

    const applied = await miningStore.applyCallbackUpdate(mapped)
    if (!applied.ok) {
      // eslint-disable-next-line no-console
      console.error(
        `[mining.callback] apply failed: ${applied.error.code} ${applied.error.message} executionId=${mapped.executionId || '(missing)'} taskId=${mapped.taskId || '(missing)'}`,
      )
      const status = applied.error.code === 'execution_not_found' ? 404 : 400
      return bad(res, status, applied.error.code, applied.error.message)
    }

    // eslint-disable-next-line no-console
    if (applied.duplicated) {
      console.log(
        `[mining.callback] duplicate executionId=${mapped.executionId || '(missing)'} status=${mapped.status}`,
      )
    } else if (applied.ignored) {
      console.log(
        `[mining.callback] ignored(non-idempotent) executionId=${mapped.executionId || '(missing)'} incoming=${mapped.status}`,
      )
    } else {
      console.log(
        `[mining.callback] ok executionId=${mapped.executionId || '(missing)'} status=${mapped.status}`,
      )
    }
    return ok(res, { updated: true })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // eslint-disable-next-line no-console
    console.error(`[mining.callback] exception ${msg}`)
    return bad(res, 500, 'callback_exception', msg)
  }
})

// 静态托管 dist（与 /api 同源），用于生产/服务器“先跑起来”
app.use(express.static(DIST_DIR))
// Express 5 (path-to-regexp) does not accept '*' string pattern; use regex for SPA fallback
app.get(/.*/, (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'))
})

const server = http.createServer(app)
server.on('error', (err) => {
  const code = err && typeof err === 'object' ? String(err.code || '') : ''
  if (code === 'EADDRINUSE') {
    // eslint-disable-next-line no-console
    console.error(
      `[storyforge][start] 端口被占用：${host}:${port}。请修改 .env.local 中的 STORYFORGE_SERVER_PORT（或 PORT），或停止占用该端口的进程后重试。`,
    )
    process.exit(1)
  }
  if (code === 'EACCES') {
    // eslint-disable-next-line no-console
    console.error(
      `[storyforge][start] 无权限监听端口：${host}:${port}。请使用更高端口（例如 8787）或提升权限后重试。`,
    )
    process.exit(1)
  }
})
server.listen(port, host, () => {
  // eslint-disable-next-line no-console
  console.log(`[storyforge] server listening on http://${host}:${port}`)
  // eslint-disable-next-line no-console
  console.log(`[storyforge] mining store path: ${miningStore.filePath}`)
  printConfigHints()
})

const DEFAULT_DASHSCOPE_BASE_URL =
  'https://dashscope.aliyuncs.com/compatible-mode/v1'

function resolveDashScopeBaseURL() {
  const raw = String(
    process.env.DASHSCOPE_BASE_URL || process.env.BAILIAN_BASE_URL || '',
  ).trim()
  if (!raw) return DEFAULT_DASHSCOPE_BASE_URL
  let u = raw.replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(u)) u = `https://${u.replace(/^\/+/, '')}`
  return u
}

function resolveDashScopeModel(explicitModel) {
  const m = String(explicitModel || '').trim()
  if (m) return m
  return (
    String(process.env.DASHSCOPE_MODEL || '').trim() ||
    String(process.env.BAILIAN_MODEL || '').trim() ||
    'qwen-plus'
  )
}

