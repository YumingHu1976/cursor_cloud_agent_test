import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentProfile } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { agentProfileRepo, selectedIdsRepo } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'
import { buildAgentProfileParseMessages, parseAgentProfileParseOutput } from '../services/agentProfile/agentProfileParseLlm'

export function AgentProfilesPage(props: { onBackToForge: () => void }) {
  const [items, setItems] = useLocalStorageJsonState<AgentProfile[]>(
    agentProfileRepo.storageKey,
    [],
  )
  const normalizedItems = useMemo(() => agentProfileRepo.normalizeList(items), [items])
  // 最小兼容：补齐新增字段，避免旧数据导致编辑器崩溃；不改变用户显式编辑行为。
  useEffect(() => {
    try {
      const same =
        Array.isArray(items) &&
        items.length === normalizedItems.length &&
        items.every((x: any, i: number) => x?.id === normalizedItems[i]?.id && x?.updated_at === normalizedItems[i]?.updated_at)
      if (!same) setItems(normalizedItems)
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedItems])

  const [selectedIds, setSelectedIds] = useLocalStorageJsonState(
    selectedIdsRepo.storageKey,
    { agentProfileId: null as string | null, promptTemplateId: null as string | null },
  )

  const [editingId, setEditingId] = useState<string | null>(null)
  /** 新建后立即打开的条目 id：避免自动选中 effect 在下一帧抢回旧的第一条 */
  const guardNewEditorIdRef = useRef<string | null>(null)

  const editing = useMemo(() => {
    if (!editingId) return null
    return normalizedItems.find((x) => x.id === editingId) ?? null
  }, [editingId, normalizedItems])

  useEffect(() => {
    const guard = guardNewEditorIdRef.current
    if (guard && editingId === guard && normalizedItems.some((x) => x.id === guard)) {
      return
    }
    if (guard && (editingId !== guard || !normalizedItems.some((x) => x.id === guard))) {
      guardNewEditorIdRef.current = null
    }
    if (normalizedItems.length === 0) {
      setEditingId(null)
      return
    }
    if (editingId === null) {
      setEditingId(normalizedItems[0].id)
      return
    }
    const exists = normalizedItems.some((x) => x.id === editingId)
    if (!exists) setEditingId(normalizedItems[0].id)
  }, [normalizedItems, editingId])

  const modeDescription = useMemo(() => {
    if (normalizedItems.length === 0) return '当前模式：新建（库为空，可点击「新建身份模板」）'
    if (!editing) return '当前模式：正在同步编辑器…'
    return `当前模式：编辑「${editing.name || '(未命名)'}」`
  }, [normalizedItems.length, editing])

  const listHint =
    normalizedItems.length > 1 && editing
      ? `提示：左侧列表可点「编辑」切换其它模板（共 ${normalizedItems.length} 条）。`
      : undefined

  const startCreate = () => {
    const created = agentProfileRepo.createEmpty()
    guardNewEditorIdRef.current = created.id
    setItems((prev) => [created, ...prev])
    setEditingId(created.id)
  }

  const startEdit = (id: string) => {
    guardNewEditorIdRef.current = null
    setEditingId(id)
  }

  const remove = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id))
    if (editingId === id) setEditingId(null)
    setSelectedIds((prev: any) => ({
      ...prev,
      agentProfileId: prev.agentProfileId === id ? null : prev.agentProfileId,
    }))
  }

  const selectForForge = (id: string) => {
    guardNewEditorIdRef.current = null
    setSelectedIds((prev: any) => ({ ...prev, agentProfileId: id }))
    props.onBackToForge()
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="身份模板库（AgentProfile）"
        storageKey={agentProfileRepo.storageKey}
        totalCount={normalizedItems.length}
        modeDescription={modeDescription}
        hint={listHint}
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">身份模板库（AgentProfile）</div>
          <div className="mt-1 text-sm text-white/60">
            最小结构化骨架：新建 / 编辑 / 浏览 / 本地保存 / 选择进入组装
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={startCreate}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
          >
            新建身份模板
          </button>
        </div>
      </header>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">模板列表</div>
          <div className="mt-3 space-y-2">
            {normalizedItems.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                还没有身份模板。点击“新建身份模板”开始。
              </div>
            )}
            {normalizedItems.map((it) => (
              <div
                key={it.id}
                className="rounded-lg border border-white/10 bg-black/20 p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">
                      {it.name || '(未命名)'}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-white/60">
                      {it.category ? `分类：${it.category}` : '分类：—'} · 技能：
                      {it.core_skills.length}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => selectForForge(it.id)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                      title="选中并返回锻造台"
                    >
                      选择
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(it.id)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(it.id)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                    >
                      删除
                    </button>
                  </div>
                </div>
                {selectedIds.agentProfileId === it.id && (
                  <div className="mt-2 text-xs text-white/60">
                    当前已选中（用于锻造台组装）
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">编辑器</div>
          <div className="mt-3">
            {!editing && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                请选择一个模板进行编辑，或新建一个模板。
              </div>
            )}
            {editing && (
              <AgentProfileEditor
                value={editing}
                onChange={(next) =>
                  setItems((prev) =>
                    prev.map((x) => (x.id === next.id ? next : x)),
                  )
                }
              />
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

function AgentProfileEditor(props: {
  value: AgentProfile
  onChange: (next: AgentProfile) => void
}) {
  const v = props.value
  const [sourcePrompt, setSourcePrompt] = useState<string>(v.source_prompt_text || '')
  const [loading, setLoading] = useState(false)
  const [parseErr, setParseErr] = useState<string | null>(null)
  const [rawOutput, setRawOutput] = useState<string | null>(null)
  const [prefill, setPrefill] = useState<null | {
    name: string
    category: string
    description: string
    role_definition: string
    authority_source: string
    core_skills: string[]
    style_features: string[]
    boundaries: string
    forbidden_items: string
    output_requirements: string
  }>(null)

  useEffect(() => {
    setSourcePrompt(v.source_prompt_text || '')
    setParseErr(null)
    setRawOutput(null)
    setPrefill(null)
  }, [v.id])

  const set = (patch: Partial<AgentProfile>) => {
    props.onChange({
      ...v,
      ...patch,
      updated_at: new Date().toISOString(),
    })
  }

  const runParse = async () => {
    const text = sourcePrompt.trim()
    setLoading(true)
    setParseErr(null)
    setRawOutput(null)
    setPrefill(null)
    try {
      const cfg = defaultBailianConfig()
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: cfg.temperature,
        // 解析输出是严格 JSON；当 source_prompt_text 很长时，1024 可能导致半截 JSON，从而触发 Unexpected end of JSON input
        max_tokens: Math.max(cfg.max_tokens, 2048),
        messages: buildAgentProfileParseMessages({ source_prompt_text: text }),
      })
      if (!r.ok) {
        setParseErr(`LLM 调用失败：${r.error.code} · ${r.error.message}`)
        return
      }

      setRawOutput(r.data.text)
      const parsed = parseAgentProfileParseOutput(r.data.text)
      if (!parsed.ok) {
        setParseErr(parsed.error.message)
        return
      }

      // 重要：只生成“可应用的预填草稿”，不直接写入表单（避免自动保存）
      setPrefill({
        name: parsed.data.name,
        category: parsed.data.category,
        description: parsed.data.description,
        role_definition: parsed.data.role_definition,
        authority_source: parsed.data.authority_source,
        core_skills: parsed.data.core_skills,
        style_features: parsed.data.style_features,
        boundaries: parsed.data.boundaries.join('\n'),
        forbidden_items: parsed.data.forbidden_items.join('\n'),
        output_requirements: parsed.data.output_requirements,
      })
    } finally {
      setLoading(false)
    }
  }

  const applyPrefill = () => {
    if (!prefill) return
    set({
      name: prefill.name,
      category: prefill.category,
      description: prefill.description,
      role_definition: prefill.role_definition,
      authority_source: prefill.authority_source,
      core_skills: prefill.core_skills,
      style_features: prefill.style_features,
      boundaries: prefill.boundaries,
      forbidden_items: prefill.forbidden_items,
      output_requirements: prefill.output_requirements,
      // source_prompt_text 不由 LLM 返回，避免长文本塞进 JSON 导致截断；这里直接取当前输入框内容
      source_prompt_text: sourcePrompt.trim(),
    })
    // 应用后，把当前输入框内容同步回可追溯字段（也便于下次编辑）
    setSourcePrompt(sourcePrompt.trim())
    setPrefill(null)
    setParseErr(null)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-white/10 bg-black/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">智能解析（MVP）</div>
          <button
            type="button"
            onClick={runParse}
            disabled={loading || !sourcePrompt.trim()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white disabled:opacity-40"
          >
            {loading ? '解析中…' : '智能解析'}
          </button>
        </div>
        <div className="mt-2 text-xs text-white/60">
          说明：解析成功后会先生成“预填草稿”，需要你点击“应用到表单”才会写入（避免自动保存/污染）。
        </div>

        <label className="mt-3 block space-y-2">
          <div className="text-xs text-white/70">原始角色 prompt（用于解析，不会自动保存）</div>
          <textarea
            value={sourcePrompt}
            onChange={(e) => setSourcePrompt(e.target.value)}
            rows={6}
            className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
            placeholder="粘贴你的角色 prompt，例如：你是一个……你擅长……你不能……输出格式……"
          />
        </label>

        {parseErr && (
          <div className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
            <div className="font-semibold">解析失败</div>
            <div className="mt-1 whitespace-pre-wrap">{parseErr}</div>
            <div className="mt-2 text-xs opacity-80">提示：失败时不会修改当前表单任何字段。</div>
          </div>
        )}

        {prefill && (
          <div className="mt-3 rounded-md border border-white/10 bg-black/10 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">预填草稿已生成</div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={applyPrefill}
                  className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white hover:bg-white/15"
                >
                  应用到表单
                </button>
                <button
                  type="button"
                  onClick={() => setPrefill(null)}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                >
                  丢弃
                </button>
              </div>
            </div>
            <div className="mt-2 grid gap-2 text-xs text-white/70 md:grid-cols-2">
              <div className="truncate">name：{prefill.name || '（空）'}</div>
              <div className="truncate">category：{prefill.category || '（空）'}</div>
              <div className="truncate md:col-span-2">description：{prefill.description || '（空）'}</div>
              <div className="truncate md:col-span-2">skills：{prefill.core_skills.length}</div>
            </div>
          </div>
        )}

        {rawOutput && (
          <details className="mt-3 rounded-md border border-white/10 bg-black/10 p-3">
            <summary className="cursor-pointer text-xs text-white/70">查看 raw LLM 输出（调试用）</summary>
            <pre className="mt-2 max-h-[260px] overflow-auto whitespace-pre-wrap text-xs text-white/80">
{rawOutput}
            </pre>
          </details>
        )}
      </div>

      <FieldText label="名称（name）" value={v.name} onChange={(x) => set({ name: x })} />
      <FieldText
        label="分类（category）"
        value={v.category}
        onChange={(x) => set({ category: x })}
      />
      <FieldArea
        label="简述（description）"
        value={v.description}
        onChange={(x) => set({ description: x })}
      />
      <FieldArea
        label="角色定义（role_definition）"
        value={v.role_definition}
        onChange={(x) => set({ role_definition: x })}
      />
      <FieldArea
        label="权威来源（authority_source）"
        value={v.authority_source}
        onChange={(x) => set({ authority_source: x })}
      />
      <FieldList
        label="核心技能（core_skills）"
        value={v.core_skills}
        placeholder="一行一个技能"
        onChange={(x) => set({ core_skills: x })}
      />
      <FieldList
        label="风格特征（style_features）"
        value={v.style_features}
        placeholder="一行一个风格特征"
        onChange={(x) => set({ style_features: x })}
      />
      <FieldArea
        label="边界（boundaries）"
        value={v.boundaries}
        onChange={(x) => set({ boundaries: x })}
      />
      <FieldArea
        label="禁止事项（forbidden_items）"
        value={v.forbidden_items}
        onChange={(x) => set({ forbidden_items: x })}
      />
      <FieldArea
        label="输出要求（output_requirements）"
        value={v.output_requirements}
        onChange={(x) => set({ output_requirements: x })}
      />
      <FieldArea
        label="检索要求（retrieval_requirements）"
        value={v.retrieval_requirements}
        onChange={(x) => set({ retrieval_requirements: x })}
      />

      <label className="flex items-center justify-between gap-3 rounded-md border border-white/10 bg-black/20 px-3 py-2">
        <div className="text-xs text-white/70">启用（is_active）</div>
        <input
          type="checkbox"
          checked={!!v.is_active}
          onChange={(e) => set({ is_active: e.target.checked })}
          className="h-4 w-4"
        />
      </label>

      <FieldArea
        label="source_prompt_text（追溯用，可选）"
        value={v.source_prompt_text || ''}
        onChange={(x) => set({ source_prompt_text: x })}
      />

      <div className="text-xs text-white/50">
        id: {v.id} · created_at: {v.created_at} · updated_at: {v.updated_at}
      </div>
    </div>
  )
}

function FieldText(props: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="text-xs text-white/70">{props.label}</div>
      <input
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
      />
    </label>
  )
}

function FieldArea(props: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="text-xs text-white/70">{props.label}</div>
      <textarea
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        rows={3}
        className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
      />
    </label>
  )
}

function FieldList(props: {
  label: string
  value: string[]
  placeholder: string
  onChange: (v: string[]) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="text-xs text-white/70">{props.label}</div>
      <textarea
        value={props.value.join('\n')}
        onChange={(e) =>
          props.onChange(
            e.target.value
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
          )
        }
        placeholder={props.placeholder}
        rows={3}
        className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
      />
    </label>
  )
}

