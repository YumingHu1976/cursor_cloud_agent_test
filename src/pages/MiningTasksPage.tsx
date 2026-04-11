import { useEffect, useMemo, useState } from 'react'
import {
  createTask,
  getTask,
  listTasks,
  listExecutions,
  runTask,
  type MiningExecution,
  type MiningTask,
} from '../services/mining/client'

type LoadState = { loading: boolean; error: string | null }

export function MiningTasksPage(props: { onBackToForge: () => void; onGoResearch: () => void }) {
  const [listState, setListState] = useState<LoadState>({ loading: false, error: null })
  const [items, setItems] = useState<MiningTask[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const [detailState, setDetailState] = useState<LoadState>({ loading: false, error: null })
  const [task, setTask] = useState<MiningTask | null>(null)
  const [latestExecution, setLatestExecution] = useState<MiningExecution | null>(null)
  const [execState, setExecState] = useState<LoadState>({ loading: false, error: null })
  const [executions, setExecutions] = useState<MiningExecution[]>([])

  const [formErr, setFormErr] = useState<string | null>(null)
  const [topic, setTopic] = useState('')
  const [goal, setGoal] = useState('')
  const [sourceScope, setSourceScope] = useState('')
  const [frequency, setFrequency] = useState<'manual' | 'daily'>('manual')
  const [outputTemplate, setOutputTemplate] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const refreshList = async (pickId?: string | null) => {
    setListState({ loading: true, error: null })
    const r = await listTasks()
    if (!r.ok) {
      setListState({ loading: false, error: r.error.message })
      return
    }
    const nextItems = r.data.items || []
    setItems(nextItems)
    setListState({ loading: false, error: null })

    // 默认选中第一条：避免右侧长期空白
    const desired = pickId ?? selectedId
    if (desired) {
      const exists = nextItems.some((x) => x.id === desired)
      if (!exists) {
        setSelectedId(nextItems[0]?.id ?? null)
      }
      return
    }
    if (nextItems.length > 0) setSelectedId(nextItems[0].id)
  }

  const refreshDetail = async (id: string) => {
    setDetailState({ loading: true, error: null })
    const r = await getTask(id)
    if (!r.ok) {
      setDetailState({ loading: false, error: r.error.message })
      setTask(null)
      setLatestExecution(null)
      return
    }
    setTask(r.data.task)
    setLatestExecution(r.data.latestExecution)
    setDetailState({ loading: false, error: null })
  }

  const refreshExecutions = async (id: string) => {
    setExecState({ loading: true, error: null })
    const r = await listExecutions(id)
    if (!r.ok) {
      setExecState({ loading: false, error: r.error.message })
      setExecutions([])
      return
    }
    // 只展示最近 10 条
    setExecutions((r.data.items || []).slice(0, 10))
    setExecState({ loading: false, error: null })
  }

  useEffect(() => {
    refreshList(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!selectedId) {
      setTask(null)
      setLatestExecution(null)
      setDetailState({ loading: false, error: null })
      setExecState({ loading: false, error: null })
      setExecutions([])
      return
    }
    refreshDetail(selectedId)
    refreshExecutions(selectedId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  const selected = useMemo(
    () => (selectedId ? items.find((x) => x.id === selectedId) ?? null : null),
    [items, selectedId],
  )

  const startCreate = () => {
    setFormErr(null)
    setTopic('')
    setGoal('')
    setSourceScope('')
    setFrequency('manual')
    setOutputTemplate('')
    setCreateOpen(true)
  }

  const submitCreate = async () => {
    setFormErr(null)
    const t = topic.trim()
    const g = goal.trim()
    if (!t || !g) {
      setFormErr('topic 与 goal 为必填。')
      return
    }
    const r = await createTask({
      topic: t,
      goal: g,
      sourceScope: sourceScope.trim() || undefined,
      frequency,
      outputTemplate: outputTemplate.trim() || undefined,
    })
    if (!r.ok) {
      setFormErr(r.error.message)
      return
    }
    const created = r.data.task
    setSelectedId(created.id)
    await refreshList(created.id)
    await refreshDetail(created.id)
    await refreshExecutions(created.id)
    setCreateOpen(false)
  }

  const runSelected = async () => {
    if (!selectedId) return
    setDetailState({ loading: true, error: null })
    const r = await runTask(selectedId)
    if (!r.ok) {
      setDetailState({ loading: false, error: r.error.message })
      return
    }
    // run 刷新顺序固定：
    // 1) 等 runTask 返回
    // 2) 刷新任务列表
    // 3) 刷新当前任务详情
    // 4) 刷新当前任务 executions
    await refreshList(selectedId)
    await refreshDetail(selectedId)
    await refreshExecutions(selectedId)
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-lg font-semibold text-amber-200">旧版挖矿任务页（已废弃）</div>
          <div className="mt-1 text-sm text-white/70">
            该页面仍使用旧的 inbound/callback 链路，并依赖 OPENCLAW_AGENT_ID。请改用「定时研究」页面。
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={props.onGoResearch}
            className="rounded-md border border-emerald-400/40 bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-100 hover:bg-emerald-500/30"
          >
            前往定时研究
          </button>
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={() => refreshList(null)}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
          >
            刷新列表
          </button>
        </div>
      </header>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,30%)_minmax(0,70%)]">
        {/* 左：列表 */}
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold">任务列表</div>
            <button
              type="button"
              onClick={startCreate}
              className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15"
              title="清空右侧表单"
            >
              新建任务
            </button>
          </div>

          {listState.error && (
            <div className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
              <div className="font-semibold">加载失败</div>
              <div className="mt-1">{listState.error}</div>
            </div>
          )}

          <div className="mt-3 space-y-2">
            {!listState.loading && items.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无任务。请在右侧填写并创建。
              </div>
            )}

            {listState.loading && (
              <div className="rounded-md border border-white/10 bg-black/20 p-4 text-sm text-white/70">
                加载中…
              </div>
            )}

            {items.map((it) => {
              const active = it.id === selectedId
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setSelectedId(it.id)}
                  className={[
                    'block w-full rounded-lg border p-3 text-left transition',
                    active
                      ? 'border-white/20 bg-white/10'
                      : 'border-white/10 bg-black/20 hover:bg-white/5',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{it.topic || '(无 topic)'}</div>
                      <div className="mt-0.5 text-xs text-white/55">
                        status：{it.status} · lastRunAt：
                        {it.lastRunAt ? it.lastRunAt.slice(0, 19).replace('T', ' ') : '—'}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-white/45">
                        最近摘要：{it.lastResultSummary?.trim() ? it.lastResultSummary : '—'}
                      </div>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* 右：详情 + 表单 */}
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">
                {task?.topic?.trim() ? task.topic : selected ? selected.topic : '任务管理'}
              </div>
              <div className="mt-0.5 text-xs text-white/60">
                {task?.status ? `status：${task.status}` : '选择一个任务查看管理视图'}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={runSelected}
                disabled={!selectedId || detailState.loading}
                className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15 disabled:opacity-40"
              >
                {detailState.loading ? '处理中…' : '再跑一次'}
              </button>
              <button
                type="button"
                onClick={() =>
                  selectedId
                    ? (async () => {
                        await refreshList(selectedId)
                        await refreshDetail(selectedId)
                        await refreshExecutions(selectedId)
                      })()
                    : undefined
                }
                disabled={!selectedId || detailState.loading}
                className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-40"
              >
                刷新
              </button>
            </div>
          </div>

          {detailState.error && (
            <div className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
              <div className="font-semibold">操作失败</div>
              <div className="mt-1">{detailState.error}</div>
            </div>
          )}

          <div className="mt-4 space-y-4">
            {/* 新建任务（默认折叠） */}
            <details
              open={createOpen}
              onToggle={(e) => setCreateOpen((e.target as HTMLDetailsElement).open)}
              className="rounded-xl border border-white/10 bg-black/10 p-4"
            >
              <summary className="cursor-pointer text-sm font-semibold text-white/80">
                新建任务（折叠）
              </summary>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  {formErr && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
                      {formErr}
                    </div>
                  )}
                  <label className="block space-y-2">
                    <div className="text-xs text-white/70">topic（必填）</div>
                    <input
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                      placeholder="挖矿主题"
                    />
                  </label>
                  <label className="block space-y-2">
                    <div className="text-xs text-white/70">goal（必填）</div>
                    <textarea
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                      rows={4}
                      className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                      placeholder="挖矿目标"
                    />
                  </label>
                </div>

                <div className="space-y-3">
                  <label className="block space-y-2">
                    <div className="text-xs text-white/70">sourceScope</div>
                    <input
                      value={sourceScope}
                      onChange={(e) => setSourceScope(e.target.value)}
                      className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                      placeholder="例如：站内/站外、指定站点范围等（自然语言）"
                    />
                  </label>
                  <label className="block space-y-2">
                    <div className="text-xs text-white/70">frequency</div>
                    <select
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value as any)}
                      className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                    >
                      <option value="manual">manual</option>
                      <option value="daily">daily</option>
                    </select>
                  </label>
                  <label className="block space-y-2">
                    <div className="text-xs text-white/70">outputTemplate</div>
                    <textarea
                      value={outputTemplate}
                      onChange={(e) => setOutputTemplate(e.target.value)}
                      rows={3}
                      className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                      placeholder="输出模板（自然语言）"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={submitCreate}
                    className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
                  >
                    创建任务
                  </button>
                  <div className="text-xs text-white/50">
                    创建后会自动选中该任务；run 成功仅表示进入 running，最终以 callback 为准。
                  </div>
                </div>
              </div>
            </details>

            {/* 管理视图 */}
            {!selected && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-6 text-sm text-white/60">
                暂无选中任务（若左侧已有任务，应会自动选中第一条）。你也可以点击「新建任务」创建一条。
              </div>
            )}

            {selected && !task && detailState.loading && (
              <div className="rounded-md border border-white/10 bg-black/20 p-4 text-sm text-white/70">
                加载详情中…
              </div>
            )}

            {task && (
              <div className="space-y-4">
                <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                  <div className="text-sm font-semibold">基本信息</div>
                  <div className="mt-3 grid gap-2 text-xs text-white/80 lg:grid-cols-2">
                    <div className="truncate">id：{task.id}</div>
                    <div>status：{task.status}</div>
                    <div className="truncate">topic：{task.topic || '—'}</div>
                    <div>frequency：{task.frequency}</div>
                    <div className="truncate">sourceScope：{task.sourceScope || '—'}</div>
                    <div>
                      lastRunAt：
                      {task.lastRunAt ? task.lastRunAt.slice(0, 19).replace('T', ' ') : '—'}
                    </div>
                    <div className="truncate">createdAt：{task.createdAt?.slice(0, 19).replace('T', ' ')}</div>
                    <div className="truncate">updatedAt：{task.updatedAt?.slice(0, 19).replace('T', ' ')}</div>
                  </div>
                  <div className="mt-3 text-xs text-white/70">goal</div>
                  <div className="mt-1 whitespace-pre-wrap text-sm text-white/85">{task.goal || '—'}</div>
                </div>

                <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm font-semibold">最近执行记录（最多 10 条）</div>
                    <div className="text-xs text-white/50">
                      {execState.loading ? '加载中…' : execState.error ? '加载失败' : `共 ${executions.length} 条`}
                    </div>
                  </div>
                  {execState.error && (
                    <div className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
                      {execState.error}
                    </div>
                  )}
                  {!execState.loading && !execState.error && executions.length === 0 && (
                    <div className="mt-3 rounded-md border border-dashed border-white/10 bg-black/10 p-4 text-sm text-white/60">
                      暂无执行记录。
                    </div>
                  )}
                  <div className="mt-3 space-y-2">
                    {executions.map((ex) => (
                      <div
                        key={ex.id}
                        className="rounded-lg border border-white/10 bg-black/10 p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-sm font-semibold">
                            {ex.status} <span className="text-xs text-white/50">· {ex.triggerType}</span>
                          </div>
                          <div className="text-xs text-white/50">
                            {ex.startedAt.slice(0, 19).replace('T', ' ')} →{' '}
                            {ex.finishedAt ? ex.finishedAt.slice(0, 19).replace('T', ' ') : '—'}
                          </div>
                        </div>
                        <div className="mt-1 truncate text-xs text-white/70">
                          resultSummary：{ex.resultSummary?.trim() ? ex.resultSummary : '—'}
                        </div>
                        <div className="mt-1 truncate text-xs text-red-100/80">
                          errorMessage：{ex.errorMessage?.trim() ? ex.errorMessage : '—'}
                        </div>
                        <div className="mt-1 text-[11px] text-white/45">executionId：{ex.id}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                  <div className="text-sm font-semibold">最近结果</div>
                  <div className="mt-3 text-xs text-white/60">最近摘要</div>
                  <div className="mt-1 whitespace-pre-wrap text-sm text-white/85">
                    {task.lastResultSummary?.trim()
                      ? task.lastResultSummary
                      : latestExecution?.resultSummary?.trim()
                        ? latestExecution.resultSummary
                        : '—'}
                  </div>

                  <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    <div className="rounded-lg border border-white/10 bg-black/10 p-3">
                      <div className="text-xs font-semibold text-white/80">items</div>
                      {latestExecution?.resultItems?.length ? (
                        <ul className="mt-2 space-y-1 text-xs text-white/80">
                          {latestExecution.resultItems.map((it, idx) => (
                            <li key={idx} className="rounded-md border border-white/10 bg-black/20 p-2">
                              <pre className="whitespace-pre-wrap">{JSON.stringify(it, null, 2)}</pre>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="mt-2 text-sm text-white/60">(空)</div>
                      )}
                    </div>

                    <div className="rounded-lg border border-white/10 bg-black/10 p-3">
                      <div className="text-xs font-semibold text-white/80">sources</div>
                      {latestExecution?.resultSources?.length ? (
                        <ul className="mt-2 space-y-1 text-xs text-white/80">
                          {latestExecution.resultSources.map((s, idx) => (
                            <li key={idx} className="rounded-md border border-white/10 bg-black/20 p-2">
                              <pre className="whitespace-pre-wrap">{JSON.stringify(s, null, 2)}</pre>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="mt-2 text-sm text-white/60">(空)</div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                  <div className="text-sm font-semibold">错误与告警</div>
                  <div className="mt-3 space-y-2 text-sm">
                    <div className="rounded-md border border-white/10 bg-black/10 p-3 text-white/80">
                      <div className="text-xs text-white/60">lastError</div>
                      <div className="mt-1 whitespace-pre-wrap text-red-100/80">
                        {task.lastError?.trim() ? task.lastError : '—'}
                      </div>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/10 p-3 text-white/80">
                      <div className="text-xs text-white/60">latestExecution.errorMessage</div>
                      <div className="mt-1 whitespace-pre-wrap text-red-100/80">
                        {latestExecution?.errorMessage?.trim() ? latestExecution.errorMessage : '—'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* raw payload：默认折叠，仅排查用 */}
                <details className="rounded-xl border border-white/10 bg-black/10 p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-white/75">
                    raw payload（折叠）
                  </summary>
                  <div className="mt-4 grid gap-4 lg:grid-cols-3">
                    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                      <div className="text-xs font-semibold text-white/80">requestPayload</div>
                      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{latestExecution?.requestPayload ? JSON.stringify(latestExecution.requestPayload, null, 2) : '(空)'}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                      <div className="text-xs font-semibold text-white/80">responsePayload</div>
                      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{latestExecution?.responsePayload ? JSON.stringify(latestExecution.responsePayload, null, 2) : '(空)'}
                      </pre>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                      <div className="text-xs font-semibold text-white/80">callbackPayload</div>
                      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{latestExecution?.callbackPayload ? JSON.stringify(latestExecution.callbackPayload, null, 2) : '(空)'}
                      </pre>
                    </div>
                  </div>
                </details>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

