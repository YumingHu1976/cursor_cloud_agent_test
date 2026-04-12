import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  MINING_REFINEMENT_DEFAULT_OUTPUT_SCHEMA,
  type MiningPromptRefinementProfile,
} from '../domain/miningPromptRefinementProfile'
import {
  createMiningPromptRefinementProfile,
  deleteMiningPromptRefinementProfile,
  duplicateMiningPromptRefinementProfile,
  listMiningPromptRefinementProfiles,
  updateMiningPromptRefinementProfile,
} from '../services/research/client'

const STORAGE_HINT =
  'server/data/miningPromptRefinementProfiles.json（自建）+ builtinMiningPromptRefinementProfiles.mjs（内置）'

type EditorMode = 'browse' | 'create'

function emptyForm(): Omit<MiningPromptRefinementProfile, 'id' | 'origin' | 'createdAt' | 'updatedAt'> {
  return {
    key: '',
    name: '',
    description: '',
    targetDomain: 'content_analysis',
    systemPrompt: '',
    userPromptTemplate:
      '可选 jobId: {{JOB_ID}}\n\n以下是一次 smelt 执行结果（JSON）。请严格按系统说明只输出 JSON：\n\n---\n{{SMELT_EXECUTION_JSON}}\n---\n',
    outputFormat: 'json',
    outputSchema: { ...MINING_REFINEMENT_DEFAULT_OUTPUT_SCHEMA },
    version: 1,
    status: 'draft',
  }
}

function profileToForm(p: MiningPromptRefinementProfile): Omit<
  MiningPromptRefinementProfile,
  'id' | 'origin' | 'createdAt' | 'updatedAt'
> {
  return {
    key: p.key,
    name: p.name,
    description: p.description || '',
    targetDomain: 'content_analysis',
    systemPrompt: p.systemPrompt,
    userPromptTemplate: p.userPromptTemplate,
    outputFormat: 'json',
    outputSchema: p.outputSchema || { ...MINING_REFINEMENT_DEFAULT_OUTPUT_SCHEMA },
    version: p.version,
    status: p.status,
  }
}

export function MiningPromptRefinementProfilesPage(props: {
  onBackToForge: () => void
  onOpenResearch?: () => void
  onOpenRefinementConsole?: () => void
}) {
  const [items, setItems] = useState<MiningPromptRefinementProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [mode, setMode] = useState<EditorMode>('browse')
  const [form, setForm] = useState(emptyForm())
  const [dirty, setDirty] = useState(false)
  const guardCreateRef = useRef(false)

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listMiningPromptRefinementProfiles()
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
    if (row) setForm(profileToForm(row))
  }, [items, selectedKey, mode, dirty])

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步服务端反推工艺…'
    if (mode === 'create') return '当前模式：新建反推工艺'
    if (!selected) return items.length ? '请选择左侧工艺' : '库为空，可新建'
    return `当前模式：编辑「${selected.name || selected.key}」`
  }, [loading, mode, selected, items.length])

  function selectRow(p: MiningPromptRefinementProfile) {
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(p.key)
    setForm(profileToForm(p))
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
    const r = await duplicateMiningPromptRefinementProfile(selected.key)
    if (!r.ok) {
      setErr(`复制失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(`已复制为新工艺（key=${r.data.profile.key}）。`)
    guardCreateRef.current = false
    setMode('browse')
    setSelectedKey(r.data.profile.key)
    await load()
  }

  async function onSave() {
    setErr('')
    setNote('')
    if (mode === 'create') {
      const r = await createMiningPromptRefinementProfile({
        ...form,
        key: form.key.trim(),
        name: form.name.trim(),
        description: String(form.description ?? '').trim(),
        targetDomain: 'content_analysis',
        outputSchema: { ...MINING_REFINEMENT_DEFAULT_OUTPUT_SCHEMA },
      })
      if (!r.ok) {
        setErr(`保存失败：${r.error.code}: ${r.error.message}`)
        return
      }
      setNote('已创建自建反推工艺。')
      guardCreateRef.current = false
      setMode('browse')
      setSelectedKey(r.data.profile.key)
      await load()
      return
    }
    if (!selectedKey) return
    const r = await updateMiningPromptRefinementProfile(selectedKey, {
      name: form.name.trim(),
      description: String(form.description ?? '').trim(),
      systemPrompt: form.systemPrompt,
      userPromptTemplate: form.userPromptTemplate,
      outputSchema: { ...MINING_REFINEMENT_DEFAULT_OUTPUT_SCHEMA },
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
      setDirty(false)
    }
  }

  async function onDelete() {
    if (!selectedKey || mode === 'create') return
    const row = items.find((x) => x.key === selectedKey)
    if (row?.origin === 'builtin') {
      setErr('内置工艺不可删除，请使用「复制为新建」后编辑副本。')
      return
    }
    if (!window.confirm('将删除该自建反推工艺。继续？')) return
    setErr('')
    setNote('')
    const r = await deleteMiningPromptRefinementProfile(selectedKey)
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
        title="挖矿 Prompt 反推工艺（MiningPromptRefinementProfile）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 条（含内置 + 自建）`}
        modeDescription={modeDescription}
        hint="本页管理「怎么反推」的工艺定义。要显式选基线 preset + 熔炼记录并执行，请使用顶栏「反推执行台」。不自动写回 MiningPreset。"
      />

      <div className="rounded-lg border border-violet-500/25 bg-violet-950/[0.15] px-3 py-2 text-[11px] leading-relaxed text-violet-100/90">
        本页用于<strong className="text-white/85">编辑反推工艺</strong>（system / user 模板与发布状态）。
        {props.onOpenRefinementConsole ? (
          <>
            {' '}
            <button
              type="button"
              className="font-semibold text-lime-200 underline decoration-lime-500/50 hover:text-lime-100"
              onClick={() => props.onOpenRefinementConsole?.()}
            >
              前往反推执行台
            </button>
            以执行反推。
          </>
        ) : (
          ' 执行反推请前往顶栏「反推执行台」。'
        )}
      </div>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">挖矿 Prompt 反推</div>
          <div className="mt-1 text-sm text-white/60">
            管理 smelt → 候选挖矿 Prompt 的工艺；须含占位符 {'{{SMELT_EXECUTION_JSON}}'}；{'{{JOB_ID}}'} 可选。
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
          {props.onOpenRefinementConsole ? (
            <button
              type="button"
              onClick={() => props.onOpenRefinementConsole?.()}
              className="rounded-lg border border-lime-500/35 bg-lime-500/10 px-3 py-2 text-sm text-lime-100 hover:bg-lime-500/15"
            >
              反推执行台
            </button>
          ) : null}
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
            新建工艺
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
            <div className="text-sm font-semibold">工艺列表</div>
            <div className="text-xs text-white/50">{loading ? '加载中…' : `${items.length} 条`}</div>
          </div>
          <div className="mt-3 space-y-2">
            {items.length === 0 && !loading && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                暂无数据。可点击「新建工艺」。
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
                        assetType="mining_prompt_refinement_profile"
                        objectKey={p.key}
                        version={p.version}
                        status={p.status}
                        density="compact"
                      />
                      <div className="mt-1 text-[11px] text-white/45">{p.targetDomain}</div>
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
                复制为新建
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
            <p className="mt-2 text-xs text-cyan-100/80">
              内置工艺只读；请用「复制为新建」生成可编辑副本（新 key，version=1，draft）。
            </p>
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
            <label className="space-y-1 sm:col-span-2">
              <div className="text-xs text-white/60">targetDomain</div>
              <select
                className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none disabled:opacity-60"
                value="content_analysis"
                disabled
              >
                <option value="content_analysis">content_analysis（本轮固定）</option>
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
            <label className="space-y-1">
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
                userPromptTemplate（须含 {'{{SMELT_EXECUTION_JSON}}'}；{'{{JOB_ID}}'} 可选）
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
            <div className="sm:col-span-2 text-[11px] text-white/45">
              outputFormat=json；outputSchema 固定为 refinementMarkdown / candidateMiningPromptMarkdown / 四数组（不在此编辑）。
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
