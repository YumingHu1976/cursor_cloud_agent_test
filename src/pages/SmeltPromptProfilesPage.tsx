import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  SMELT_ANALYSIS_LAYER_LABELS,
  SMELT_DEFAULT_OUTPUT_SCHEMA,
  type SmeltAnalysisLayer,
  type SmeltPromptProfile,
} from '../domain/smeltPromptProfile'
import {
  createSmeltPromptProfile,
  deleteSmeltPromptProfile,
  duplicateSmeltPromptProfile,
  listSmeltPromptProfiles,
  updateSmeltPromptProfile,
} from '../services/research/client'

const STORAGE_HINT = 'server/data/smeltPromptProfiles.json（自建）+ builtinSmeltPromptProfiles.mjs（内置）'

const ANALYSIS_OPTIONS: SmeltAnalysisLayer[] = ['content_only', 'technical_only', 'cross_domain', 'strategy_only']

type EditorMode = 'browse' | 'create'

function linesToArray(s: string) {
  return s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
}

function arrayToLines(arr: string[] | undefined) {
  return (arr && arr.length ? arr : []).join('\n')
}

function emptyForm(): Omit<SmeltPromptProfile, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: '',
    name: '',
    description: '',
    analysisLayer: 'content_only',
    systemPrompt: '',
    userPromptTemplate:
      'jobId: {{JOB_ID}}\n\n以下是合并后的原矿正文（含文件标记）。请严格按系统说明只输出 JSON：\n\n---\n{{COMBINED_CONTENT}}\n---\n',
    outputFormat: 'json',
    outputSchema: { ...SMELT_DEFAULT_OUTPUT_SCHEMA },
    focusInstructions: [],
    forbiddenInstructions: [],
    version: 1,
    status: 'draft',
  }
}

function profileToForm(p: SmeltPromptProfile): Omit<SmeltPromptProfile, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: p.key,
    name: p.name,
    description: p.description || '',
    analysisLayer: p.analysisLayer,
    systemPrompt: p.systemPrompt,
    userPromptTemplate: p.userPromptTemplate,
    outputFormat: 'json',
    outputSchema: p.outputSchema || { ...SMELT_DEFAULT_OUTPUT_SCHEMA },
    focusInstructions: p.focusInstructions || [],
    forbiddenInstructions: p.forbiddenInstructions || [],
    version: p.version,
    status: p.status,
  }
}

export function SmeltPromptProfilesPage(props: {
  onBackToForge: () => void
  onOpenResearch?: () => void
}) {
  const [items, setItems] = useState<SmeltPromptProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [mode, setMode] = useState<EditorMode>('browse')
  const [form, setForm] = useState(emptyForm())
  const [focusLines, setFocusLines] = useState('')
  const [forbiddenLines, setForbiddenLines] = useState('')
  const [dirty, setDirty] = useState(false)
  const guardCreateRef = useRef(false)

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listSmeltPromptProfiles()
    setLoading(false)
    if (!r.ok) {
      setItems([])
      setErr(`加载失败：${r.error.code}: ${r.error.message}`)
      return
    }
    const list = r.data.items || []
    setItems(list)
    if (guardCreateRef.current) return
    if (list.length === 0) {
      setSelectedKey('')
      setForm(emptyForm())
      setFocusLines('')
      setForbiddenLines('')
      setDirty(false)
      return
    }
    setSelectedKey((cur) => {
      const exists = cur && list.some((x) => x.key === cur)
      return exists ? cur : list[0].key
    })
    setDirty(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (mode === 'create' || dirty) return
    const row = items.find((x) => x.key === selectedKey)
    if (row) {
      setForm(profileToForm(row))
      setFocusLines(arrayToLines(row.focusInstructions))
      setForbiddenLines(arrayToLines(row.forbiddenInstructions))
    }
  }, [items, selectedKey, mode, dirty])

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步服务端熔炼配方…'
    if (mode === 'create') return '当前模式：新建熔炼 Prompt 配方'
    if (!selected) return items.length ? '请选择左侧配方' : '库为空，可新建'
    return `当前模式：编辑「${selected.name || selected.key}」`
  }, [loading, mode, selected, items.length])

  function selectRow(p: SmeltPromptProfile) {
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(p.key)
    setForm(profileToForm(p))
    setFocusLines(arrayToLines(p.focusInstructions))
    setForbiddenLines(arrayToLines(p.forbiddenInstructions))
    setDirty(false)
    setNote('')
    setErr('')
  }

  function startCreate() {
    guardCreateRef.current = true
    setMode('create')
    setSelectedKey('')
    const f = emptyForm()
    setForm(f)
    setFocusLines('')
    setForbiddenLines('')
    setDirty(true)
    setNote('')
    setErr('')
  }

  async function onDuplicateFromSelected() {
    if (!selected) return
    setErr('')
    setNote('')
    const r = await duplicateSmeltPromptProfile(selected.key)
    if (!r.ok) {
      setErr(`复制为新配方失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(`已复制为新配方（key=${r.data.profile.key}）。`)
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(r.data.profile.key)
    await load()
  }

  async function onSave() {
    setErr('')
    setNote('')
    const focusInstructions = linesToArray(focusLines)
    const forbiddenInstructions = linesToArray(forbiddenLines)
    if (mode === 'create') {
      const r = await createSmeltPromptProfile({
        ...form,
        key: form.key.trim(),
        name: form.name.trim(),
        description: String(form.description ?? '').trim(),
        focusInstructions,
        forbiddenInstructions,
      })
      if (!r.ok) {
        setErr(`保存失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setNote('已创建自建熔炼配方。')
      guardCreateRef.current = false
      setMode('browse')
      setSelectedKey(r.data.profile.key)
      await load()
      return
    }
    if (!selectedKey) return
    const r = await updateSmeltPromptProfile(selectedKey, {
      name: form.name.trim(),
      description: String(form.description ?? '').trim(),
      analysisLayer: form.analysisLayer,
      systemPrompt: form.systemPrompt,
      userPromptTemplate: form.userPromptTemplate,
      outputSchema: form.outputSchema,
      focusInstructions,
      forbiddenInstructions,
      version: form.version,
      status: form.status,
    })
    if (!r.ok) {
      setErr(`保存失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已保存。')
    setDirty(false)
    await load()
  }

  function onCancel() {
    setErr('')
    setNote('')
    guardCreateRef.current = false
    if (mode === 'create') {
      setMode('browse')
      void load()
      return
    }
    if (selected) {
      setForm(profileToForm(selected))
      setFocusLines(arrayToLines(selected.focusInstructions))
      setForbiddenLines(arrayToLines(selected.forbiddenInstructions))
      setDirty(false)
    }
  }

  async function onDelete() {
    if (!selectedKey || mode === 'create') return
    const row = items.find((x) => x.key === selectedKey)
    if (row?.origin === 'builtin') {
      setErr('内置配方不可删除，请使用「复制为新配方」后编辑副本。')
      return
    }
    if (!window.confirm('将删除该自建熔炼配方。继续？')) return
    setErr('')
    setNote('')
    const r = await deleteSmeltPromptProfile(selectedKey)
    if (!r.ok) {
      setErr(`删除失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已删除。')
    setDirty(false)
    await load()
  }

  const builtinReadOnly = mode === 'browse' && selected?.origin === 'builtin'

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="熔炼 Prompt 配方（SmeltPromptProfile）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 条（含内置 + 自建）`}
        modeDescription={modeDescription}
        hint="用于「原矿 → 最小熔炼草案」；与 MiningPreset（挖矿）分轨。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">熔炼 Prompt 管理</div>
          <div className="mt-1 text-sm text-white/60">
            管理熔炼口径（analysisLayer）、system / user 模板；仅已发布（published）可在定时研究页用于生成草案。熔炼 JSON 在原有四键之外，可含
            dimensionCoverageGaps、miningPromptMutations（由协议与内置内容分析配方引导，勿在此页手编 JSON）。
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => props.onBackToForge()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          {props.onOpenResearch && (
            <button
              type="button"
              onClick={() => props.onOpenResearch?.()}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              前往定时研究
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50"
          >
            刷新
          </button>
          <button
            type="button"
            onClick={startCreate}
            className="rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white hover:bg-white/15"
          >
            新建配方
          </button>
        </div>
      </header>

      {(err || note) && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm">
          {err && <div className="text-red-300">{err}</div>}
          {note && <div className="mt-1 text-emerald-200">{note}</div>}
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-[minmax(0,34%)_minmax(0,66%)]">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold">配方列表</div>
            <div className="text-xs text-white/50">{loading ? '加载中…' : `${items.length} 条`}</div>
          </div>
          <div className="mt-3 space-y-2">
            {items.length === 0 && !loading && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无数据。可点击「新建配方」。
              </div>
            )}
            {items.map((p) => {
              const active = p.key === selectedKey && mode === 'browse'
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => selectRow(p)}
                  className={[
                    'w-full rounded-lg border p-3 text-left transition',
                    active ? 'border-white/20 bg-white/10' : 'border-white/10 bg-black/20 hover:bg-black/30',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{p.name || p.key}</div>
                      <AssetIdentityMeta
                        assetType="smelt_prompt_profile"
                        objectKey={p.key}
                        version={p.version}
                        status={p.status}
                        density="compact"
                      />
                      <div className="mt-1 text-[11px] text-white/45">
                        {SMELT_ANALYSIS_LAYER_LABELS[p.analysisLayer] || p.analysisLayer} ·{' '}
                        {p.origin === 'builtin' ? '内置' : '自建'}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[10px] text-white/45">
                      <div>{p.origin === 'builtin' ? '内置' : '自建'}</div>
                      <div className="mt-1 max-w-[7rem] truncate" title={p.updatedAt}>
                        {p.updatedAt?.slice(0, 10) || '—'}
                      </div>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold">编辑区</div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!selected}
                onClick={() => void onDuplicateFromSelected()}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/80 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                复制为新配方
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-white/80 hover:bg-white/10"
              >
                取消编辑
              </button>
              <button
                type="button"
                onClick={() => void onSave()}
                disabled={loading || builtinReadOnly || (mode === 'browse' && !selectedKey)}
                className="rounded-md bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => void onDelete()}
                disabled={mode === 'create' || !selectedKey || builtinReadOnly}
                className="rounded-md border border-red-400/25 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-100 hover:bg-red-500/15 disabled:opacity-40"
              >
                删除自建
              </button>
            </div>
          </div>

          {mode === 'create' && (
            <p className="mt-2 text-xs text-amber-100/80">新建模式：填写唯一 key 后保存；key 保存后不可改。</p>
          )}
          {builtinReadOnly && (
            <p className="mt-2 text-xs text-cyan-100/80">内置配方只读；请用「复制为新配方」生成可编辑副本（新 key，version 从 1 起，状态为 draft）。</p>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">key</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.key}
                readOnly={mode !== 'create'}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, key: e.target.value }))
                  setDirty(true)
                }}
                placeholder="例：my_smelt_profile"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">name</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.name}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">description</div>
              <input
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.description}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, description: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">analysisLayer</div>
              <select
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.analysisLayer}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, analysisLayer: e.target.value as SmeltAnalysisLayer }))
                  setDirty(true)
                }}
              >
                {ANALYSIS_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {SMELT_ANALYSIS_LAYER_LABELS[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <div className="text-xs text-white/60">status</div>
              <select
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.status}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, status: e.target.value as 'draft' | 'published' }))
                  setDirty(true)
                }}
              >
                <option value="draft">draft</option>
                <option value="published">published</option>
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">version（整数）</div>
              <input
                type="number"
                min={1}
                step={1}
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.version}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  const n = Number(e.target.value)
                  setForm((f) => ({ ...f, version: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1 }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">systemPrompt</div>
              <textarea
                className="min-h-[180px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs leading-relaxed text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.systemPrompt}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, systemPrompt: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">
                userPromptTemplate（须含 {'{{COMBINED_CONTENT}}'}；{'{{JOB_ID}}'} 可选）
              </div>
              <textarea
                className="min-h-[120px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs leading-relaxed text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={form.userPromptTemplate}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForm((f) => ({ ...f, userPromptTemplate: e.target.value }))
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">focusInstructions（每行一条）</div>
              <textarea
                className="min-h-[80px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs leading-relaxed text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={focusLines}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setFocusLines(e.target.value)
                  setDirty(true)
                }}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">forbiddenInstructions（每行一条）</div>
              <textarea
                className="min-h-[80px] w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono text-xs leading-relaxed text-white outline-none focus:border-white/20 disabled:opacity-60"
                value={forbiddenLines}
                disabled={builtinReadOnly}
                onChange={(e) => {
                  setForbiddenLines(e.target.value)
                  setDirty(true)
                }}
              />
            </label>
            <div className="sm:col-span-2 text-[11px] text-white/45">
              outputFormat=json；outputSchema 固定为 commonPatterns / promptGapHints / nextMiningQuestions（不在此编辑）。
            </div>
          </div>
          {dirty && !builtinReadOnly && <div className="mt-3 text-xs text-amber-200/80">有未保存修改。</div>}
          {selected && mode === 'browse' && (
            <div className="mt-3 text-[11px] text-white/45">
              origin={selected.origin} · id={selected.id} · createdAt={selected.createdAt} · updatedAt={selected.updatedAt}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
