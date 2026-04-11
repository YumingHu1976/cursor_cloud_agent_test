import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentProfile, ForgeRule, PromptBlock, PromptBlockType, PromptTemplate } from '../domain/models'
import { FormalPromotionLineageBanner } from '../components/FormalPromotionLineageBanner'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { agentProfileRepo, forgeRuleRepo, promptTemplateRepo, selectedIdsRepo } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'

const BLOCK_TYPES: Array<{ id: PromptBlockType; label: string }> = [
  { id: 'role', label: 'role' },
  { id: 'skills', label: 'skills' },
  { id: 'style', label: 'style' },
  { id: 'constraints', label: 'constraints' },
  { id: 'output', label: 'output' },
  { id: 'retrieval', label: 'retrieval' },
]

export function PromptTemplatesPage(props: { onBackToForge: () => void }) {
  const [items, setItems] = useLocalStorageJsonState<PromptTemplate[]>(
    promptTemplateRepo.storageKey,
    [],
  )
  const normalizedItems = useMemo(() => promptTemplateRepo.normalizeList(items), [items])
  // 最小兼容：补齐新增字段 agent_profile_id，避免旧数据缺字段导致编辑器分支复杂化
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

  const [agentProfiles] = useLocalStorageJsonState<AgentProfile[]>(
    agentProfileRepo.storageKey,
    [],
  )
  const normalizedAgentProfiles = useMemo(
    () => agentProfileRepo.normalizeList(agentProfiles),
    [agentProfiles],
  )
  const agentProfileNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of normalizedAgentProfiles) map.set(p.id, p.name || '(未命名)')
    return map
  }, [normalizedAgentProfiles])

  const [forgeRules] = useLocalStorageJsonState<ForgeRule[]>(forgeRuleRepo.storageKey, [])
  const [selectedIds, setSelectedIds] = useLocalStorageJsonState(
    selectedIdsRepo.storageKey,
    { agentProfileId: null as string | null, promptTemplateId: null as string | null },
  )

  const [editingId, setEditingId] = useState<string | null>(null)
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
    if (normalizedItems.length === 0) return '当前模式：新建（库为空，可点击「新建模板」）'
    if (!editing) return '当前模式：正在同步编辑器…'
    return `当前模式：编辑「${editing.name || '(未命名)'}」`
  }, [normalizedItems.length, editing])

  const listHint =
    normalizedItems.length > 1 && editing
      ? `提示：左侧列表可点「编辑」切换其它模板（共 ${normalizedItems.length} 条）。`
      : undefined

  const startCreate = () => {
    const created = promptTemplateRepo.createEmpty()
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
      promptTemplateId: prev.promptTemplateId === id ? null : prev.promptTemplateId,
    }))
  }

  const selectForForge = (id: string) => {
    guardNewEditorIdRef.current = null
    setSelectedIds((prev: any) => ({ ...prev, promptTemplateId: id }))
    props.onBackToForge()
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="Prompt 模板库（PromptTemplate）"
        storageKey={promptTemplateRepo.storageKey}
        totalCount={normalizedItems.length}
        modeDescription={modeDescription}
        hint={listHint}
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Prompt 模板库（PromptTemplate）</div>
          <div className="mt-1 text-sm text-white/60">
            最小结构化骨架：结构块配置（role/skills/style/constraints/output/retrieval）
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
            新建 Prompt 模板
          </button>
        </div>
      </header>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">模板列表</div>
          <div className="mt-3 space-y-2">
            {normalizedItems.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                还没有 Prompt 模板。点击“新建 Prompt 模板”开始。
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
                      stage：{it.stage || '—'} · blocks：{it.structure_blocks.length}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-white/50">
                      默认身份：
                      {it.agent_profile_id
                        ? agentProfileNameById.get(it.agent_profile_id) || '(未找到)'
                        : '—'}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-white/50">
                      默认规则：
                      {Array.isArray(it.default_rule_ids) && it.default_rule_ids.length > 0
                        ? `${it.default_rule_ids.length} 条`
                        : '—'}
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
                {selectedIds.promptTemplateId === it.id && (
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
              <PromptTemplateEditor
                value={editing}
                agentProfiles={normalizedAgentProfiles}
                forgeRules={forgeRules}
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

function PromptTemplateEditor(props: {
  value: PromptTemplate
  agentProfiles: AgentProfile[]
  forgeRules: ForgeRule[]
  onChange: (next: PromptTemplate) => void
}) {
  const v = props.value

  const set = (patch: Partial<PromptTemplate>) => {
    props.onChange({
      ...v,
      ...patch,
      updated_at: new Date().toISOString(),
    })
  }

  const addBlock = (t: PromptBlockType) => {
    const b = promptTemplateRepo.createBlock(t)
    set({ structure_blocks: [...v.structure_blocks, b] })
  }

  const updateBlock = (id: string, patch: Partial<PromptBlock>) => {
    set({
      structure_blocks: v.structure_blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    })
  }

  const removeBlock = (id: string) => {
    set({ structure_blocks: v.structure_blocks.filter((b) => b.id !== id) })
  }

  return (
    <div className="space-y-4">
      <FormalPromotionLineageBanner
        promoted_from_candidate_draft_id={v.promoted_from_candidate_draft_id}
        promoted_from_candidate_type={v.promoted_from_candidate_type}
        promoted_at={v.promoted_at}
        source_research_job_id={v.source_research_job_id}
        source_research_run_id={v.source_research_run_id}
      />
      <FieldText label="名称（name）" value={v.name} onChange={(x) => set({ name: x })} />
      <FieldText label="阶段（stage）" value={v.stage} onChange={(x) => set({ stage: x })} />

      <label className="block space-y-2">
        <div className="text-xs text-white/70">默认身份（agent_profile_id，可为空）</div>
        <select
          value={v.agent_profile_id ?? ''}
          onChange={(e) => set({ agent_profile_id: e.target.value || undefined })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        >
          <option value="">未绑定</option>
          {props.agentProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name || '(未命名)'} {p.category ? `· ${p.category}` : ''}
            </option>
          ))}
        </select>
      </label>

      <div className="rounded-lg border border-white/10 bg-black/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">默认规则（default_rule_ids，可多选）</div>
          <div className="text-xs text-white/60">
            已选：{Array.isArray(v.default_rule_ids) ? v.default_rule_ids.length : 0}
          </div>
        </div>
        <div className="mt-2 text-xs text-white/60">
          说明：这里只做弱关联（规则 id 列表），不做优先级/冲突处理/自动启停。
        </div>

        <div className="mt-3 space-y-2">
          {props.forgeRules.length === 0 && (
            <div className="rounded-md border border-dashed border-white/10 bg-black/10 p-3 text-sm text-white/60">
              还没有规则/经验项。请先到“规则/经验库（ForgeRule）”创建。
            </div>
          )}

          {props.forgeRules.map((r) => {
            const list: string[] = Array.isArray(v.default_rule_ids) ? v.default_rule_ids : []
            const enabled = list.includes(r.id)
            return (
              <label
                key={r.id}
                className="flex cursor-pointer items-start justify-between gap-3 rounded-md border border-white/10 bg-black/10 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white/90">
                    {r.name || '(未命名规则)'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-white/55">
                    {r.target_position} · {r.rule_type}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => {
                    const nextEnabled = e.target.checked
                    const cur: string[] = Array.isArray(v.default_rule_ids) ? v.default_rule_ids : []
                    const next = nextEnabled
                      ? Array.from(new Set([...cur, r.id]))
                      : cur.filter((x) => x !== r.id)
                    set({ default_rule_ids: next })
                  }}
                  className="mt-0.5 h-4 w-4"
                />
              </label>
            )
          })}

          {Array.isArray(v.default_rule_ids) && v.default_rule_ids.length > 0 && (
            <div className="rounded-md border border-white/10 bg-black/10 p-3 text-xs text-white/70">
              <div className="font-semibold">已绑定规则（回显）</div>
              <div className="mt-1 whitespace-pre-wrap text-white/60">
                {v.default_rule_ids
                  .map((id) => props.forgeRules.find((r) => r.id === id)?.name || `（未找到）${id}`)
                  .join('\n')}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-white/10 bg-black/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">结构块（structure_blocks）</div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {BLOCK_TYPES.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => addBlock(x.id)}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
              >
                + {x.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 space-y-3">
          {v.structure_blocks.length === 0 && (
            <div className="rounded-md border border-dashed border-white/10 bg-black/10 p-3 text-sm text-white/60">
              还没有结构块。用右上角按钮添加（role/skills/style/constraints/output/retrieval）。
            </div>
          )}
          {v.structure_blocks.map((b) => (
            <div key={b.id} className="rounded-md border border-white/10 bg-black/10 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-white/70">
                  block_type：<span className="text-white">{b.block_type}</span>
                </div>
                <button
                  type="button"
                  onClick={() => removeBlock(b.id)}
                  className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/80 hover:bg-white/10"
                >
                  删除块
                </button>
              </div>
              <div className="mt-2 grid gap-2">
                <FieldText
                  label="title"
                  value={b.title}
                  onChange={(x) => updateBlock(b.id, { title: x })}
                />
                <FieldArea
                  label="content"
                  value={b.content}
                  onChange={(x) => updateBlock(b.id, { content: x })}
                  rows={3}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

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
  rows: number
  onChange: (v: string) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="text-xs text-white/70">{props.label}</div>
      <textarea
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        rows={props.rows}
        className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
      />
    </label>
  )
}

