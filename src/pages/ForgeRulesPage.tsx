import { useEffect, useMemo, useRef, useState } from 'react'
import type { ForgeRule } from '../domain/models'
import { FormalPromotionLineageBanner } from '../components/FormalPromotionLineageBanner'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { forgeRuleRepo, selectedIdsRepo } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'

export function ForgeRulesPage(props: { onBackToForge: () => void }) {
  const [items, setItems] = useLocalStorageJsonState<ForgeRule[]>(
    forgeRuleRepo.storageKey,
    [],
  )
  const normalizedItems = useMemo(() => forgeRuleRepo.normalizeList(items), [items])
  useEffect(() => {
    try {
      const same =
        Array.isArray(items) &&
        items.length === normalizedItems.length &&
        items.every(
          (x: any, i: number) =>
            x?.id === normalizedItems[i]?.id && x?.updated_at === normalizedItems[i]?.updated_at,
        )
      if (!same) setItems(normalizedItems)
    } catch {
      // ignore
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedItems])
  const [selectedIds, setSelectedIds] = useLocalStorageJsonState(
    selectedIdsRepo.storageKey,
    {
      agentProfileId: null as string | null,
      promptTemplateId: null as string | null,
      enabledForgeRuleIds: [] as string[],
    },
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
    if (normalizedItems.length === 0) return '当前模式：新建（库为空，可点击「新建规则/经验」）'
    if (!editing) return '当前模式：正在同步编辑器…'
    return `当前模式：编辑「${editing.name || '(未命名规则)'}」`
  }, [normalizedItems.length, editing])

  const listHint =
    normalizedItems.length > 1 && editing
      ? `提示：左侧列表可点「编辑」切换其它规则（共 ${normalizedItems.length} 条）。`
      : undefined

  const startCreate = () => {
    const created = forgeRuleRepo.createEmpty()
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
      enabledForgeRuleIds: Array.isArray(prev.enabledForgeRuleIds)
        ? prev.enabledForgeRuleIds.filter((x: string) => x !== id)
        : [],
    }))
  }

  const toggleEnabled = (id: string, enabled: boolean) => {
    setSelectedIds((prev: any) => {
      const list: string[] = Array.isArray(prev.enabledForgeRuleIds)
        ? prev.enabledForgeRuleIds
        : []
      const next = enabled ? Array.from(new Set([...list, id])) : list.filter((x) => x !== id)
      return { ...prev, enabledForgeRuleIds: next }
    })
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="规则/经验库（ForgeRule）"
        storageKey={forgeRuleRepo.storageKey}
        totalCount={normalizedItems.length}
        modeDescription={modeDescription}
        hint={listHint}
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">规则/经验库（ForgeRule / distilledRules）</div>
          <div className="mt-1 text-sm text-white/60">
            最小经验注入：新建 / 编辑 / 浏览 / 本地保存 / 启用开关（用于锻造台组装）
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
            新建规则/经验
          </button>
        </div>
      </header>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">规则列表</div>
          <div className="mt-3 space-y-2">
            {normalizedItems.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                还没有规则/经验项。点击“新建规则/经验”开始。
              </div>
            )}
            {normalizedItems.map((it) => {
              const enabled = Array.isArray(selectedIds.enabledForgeRuleIds)
                ? selectedIds.enabledForgeRuleIds.includes(it.id)
                : false
              return (
                <div
                  key={it.id}
                  className="rounded-lg border border-white/10 bg-black/20 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {it.name || '(未命名规则)'}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-white/60">
                        {it.target_position} · {it.rule_type}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs">
                      <label className="flex items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => toggleEnabled(it.id, e.target.checked)}
                          className="h-4 w-4"
                        />
                        启用
                      </label>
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
                  {it.rule_content && (
                    <div className="mt-2 line-clamp-2 text-xs text-white/55">
                      {it.rule_content}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">编辑器</div>
          <div className="mt-3">
            {!editing && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                请选择一个规则进行编辑，或新建一个规则。
              </div>
            )}
            {editing && (
              <ForgeRuleEditor
                value={editing}
                onChange={(next) =>
                  setItems((prev) => prev.map((x) => (x.id === next.id ? next : x)))
                }
              />
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

function ForgeRuleEditor(props: { value: ForgeRule; onChange: (next: ForgeRule) => void }) {
  const v = props.value

  const set = (patch: Partial<ForgeRule>) => {
    props.onChange({ ...v, ...patch, updated_at: new Date().toISOString() })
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

      <label className="block space-y-2">
        <div className="text-xs text-white/70">规则类型（rule_type）</div>
        <select
          value={v.rule_type}
          onChange={(e) => set({ rule_type: e.target.value as any })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        >
          {forgeRuleRepo.ruleTypes().map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>

      <FieldText
        label="目标阶段（target_stage）"
        value={v.target_stage}
        onChange={(x) => set({ target_stage: x })}
      />

      <label className="block space-y-2">
        <div className="text-xs text-white/70">注入位置（target_position）</div>
        <select
          value={v.target_position}
          onChange={(e) => set({ target_position: e.target.value as any })}
          className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
        >
          {forgeRuleRepo.targetPositions().map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
      </label>

      <FieldArea
        label="触发条件（trigger_conditions）"
        value={v.trigger_conditions}
        onChange={(x) => set({ trigger_conditions: x })}
        rows={2}
      />

      <FieldArea
        label="规则内容（rule_content）"
        value={v.rule_content}
        onChange={(x) => set({ rule_content: x })}
        rows={4}
      />

      <FieldArea
        label="为什么有效（rationale）"
        value={v.rationale}
        onChange={(x) => set({ rationale: x })}
        rows={2}
      />

      <FieldArea
        label="风险（risks）"
        value={v.risks}
        onChange={(x) => set({ risks: x })}
        rows={2}
      />

      <label className="flex items-center gap-2 text-sm text-white/80">
        <input
          type="checkbox"
          checked={v.default_enabled}
          onChange={(e) => set({ default_enabled: e.target.checked })}
          className="h-4 w-4"
        />
        默认启用（default_enabled）
      </label>

      <div className="text-xs text-white/50">
        id: {v.id} · created_at: {v.created_at} · updated_at: {v.updated_at}
      </div>
    </div>
  )
}

function FieldText(props: { label: string; value: string; onChange: (v: string) => void }) {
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

