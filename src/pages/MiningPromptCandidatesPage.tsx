import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AssetIdentityMeta } from '../components/AssetIdentityMeta'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { deriveMiningPromptCandidatePageSuggestion } from '../lib/researchWorkflowSuggestions'
import type { MiningPromptCandidate } from '../domain/miningPromptCandidate'
import type { MiningPreset } from '../services/research/client'
import {
  archiveMiningPromptCandidate,
  createMiningPresetDraftFromCandidate,
  deleteMiningPromptCandidate,
  duplicateMiningPromptCandidate,
  getMiningPromptBenchmarkRun,
  listMiningPresets,
  listMiningPromptCandidates,
  markMiningPromptCandidateAsCandidate,
  publishMiningPromptCandidate,
  updateMiningPromptCandidate,
} from '../services/research/client'

const STORAGE_HINT = 'server/data/miningPromptCandidates.json（用户自建候选资产）'

function statusBadgeClass(s: string) {
  if (s === 'published') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  if (s === 'candidate') return 'border-sky-500/35 bg-sky-500/10 text-sky-100'
  if (s === 'draft') return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
  return 'border-white/20 bg-white/5 text-white/60'
}

export function MiningPromptCandidatesPage(props: {
  onBackToForge: () => void
  onOpenResearch?: () => void
  onOpenMiningPresets?: () => void
}) {
  const [items, setItems] = useState<MiningPromptCandidate[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [selectedKey, setSelectedKey] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [md, setMd] = useState('')
  const [dirty, setDirty] = useState(false)
  const [runDetail, setRunDetail] = useState('')
  const [basePresetKeyDraft, setBasePresetKeyDraft] = useState('')
  const [presetDraftBusy, setPresetDraftBusy] = useState(false)
  const [miningPresetsForSource, setMiningPresetsForSource] = useState<MiningPreset[]>([])
  const [miningPresetsListOk, setMiningPresetsListOk] = useState(false)
  const guardRef = useRef(false)
  const markCandidatePageBtnRef = useRef<HTMLButtonElement | null>(null)
  const publishPageBtnRef = useRef<HTMLButtonElement | null>(null)
  const presetDraftPageBtnRef = useRef<HTMLButtonElement | null>(null)

  const selected = useMemo(() => items.find((x) => x.key === selectedKey) || null, [items, selectedKey])

  const refreshMiningPresetsForSource = useCallback(async () => {
    const pm = await listMiningPresets()
    if (pm.ok) {
      setMiningPresetsForSource(pm.data.items || [])
      setMiningPresetsListOk(true)
    } else {
      setMiningPresetsForSource([])
      setMiningPresetsListOk(false)
    }
  }, [])

  useEffect(() => {
    void refreshMiningPresetsForSource()
  }, [refreshMiningPresetsForSource])

  const publishedCandidateHasPresetDraft = useMemo(() => {
    if (!selected || selected.status !== 'published') return false
    if (!miningPresetsListOk) return false
    const ck = String(selected.key || '').trim()
    if (!ck) return false
    return miningPresetsForSource.some((p) => String(p.sourceMiningPromptCandidateKey || '').trim() === ck)
  }, [selected, miningPresetsForSource, miningPresetsListOk])

  const candidateWorkflowSuggestion = useMemo(
    () =>
      deriveMiningPromptCandidatePageSuggestion({
        selected,
        presetDraftBusy,
        hasOpenResearch: !!props.onOpenResearch,
        hasOpenMiningPresets: !!props.onOpenMiningPresets,
        publishedCandidateHasPresetDraft,
      }),
    [
      selected,
      presetDraftBusy,
      props.onOpenResearch,
      props.onOpenMiningPresets,
      publishedCandidateHasPresetDraft,
    ],
  )

  const runCandidateWorkflowPrimary = useCallback(() => {
    const s = candidateWorkflowSuggestion
    if (!s) return
    switch (s.primaryAction) {
      case 'open_research':
        props.onOpenResearch?.()
        return
      case 'click_mark_candidate':
        markCandidatePageBtnRef.current?.click()
        return
      case 'click_publish_candidate':
        publishPageBtnRef.current?.click()
        return
      case 'click_create_preset_draft':
        presetDraftPageBtnRef.current?.click()
        return
      case 'open_mining_presets':
        props.onOpenMiningPresets?.()
        return
      default:
        return
    }
  }, [
    candidateWorkflowSuggestion,
    props.onOpenResearch,
    props.onOpenMiningPresets,
  ])

  const runCandidateWorkflowSecondary = useCallback(() => {
    const sec = candidateWorkflowSuggestion?.secondary
    if (!sec) return
    if (sec.action === 'open_mining_presets') props.onOpenMiningPresets?.()
  }, [candidateWorkflowSuggestion?.secondary, props.onOpenMiningPresets])

  const load = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listMiningPromptCandidates()
    setLoading(false)
    if (!r.ok) {
      setItems([])
      setErr(`加载失败：${r.error.code}: ${r.error.message}`)
      return
    }
    const list = r.data.items || []
    setItems(list)
    if (guardRef.current) return
    if (list.length === 0) {
      setSelectedKey('')
      setName('')
      setDescription('')
      setMd('')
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
    if (dirty || !selected) return
    setName(selected.name)
    setDescription(selected.description || '')
    setMd(selected.candidateMiningPromptMarkdown || '')
    setRunDetail('')
  }, [selected, dirty])

  async function loadLatestRunPreview(c: MiningPromptCandidate) {
    setRunDetail('')
    const id = c.latestBenchmarkRunId?.trim()
    if (!id) return
    const r = await getMiningPromptBenchmarkRun(id)
    if (!r.ok) {
      setRunDetail(`拉取运行详情失败：${r.error.message}`)
      return
    }
    const run = r.data.run
    const lines = [
      `推荐：${run.recommendation}`,
      typeof run.averageScore === 'number' ? `均分：${run.averageScore.toFixed(2)}` : '',
      '',
      run.summaryMarkdown,
    ].filter(Boolean)
    setRunDetail(lines.join('\n'))
  }

  async function onSaveMeta() {
    if (!selectedKey) return
    setErr('')
    setNote('')
    const r = await updateMiningPromptCandidate(selectedKey, {
      name: name.trim(),
      description: description.trim(),
      candidateMiningPromptMarkdown: md.trim(),
    })
    if (!r.ok) {
      setErr(`保存失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已保存修改。')
    setDirty(false)
    await load()
  }

  async function onDuplicate() {
    if (!selected) return
    setErr('')
    const r = await duplicateMiningPromptCandidate(selected.key)
    if (!r.ok) {
      setErr(`复制失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote(`已复制为新候选（key=${r.data.candidate.key}）。`)
    setSelectedKey(r.data.candidate.key)
    await load()
  }

  async function onDelete() {
    if (!selected) return
    if (!window.confirm(`确定删除候选「${selected.name}」？`)) return
    setErr('')
    const r = await deleteMiningPromptCandidate(selected.key)
    if (!r.ok) {
      setErr(`删除失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已删除。')
    await load()
  }

  async function onMarkCandidate() {
    if (!selected) return
    setErr('')
    const r = await markMiningPromptCandidateAsCandidate(selected.key)
    if (!r.ok) {
      setErr(`操作失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已标记为 candidate。')
    await load()
  }

  async function onPublish() {
    if (!selected) return
    const sum = selected.latestBenchmarkSummary
    const weakBench =
      !selected.latestBenchmarkRunId ||
      (sum && sum.recommendation && sum.recommendation !== 'publishable')
    if (weakBench) {
      const ok = window.confirm(
        '尚未存在 benchmark 记录，或最新推荐不是 publishable。仍要继续发布为「已发布候选资产」吗？（不会改写 MiningPreset）',
      )
      if (!ok) return
    }
    setErr('')
    const r = await publishMiningPromptCandidate(selected.key)
    if (!r.ok) {
      setErr(`发布失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已发布为正式候选资产（未改写 MiningPreset）。')
    await load()
  }

  async function onArchive() {
    if (!selected) return
    if (!window.confirm('确定归档该候选？')) return
    setErr('')
    const r = await archiveMiningPromptCandidate(selected.key)
    if (!r.ok) {
      setErr(`归档失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setNote('已归档。')
    await load()
  }

  async function onCreateMiningPresetDraft() {
    if (!selected || selected.status !== 'published') return
    setErr('')
    setNote('')
    setPresetDraftBusy(true)
    const base = basePresetKeyDraft.trim()
    const r = await createMiningPresetDraftFromCandidate(selected.key, base ? { baseMiningPresetKey: base } : {})
    setPresetDraftBusy(false)
    if (!r.ok) {
      setErr(`生成失败：${r.error.code}: ${r.error.message}`)
      return
    }
    const p = r.data.createdMiningPreset
    await refreshMiningPresetsForSource()
    setNote(
      `${r.data.message} 新草案：${p.name}（key=${p.key}，enabled=${p.enabled}）。请到挖矿模板库审阅后再手动启用。`,
    )
  }

  const modeDescription = useMemo(() => {
    if (loading) return '正在同步服务端候选列表…'
    if (!selected) return items.length ? '请选择左侧候选' : '库为空'
    return `查看「${selected.name || selected.key}」`
  }, [loading, selected, items.length])

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="挖矿 Prompt 候选（MiningPromptCandidate）"
        storageKey={STORAGE_HINT}
        inventoryLine={`服务端共 ${items.length} 条自建候选`}
        modeDescription={modeDescription}
        hint="由反推结果保存；可跑 benchmark 与发布门；不会自动改写 MiningPreset。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">挖矿 Prompt 候选</div>
          <div className="mt-1 text-sm text-white/60">管理候选资产与状态流转。</div>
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
          {props.onOpenMiningPresets ? (
            <button
              type="button"
              onClick={() => props.onOpenMiningPresets?.()}
              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              挖矿模板库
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
          <div className="mb-2 text-xs font-semibold text-white/60">列表</div>
          {loading ? <div className="text-sm text-white/50">加载中…</div> : null}
          {!loading && items.length === 0 ? <div className="text-sm text-white/45">暂无候选；可在定时研究页从反推结果保存。</div> : null}
          <ul className="mt-2 max-h-[32rem] space-y-1 overflow-y-auto text-sm">
            {items.map((it) => (
              <li key={it.key}>
                <button
                  type="button"
                  onClick={() => {
                    guardRef.current = false
                    setSelectedKey(it.key)
                    setDirty(false)
                    setErr('')
                    setNote('')
                  }}
                  className={[
                    'w-full rounded-md border px-2 py-1.5 text-left text-xs transition',
                    it.key === selectedKey
                      ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-50'
                      : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
                  ].join(' ')}
                >
                  <div className="truncate font-medium">{it.name}</div>
                  <AssetIdentityMeta
                    assetType="mining_prompt_candidate"
                    objectKey={it.key}
                    version={it.version}
                    density="compact"
                  />
                  <div className="mt-0.5">
                    <span className={`rounded px-1 py-0.5 text-[10px] ${statusBadgeClass(it.status)}`}>{it.status}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="min-w-0 space-y-3 rounded-xl border border-white/10 bg-black/25 p-4">
          {!selected ? (
            <div className="text-sm text-white/50">请选择左侧条目。</div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-white/90">{selected.name}</div>
                  <div className="mt-1 font-mono text-[11px] text-white/45">{selected.key}</div>
                </div>
                <span className={`rounded-md border px-2 py-0.5 text-xs ${statusBadgeClass(selected.status)}`}>
                  {selected.status} · v{selected.version}
                </span>
              </div>

              {candidateWorkflowSuggestion ? (
                <div className="rounded-lg border border-violet-500/30 bg-violet-950/[0.18] px-3 py-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-violet-200/90">下一步建议</div>
                  <div className="mt-1 text-sm font-medium text-violet-50/95">{candidateWorkflowSuggestion.title}</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-white/62">
                    {candidateWorkflowSuggestion.description}
                  </p>
                  {candidateWorkflowSuggestion.blockedReason && !candidateWorkflowSuggestion.isAvailable ? (
                    <p className="mt-1 text-[10px] text-amber-200/90">{candidateWorkflowSuggestion.blockedReason}</p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        candidateWorkflowSuggestion.primaryAction === 'none' ||
                        !candidateWorkflowSuggestion.isAvailable
                      }
                      onClick={runCandidateWorkflowPrimary}
                      className={[
                        'rounded-md px-3 py-1.5 text-xs font-semibold transition',
                        candidateWorkflowSuggestion.primaryAction === 'none' ||
                        !candidateWorkflowSuggestion.isAvailable
                          ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                          : 'border border-violet-400/45 bg-violet-500/25 text-violet-50 hover:bg-violet-500/35',
                      ].join(' ')}
                    >
                      {candidateWorkflowSuggestion.actionLabel}
                    </button>
                    {candidateWorkflowSuggestion.secondary ? (
                      <button
                        type="button"
                        onClick={runCandidateWorkflowSecondary}
                        className="rounded-md border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-white/75 hover:bg-white/10"
                      >
                        {candidateWorkflowSuggestion.secondary.actionLabel}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="grid gap-2 text-[11px] text-white/55">
                <div>
                  来源：反推{' '}
                  <span className="font-mono text-white/75">{selected.sourceRefinementProfileKey || '—'}</span>
                  {selected.sourceRefinementProfileVersion != null ? ` v${selected.sourceRefinementProfileVersion}` : ''}
                  {' · '}熔炼{' '}
                  <span className="font-mono text-white/75">{selected.sourceSmeltPromptProfileKey || '—'}</span>
                  {selected.sourceSmeltPromptProfileVersion != null ? ` v${selected.sourceSmeltPromptProfileVersion}` : ''}
                  {' · '}维度表{' '}
                  <span className="font-mono text-white/75">{selected.sourceContentDimensionSchemaKey || '—'}</span>
                  {selected.sourceContentDimensionSchemaVersion != null
                    ? ` v${selected.sourceContentDimensionSchemaVersion}`
                    : ''}
                </div>
                {selected.latestBenchmarkSummary ? (
                  <div className="rounded border border-white/10 bg-black/30 px-2 py-1.5 text-white/70">
                    最新 benchmark：{selected.latestBenchmarkSummary.benchmarkSetKey || '—'} · 样本{' '}
                    {selected.latestBenchmarkSummary.passedSampleCount}/{selected.latestBenchmarkSummary.sampleCount}
                    {selected.latestBenchmarkSummary.averageScore != null
                      ? ` · 均分 ${selected.latestBenchmarkSummary.averageScore.toFixed(2)}`
                      : ''}
                    {selected.latestBenchmarkSummary.recommendation
                      ? ` · ${selected.latestBenchmarkSummary.recommendation}`
                      : ''}
                  </div>
                ) : (
                  <div className="text-amber-200/80">尚未运行 benchmark。</div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {selected.status === 'draft' ? (
                  <button
                    ref={markCandidatePageBtnRef}
                    type="button"
                    onClick={() => void onMarkCandidate()}
                    className="rounded-md border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/25"
                  >
                    标记为 candidate
                  </button>
                ) : null}
                {selected.status === 'candidate' ? (
                  <button
                    ref={publishPageBtnRef}
                    type="button"
                    onClick={() => void onPublish()}
                    className="rounded-md border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25"
                  >
                    发布
                  </button>
                ) : null}
                {selected.status !== 'archived' ? (
                  <button
                    type="button"
                    onClick={() => void onArchive()}
                    className="rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
                  >
                    归档
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void onDuplicate()}
                  className="rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
                >
                  复制
                </button>
                <button
                  type="button"
                  onClick={() => void onDelete()}
                  className="rounded-md border border-red-400/30 bg-red-950/25 px-3 py-1.5 text-xs text-red-100 hover:bg-red-950/40"
                >
                  删除
                </button>
                {selected.latestBenchmarkRunId ? (
                  <button
                    type="button"
                    onClick={() => void loadLatestRunPreview(selected)}
                    className="rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
                  >
                    加载最新 benchmark 详情
                  </button>
                ) : null}
              </div>

              {selected.status === 'published' ? (
                <div className="space-y-2 rounded-lg border border-amber-500/25 bg-amber-950/20 p-3 text-[11px] text-amber-50/95">
                  <p className="text-[10px] leading-relaxed text-amber-100/90">
                    该操作只会生成新的 MiningPreset 草案，不会自动替换当前已启用的挖矿工艺。
                  </p>
                  <label className="block text-[10px] font-semibold text-white/55">
                    可选底稿 preset key（复制其 defaultCron / defaultTimezone；prompt 仍以候选正文为准）
                  </label>
                  <input
                    value={basePresetKeyDraft}
                    onChange={(e) => setBasePresetKeyDraft(e.target.value)}
                    placeholder="例如 ai_strategy_research_hourly"
                    className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 font-mono text-[11px] text-white outline-none focus:border-amber-400/40"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      ref={presetDraftPageBtnRef}
                      type="button"
                      disabled={presetDraftBusy}
                      onClick={() => void onCreateMiningPresetDraft()}
                      className={[
                        'rounded-md px-3 py-1.5 text-xs font-semibold',
                        presetDraftBusy
                          ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                          : 'border border-amber-400/40 bg-amber-500/20 text-amber-50 hover:bg-amber-500/30',
                      ].join(' ')}
                    >
                      {presetDraftBusy ? '生成中…' : '生成 MiningPreset 草案'}
                    </button>
                    {props.onOpenMiningPresets ? (
                      <button
                        type="button"
                        onClick={() => props.onOpenMiningPresets?.()}
                        className="rounded-md border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/75 hover:bg-white/10"
                      >
                        打开挖矿模板库
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="space-y-2 border-t border-white/10 pt-3">
                <label className="block text-[11px] font-semibold text-white/55">名称</label>
                <input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    setDirty(true)
                  }}
                  className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-cyan-400/40"
                />
                <label className="block text-[11px] font-semibold text-white/55">说明</label>
                <input
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value)
                    setDirty(true)
                  }}
                  className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-1.5 text-sm text-white outline-none focus:border-cyan-400/40"
                />
                <label className="block text-[11px] font-semibold text-white/55">候选挖矿 Prompt（Markdown）</label>
                <textarea
                  value={md}
                  onChange={(e) => {
                    setMd(e.target.value)
                    setDirty(true)
                  }}
                  rows={12}
                  className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 font-mono text-xs text-white outline-none focus:border-cyan-400/40"
                />
                <button
                  type="button"
                  disabled={!dirty}
                  onClick={() => void onSaveMeta()}
                  className={[
                    'rounded-md px-4 py-2 text-sm font-semibold',
                    dirty
                      ? 'border border-cyan-400/40 bg-cyan-500/20 text-cyan-50 hover:bg-cyan-500/30'
                      : 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35',
                  ].join(' ')}
                >
                  保存编辑
                </button>
              </div>

              {runDetail ? (
                <div className="border-t border-white/10 pt-3">
                  <div className="mb-1 text-[11px] font-semibold text-white/55">Benchmark 详情</div>
                  <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/40 p-2 font-mono text-[10px] text-white/80">
                    {runDetail}
                  </pre>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
