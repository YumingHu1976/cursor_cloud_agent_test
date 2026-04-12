import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import type { BenchmarkSample, EvaluationBenchmarkSet } from '../domain/evaluationBenchmarkSet'
import {
  createEvaluationBenchmarkSet,
  deleteEvaluationBenchmarkSet,
  duplicateEvaluationBenchmarkSet,
  listEvaluationBenchmarkSets,
  updateEvaluationBenchmarkSet,
} from '../services/research/client'

const STORAGE_HINT =
  'server/data/evaluationBenchmarkSets.json（自建）+ builtinEvaluationBenchmarkSets.mjs（内置 baseline）'

type EditorMode = 'browse' | 'create'

function emptySample(): BenchmarkSample {
  return {
    id: `s_${Date.now()}`,
    label: '新样本',
    smeltExecutionJson: '{"jobId":"local_demo"}',
    notes: '',
    expectedFocus: [],
  }
}

function emptyForm(): Omit<EvaluationBenchmarkSet, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: '',
    name: '',
    description: '',
    status: 'draft',
    version: 1,
    samples: [emptySample()],
    evaluationPrompt: '你是「内容向挖矿 Prompt」评测员。只评判候选 Prompt 是否更聚焦内容层、更少空泛话术；禁止工程/产品建议。输出 JSON：{"verdict":"weak|mixed|strong","notes":"string","score":1-5}',
  }
}

function setToForm(s: EvaluationBenchmarkSet): Omit<EvaluationBenchmarkSet, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: s.key,
    name: s.name,
    description: s.description || '',
    status: s.status,
    version: s.version,
    samples: (s.samples || []).map((x) => ({
      id: x.id,
      label: x.label,
      smeltExecutionJson: x.smeltExecutionJson,
      notes: x.notes,
      expectedFocus: x.expectedFocus ? [...x.expectedFocus] : undefined,
    })),
    evaluationPrompt: s.evaluationPrompt,
  }
}

export function EvaluationBenchmarkSetsPage(props: { onBackToForge: () => void; onOpenResearch?: () => void }) {
  const [items, setItems] = useState<EvaluationBenchmarkSet[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [mode, setMode] = useState<EditorMode>('browse')
  const [form, setForm] = useState(emptyForm())
  const [dirty, setDirty] = useState(false)
  const guardCreateRef = useRef(false)

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])
  const isBuiltin = selected?.origin === 'builtin'

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listEvaluationBenchmarkSets()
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
    if (row) setForm(setToForm(row))
  }, [items, selectedKey, mode, dirty])

  function selectRow(s: EvaluationBenchmarkSet) {
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(s.key)
    setForm(setToForm(s))
    setDirty(false)
    setNote('')
    setErr('')
  }

  function startCreate() {
    guardCreateRef.current = true
    setMode('create')
    setSelectedKey('')
    setForm(emptyForm())
    setDirty(true)
    setNote('')
    setErr('')
  }

  async function onDuplicateFromSelected() {
    if (!selected) return
    setErr('')
    setNote('')
    const r = await duplicateEvaluationBenchmarkSet(selected.key)
    if (!r.ok) {
      setErr(`复制失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(`已复制为新基准集（key=${r.data.benchmarkSet.key}）。`)
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(r.data.benchmarkSet.key)
    await load()
  }

  async function onSave() {
    setErr('')
    setNote('')
    if (mode === 'create') {
      const r = await createEvaluationBenchmarkSet({
        ...form,
        key: form.key.trim(),
        name: form.name.trim(),
        description: String(form.description ?? '').trim(),
        samples: form.samples.map((s) => ({
          id: s.id.trim(),
          label: s.label.trim(),
          smeltExecutionJson: s.smeltExecutionJson.trim(),
          ...(s.notes?.trim() ? { notes: s.notes.trim() } : {}),
          ...(s.expectedFocus?.length ? { expectedFocus: s.expectedFocus } : {}),
        })),
        evaluationPrompt: form.evaluationPrompt.trim(),
      })
      if (!r.ok) {
        setErr(`保存失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setNote('已创建自建评测基准集。')
      guardCreateRef.current = false
      setMode('browse')
      setSelectedKey(r.data.benchmarkSet.key)
      await load()
      return
    }
    if (!selectedKey || isBuiltin) return
    const r = await updateEvaluationBenchmarkSet(selectedKey, {
      name: form.name.trim(),
      description: String(form.description ?? '').trim(),
      status: form.status,
      version: form.version,
      samples: form.samples.map((s) => ({
        id: s.id.trim(),
        label: s.label.trim(),
        smeltExecutionJson: s.smeltExecutionJson.trim(),
        ...(s.notes?.trim() ? { notes: s.notes.trim() } : {}),
        ...(s.expectedFocus?.length ? { expectedFocus: s.expectedFocus } : {}),
      })),
      evaluationPrompt: form.evaluationPrompt.trim(),
    })
    if (!r.ok) {
      setErr(`保存失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已保存。')
    setDirty(false)
    await load()
  }

  async function onDelete() {
    if (!selected || isBuiltin) return
    if (!window.confirm(`确定删除「${selected.name}」？`)) return
    setErr('')
    const r = await deleteEvaluationBenchmarkSet(selected.key)
    if (!r.ok) {
      setErr(`删除失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已删除。')
    await load()
  }

  function updateSample(i: number, patch: Partial<BenchmarkSample>) {
    setForm((f) => {
      const samples = [...f.samples]
      const prev = samples[i]
      if (!prev) return f
      samples[i] = { ...prev, ...patch }
      return { ...f, samples }
    })
    setDirty(true)
  }

  function addSample() {
    setForm((f) => ({ ...f, samples: [...f.samples, emptySample()] }))
    setDirty(true)
  }

  function removeSample(i: number) {
    setForm((f) => ({ ...f, samples: f.samples.filter((_, idx) => idx !== i) }))
    setDirty(true)
  }

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步评测基准集…'
    if (mode === 'create') return '当前模式：新建基准集'
    if (!selected) return items.length ? '请选择左侧条目' : '库为空，可新建'
    return `当前：${selected.name || selected.key}`
  }, [loading, mode, selected, items.length])

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="评测基准（EvaluationBenchmarkSet）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 条（含内置 + 自建）`}
        modeDescription={modeDescription}
        hint="仅内容向评测说明；定时研究页对候选跑 benchmark 时须选用已发布（published）基准集。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">评测基准</div>
          <div className="mt-1 text-sm text-white/60">固定样本 JSON + evaluationPrompt；内置 baseline 可复制为自建再改。</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => props.onBackToForge()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          {props.onOpenResearch ? (
            <button
              type="button"
              onClick={() => props.onOpenResearch?.()}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              定时研究
            </button>
          ) : null}
        </div>
      </header>

      {err ? <div className="rounded-lg border border-red-400/30 bg-red-950/30 px-3 py-2 text-sm text-red-100">{err}</div> : null}
      {note ? (
        <div className="rounded-lg border border-emerald-400/30 bg-emerald-950/25 px-3 py-2 text-sm text-emerald-100">{note}</div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,14rem)_1fr]">
        <div className="rounded-xl border border-white/10 bg-black/25 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-white/60">列表</div>
            <button
              type="button"
              onClick={startCreate}
              className="rounded-md border border-cyan-400/35 bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/25"
            >
              新建
            </button>
          </div>
          {loading ? <div className="text-sm text-white/50">加载中…</div> : null}
          <ul className="mt-2 max-h-[32rem] space-y-1 overflow-y-auto text-sm">
            {items.map((it) => (
              <li key={it.key}>
                <button
                  type="button"
                  onClick={() => selectRow(it)}
                  className={[
                    'w-full rounded-md border px-2 py-1.5 text-left text-xs transition',
                    it.key === selectedKey
                      ? 'border-violet-400/40 bg-violet-500/15 text-violet-50'
                      : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
                  ].join(' ')}
                >
                  <div className="truncate font-medium">{it.name}</div>
                  <AssetIdentityMeta
                    assetType="evaluation_benchmark_set"
                    objectKey={it.key}
                    version={it.version}
                    status={it.status}
                    density="compact"
                  />
                  <div className="mt-0.5">
                    {it.origin === 'builtin' ? (
                      <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] text-amber-100/90">内置</span>
                    ) : (
                      <span className="rounded bg-white/10 px-1 py-0.5 text-[10px] text-white/60">自建</span>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 space-y-3 rounded-xl border border-white/10 bg-black/25 p-4">
          {mode === 'create' ? (
            <div className="text-sm font-semibold text-white/80">新建评测基准集</div>
          ) : selected ? (
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-white/90">{selected.name}</div>
                <div className="mt-1 font-mono text-[11px] text-white/45">{selected.key}</div>
              </div>
              {isBuiltin ? (
                <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-xs text-amber-100">
                  内置只读 · 可复制为自建
                </span>
              ) : (
                <span className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-xs text-white/65">
                  自建可编辑
                </span>
              )}
            </div>
          ) : (
            <div className="text-sm text-white/50">请选择左侧条目或新建。</div>
          )}

          {(mode === 'create' || selected) && (
            <div className="space-y-3 border-t border-white/10 pt-3">
              {mode === 'create' ? (
                <div>
                  <label className="text-[11px] font-semibold text-white/55">key（小写 snake）</label>
                  <input
                    value={form.key}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, key: e.target.value }))
                      setDirty(true)
                    }}
                    className="mt-1 w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 font-mono text-sm text-white outline-none focus:border-violet-400/40"
                  />
                </div>
              ) : null}

              <div>
                <label className="text-[11px] font-semibold text-white/55">名称</label>
                <input
                  value={form.name}
                  disabled={isBuiltin && mode !== 'create'}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, name: e.target.value }))
                    setDirty(true)
                  }}
                  className="mt-1 w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-violet-400/40 disabled:opacity-50"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-white/55">说明</label>
                <input
                  value={form.description}
                  disabled={isBuiltin && mode !== 'create'}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, description: e.target.value }))
                    setDirty(true)
                  }}
                  className="mt-1 w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-violet-400/40 disabled:opacity-50"
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-white/55">状态</label>
                  <select
                    value={form.status}
                    disabled={isBuiltin && mode !== 'create'}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, status: e.target.value as EvaluationBenchmarkSet['status'] }))
                      setDirty(true)
                    }}
                    className="mt-1 block rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-violet-400/40 disabled:opacity-50"
                  >
                    <option value="draft">draft</option>
                    <option value="published">published</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-white/55">version</label>
                  <input
                    type="number"
                    min={1}
                    value={form.version}
                    disabled={isBuiltin && mode !== 'create'}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, version: Math.max(1, Number(e.target.value) || 1) }))
                      setDirty(true)
                    }}
                    className="mt-1 w-24 rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-violet-400/40 disabled:opacity-50"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-white/55">evaluationPrompt</label>
                <textarea
                  value={form.evaluationPrompt}
                  disabled={isBuiltin && mode !== 'create'}
                  rows={5}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, evaluationPrompt: e.target.value }))
                    setDirty(true)
                  }}
                  className="mt-1 w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-xs text-white outline-none focus:border-violet-400/40 disabled:opacity-50"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold text-white/55">样本（smeltExecutionJson 须为合法 JSON 字符串）</label>
                  {!isBuiltin || mode === 'create' ? (
                    <button
                      type="button"
                      onClick={addSample}
                      className="rounded border border-white/15 px-2 py-0.5 text-[10px] text-white/70 hover:bg-white/10"
                    >
                      + 样本
                    </button>
                  ) : null}
                </div>
                <div className="space-y-2">
                  {form.samples.map((s, i) => (
                    <div key={i} className="rounded-md border border-white/10 bg-black/35 p-2">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          placeholder="id"
                          value={s.id}
                          disabled={isBuiltin && mode !== 'create'}
                          onChange={(e) => updateSample(i, { id: e.target.value })}
                          className="rounded border border-white/10 bg-black/40 px-2 py-1 font-mono text-[11px] text-white disabled:opacity-50"
                        />
                        <input
                          placeholder="label"
                          value={s.label}
                          disabled={isBuiltin && mode !== 'create'}
                          onChange={(e) => updateSample(i, { label: e.target.value })}
                          className="rounded border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-white disabled:opacity-50"
                        />
                      </div>
                      <textarea
                        placeholder="smeltExecutionJson"
                        value={s.smeltExecutionJson}
                        disabled={isBuiltin && mode !== 'create'}
                        rows={4}
                        onChange={(e) => updateSample(i, { smeltExecutionJson: e.target.value })}
                        className="mt-2 w-full rounded border border-white/10 bg-black/50 px-2 py-1 font-mono text-[10px] text-white/90 disabled:opacity-50"
                      />
                      {!isBuiltin || mode === 'create' ? (
                        <div className="mt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => removeSample(i)}
                            className="text-[10px] text-red-300/90 hover:underline"
                          >
                            删除该样本
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {!isBuiltin || mode === 'create' ? (
                  <button
                    type="button"
                    onClick={() => void onSave()}
                    className="rounded-md border border-violet-400/40 bg-violet-500/20 px-4 py-2 text-sm font-semibold text-violet-50 hover:bg-violet-500/30"
                  >
                    保存
                  </button>
                ) : null}
                {selected ? (
                  <button
                    type="button"
                    onClick={() => void onDuplicateFromSelected()}
                    className="rounded-md border border-white/15 bg-white/5 px-4 py-2 text-sm text-white/80 hover:bg-white/10"
                  >
                    复制为新建
                  </button>
                ) : null}
                {selected && !isBuiltin ? (
                  <button
                    type="button"
                    onClick={() => void onDelete()}
                    className="rounded-md border border-red-400/30 bg-red-950/25 px-4 py-2 text-sm text-red-100 hover:bg-red-950/40"
                  >
                    删除
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
