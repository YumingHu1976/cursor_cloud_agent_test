import fs from 'node:fs/promises'
import path from 'node:path'

const DEFAULT_VERSION = 1

function nowIso() {
  return new Date().toISOString()
}

function newId() {
  try {
    // Node 18+: global crypto.randomUUID()
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID()
    }
  } catch {
    // ignore
  }
  return `id_${Math.random().toString(16).slice(2)}_${Date.now()}`
}

function normalizeFrequency(v) {
  return v === 'daily' ? 'daily' : 'manual'
}

function normalizeTaskStatus(v) {
  if (v === 'idle' || v === 'queued' || v === 'running' || v === 'success' || v === 'failed')
    return v
  return 'idle'
}

function normalizeExecutionStatus(v) {
  if (v === 'queued' || v === 'running' || v === 'success' || v === 'failed') return v
  return 'queued'
}

async function ensureDir(p) {
  await fs.mkdir(path.dirname(p), { recursive: true })
}

async function atomicWriteJson(filePath, data) {
  await ensureDir(filePath)
  const tmp = `${filePath}.tmp`
  const json = JSON.stringify(data, null, 2)
  await fs.writeFile(tmp, json, 'utf8')
  // Windows 下 rename 覆盖目标文件可能不稳定（EEXIST/EPERM）；在进程内串行锁保护下，采用“先删后换”的替换策略。
  try {
    await fs.rm(filePath, { force: true })
  } catch {
    // ignore
  }
  try {
    await fs.rename(tmp, filePath)
  } catch (e) {
    // fallback：copy + unlink，避免 rename 在某些环境下失败
    await fs.copyFile(tmp, filePath)
    await fs.rm(tmp, { force: true })
  }
}

async function loadJson(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    const version = typeof parsed?.version === 'number' ? parsed.version : DEFAULT_VERSION
    const tasks = Array.isArray(parsed?.tasks) ? parsed.tasks : []
    const executions = Array.isArray(parsed?.executions) ? parsed.executions : []
    return { version, tasks, executions }
  } catch (e) {
    if (e && typeof e === 'object' && 'code' in e && e.code === 'ENOENT') {
      return { version: DEFAULT_VERSION, tasks: [], executions: [] }
    }
    throw e
  }
}

function normalizeTask(raw) {
  const t = nowIso()
  return {
    id: typeof raw?.id === 'string' ? raw.id : newId(),
    topic: typeof raw?.topic === 'string' ? raw.topic : '',
    goal: typeof raw?.goal === 'string' ? raw.goal : '',
    sourceScope: typeof raw?.sourceScope === 'string' ? raw.sourceScope : '',
    frequency: normalizeFrequency(raw?.frequency),
    outputTemplate: typeof raw?.outputTemplate === 'string' ? raw.outputTemplate : '',
    status: normalizeTaskStatus(raw?.status),
    lastRunAt: typeof raw?.lastRunAt === 'string' ? raw.lastRunAt : null,
    lastResultSummary: typeof raw?.lastResultSummary === 'string' ? raw.lastResultSummary : '',
    lastError: typeof raw?.lastError === 'string' ? raw.lastError : '',
    createdAt: typeof raw?.createdAt === 'string' ? raw.createdAt : t,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : t,
  }
}

function normalizeExecution(raw) {
  const t = nowIso()
  return {
    id: typeof raw?.id === 'string' ? raw.id : newId(),
    taskId: typeof raw?.taskId === 'string' ? raw.taskId : '',
    triggerType: raw?.triggerType === 'cron' || raw?.triggerType === 'retry' ? raw.triggerType : 'manual',
    status: normalizeExecutionStatus(raw?.status),
    requestPayload: raw?.requestPayload ?? null,
    responsePayload: raw?.responsePayload ?? null,
    resultSummary: typeof raw?.resultSummary === 'string' ? raw.resultSummary : '',
    resultItems: Array.isArray(raw?.resultItems) ? raw.resultItems : [],
    resultSources: Array.isArray(raw?.resultSources) ? raw.resultSources : [],
    errorMessage: typeof raw?.errorMessage === 'string' ? raw.errorMessage : '',
    startedAt: typeof raw?.startedAt === 'string' ? raw.startedAt : t,
    finishedAt: typeof raw?.finishedAt === 'string' ? raw.finishedAt : null,
    callbackPayload: raw?.callbackPayload ?? null,
  }
}

export function createMiningStorage(storagePath) {
  const filePath = path.resolve(storagePath)
  // 进程内串行锁：避免 run 与 callback 并发写同一个 JSON 导致脏写
  let writeQueue = Promise.resolve()

  function withWriteLock(fn) {
    const run = async () => fn()
    const p = writeQueue.then(run, run)
    // 确保队列不断裂
    writeQueue = p.catch(() => {})
    return p
  }

  async function readState() {
    const s = await loadJson(filePath)
    return {
      version: typeof s.version === 'number' ? s.version : DEFAULT_VERSION,
      tasks: s.tasks.map(normalizeTask),
      executions: s.executions.map(normalizeExecution),
    }
  }

  async function writeState(next) {
    // JSON 存储约束：顶层只允许 version/tasks/executions
    const safe = {
      version: typeof next?.version === 'number' ? next.version : DEFAULT_VERSION,
      tasks: Array.isArray(next?.tasks) ? next.tasks.map(normalizeTask) : [],
      executions: Array.isArray(next?.executions) ? next.executions.map(normalizeExecution) : [],
    }
    await atomicWriteJson(filePath, safe)
    return safe
  }

  async function listTasks() {
    const s = await readState()
    return s.tasks.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  }

  async function getTask(id) {
    const s = await readState()
    return s.tasks.find((x) => x.id === id) ?? null
  }

  async function createTask(input) {
    return await withWriteLock(async () => {
      const s = await readState()
      const t = nowIso()
      const created = normalizeTask({
        id: newId(),
        topic: String(input?.topic || '').trim(),
        goal: String(input?.goal || '').trim(),
        sourceScope: String(input?.sourceScope || '').trim(),
        frequency: normalizeFrequency(input?.frequency),
        outputTemplate: String(input?.outputTemplate || '').trim(),
        status: 'idle',
        lastRunAt: null,
        lastResultSummary: '',
        lastError: '',
        createdAt: t,
        updatedAt: t,
      })

      const next = await writeState({
        version: s.version,
        tasks: [created, ...s.tasks],
        executions: s.executions,
      })
      return next.tasks.find((x) => x.id === created.id) ?? created
    })
  }

  async function createExecutionForRun(taskId, triggerType = 'manual') {
    return await withWriteLock(async () => {
      const s = await readState()
      const task = s.tasks.find((x) => x.id === taskId)
      if (!task) return { ok: false, error: { code: 'task_not_found', message: '任务不存在。' } }

      // executionId 关联策略：由本地平台生成并写死
      const execId = newId()
      const t = nowIso()
      const execution = normalizeExecution({
        id: execId,
        taskId,
        triggerType,
        status: 'running', // 立即执行：本地尝试触发后，进入 running，最终由 callback 决定 success/failed
        requestPayload: null,
        responsePayload: null,
        resultSummary: '',
        resultItems: [],
        resultSources: [],
        errorMessage: '',
        startedAt: t,
        finishedAt: null,
        callbackPayload: null,
      })

      const updatedTask = normalizeTask({
        ...task,
        status: 'running',
        lastRunAt: t,
        updatedAt: t,
        lastError: '',
      })

      const nextTasks = s.tasks.map((x) => (x.id === taskId ? updatedTask : x))
      const nextExecutions = [execution, ...s.executions]
      await writeState({ version: s.version, tasks: nextTasks, executions: nextExecutions })

      return { ok: true, task: updatedTask, execution }
    })
  }

  async function updateExecutionAfterTrigger(executionId, patch) {
    return await withWriteLock(async () => {
      const s = await readState()
      const exec = s.executions.find((x) => x.id === executionId)
      if (!exec) return null
      const merged = normalizeExecution({ ...exec, ...patch, id: exec.id, taskId: exec.taskId })
      const nextExecutions = s.executions.map((x) => (x.id === executionId ? merged : x))
      await writeState({ version: s.version, tasks: s.tasks, executions: nextExecutions })
      return merged
    })
  }

  async function markExecutionAndTaskFailed(executionId, errMessage) {
    return await withWriteLock(async () => {
      const s = await readState()
      const exec = s.executions.find((x) => x.id === executionId)
      if (!exec) return null
      const t = nowIso()
      const nextExec = normalizeExecution({
        ...exec,
        status: 'failed',
        errorMessage: String(errMessage || '').trim(),
        finishedAt: t,
      })
      const nextExecutions = s.executions.map((x) => (x.id === executionId ? nextExec : x))
      const nextTasks = s.tasks.map((task) => {
        if (task.id !== exec.taskId) return task
        return normalizeTask({
          ...task,
          status: 'failed',
          lastError: String(errMessage || '').trim(),
          updatedAt: t,
        })
      })
      await writeState({ version: s.version, tasks: nextTasks, executions: nextExecutions })
      return nextExec
    })
  }

  async function applyCallbackUpdate(mapped) {
    return await withWriteLock(async () => {
      const s = await readState()
      const t = nowIso()
      const executionId = String(mapped?.executionId || '').trim()
      const taskId = String(mapped?.taskId || '').trim()
      if (!executionId && !taskId) {
        return {
          ok: false,
          error: { code: 'missing_ids', message: '回推缺少 executionId/taskId，无法匹配。' },
        }
      }

      // 优先按 executionId 匹配；taskId 兜底
      const exec =
        (executionId ? s.executions.find((x) => x.id === executionId) : null) ||
        (taskId ? s.executions.find((x) => x.taskId === taskId) : null)

      if (!exec) {
        return {
          ok: false,
          error: { code: 'execution_not_found', message: '未找到对应 execution。' },
        }
      }

      const incomingStatus =
        mapped?.status === 'success' ? 'success' : mapped?.status === 'failed' ? 'failed' : 'running'

      // callback 幂等：终态后不再允许被覆盖（避免重复/乱序回调造成脏写）
      const isTerminal = exec.status === 'success' || exec.status === 'failed'
      if (isTerminal) {
        if (incomingStatus === exec.status) {
          return {
            ok: true,
            duplicated: true,
            ignored: false,
            execution: exec,
            task: s.tasks.find((x) => x.id === exec.taskId) ?? null,
          }
        }
        return {
          ok: true,
          duplicated: false,
          ignored: true,
          execution: exec,
          task: s.tasks.find((x) => x.id === exec.taskId) ?? null,
        }
      }

      const summary = typeof mapped?.summary === 'string' ? mapped.summary : ''
      const items = Array.isArray(mapped?.items) ? mapped.items : []
      const sources = Array.isArray(mapped?.sources) ? mapped.sources : []
      const errorMsg =
        typeof mapped?.error === 'string'
          ? mapped.error
          : mapped?.error
            ? JSON.stringify(mapped.error)
            : ''

      const nextExec = normalizeExecution({
        ...exec,
        status: incomingStatus,
        resultSummary: summary,
        resultItems: items,
        resultSources: sources,
        errorMessage: errorMsg,
        finishedAt:
          incomingStatus === 'success' || incomingStatus === 'failed'
            ? (mapped?.pushedAt || t)
            : null,
        callbackPayload: mapped?.rawPayload ?? null,
      })

      const nextExecutions = s.executions.map((x) => (x.id === exec.id ? nextExec : x))

      const nextTasks = s.tasks.map((task) => {
        if (task.id !== exec.taskId) return task
        return normalizeTask({
          ...task,
          status: incomingStatus,
          lastResultSummary: summary || task.lastResultSummary,
          lastError: incomingStatus === 'failed' ? errorMsg : '',
          lastRunAt: task.lastRunAt || exec.startedAt,
          updatedAt: mapped?.pushedAt || t,
        })
      })

      await writeState({ version: s.version, tasks: nextTasks, executions: nextExecutions })
      return {
        ok: true,
        duplicated: false,
        ignored: false,
        execution: nextExec,
        task: nextTasks.find((x) => x.id === exec.taskId) ?? null,
      }
    })
  }

  async function listExecutionsByTask(taskId) {
    const s = await readState()
    return s.executions
      .filter((x) => x.taskId === taskId)
      .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
  }

  return {
    filePath,
    readState,
    listTasks,
    getTask,
    createTask,
    createExecutionForRun,
    updateExecutionAfterTrigger,
    markExecutionAndTaskFailed,
    applyCallbackUpdate,
    listExecutionsByTask,
  }
}

