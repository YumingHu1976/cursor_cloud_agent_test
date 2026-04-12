import { useCallback, useEffect, useMemo, useState } from 'react'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import type {
  MiningPromptRefinementProfile,
  MiningPromptRefinementResult,
} from '../domain/miningPromptRefinementProfile'
import type { MiningPromptCandidate } from '../domain/miningPromptCandidate'
import type { EvaluationBenchmarkSet } from '../domain/evaluationBenchmarkSet'
import type { MiningPromptBenchmarkRun } from '../domain/miningPromptBenchmarkRun'
import {
  createMiningPresetDraftFromCandidate,
  createMiningPromptCandidate,
  getMiningPromptBenchmarkRun,
  listEvaluationBenchmarkSets,
  listJobs,
  listMiningPresets,
  listMiningPromptRefinementProfiles,
  listSmeltExecutionsForJob,
  markMiningPromptCandidateAsCandidate,
  postMiningPromptBenchmarkRun,
  postMiningPromptRefinement,
  publishMiningPromptCandidate,
  type MiningPreset,
  type ResearchJob,
  type SmeltExecutionHistoryEntry,
  type SmeltExecutionResult,
} from '../services/research/client'
import { ResearchRunContentPanel, type RunBodyView } from '../components/ResearchRunContentPanel'

const STORAGE_HINT =
  'server/data/smeltExecutionsHistory.json（熔炼成功记录）+ POST /api/research/mining-prompt-refinements'

function smeltPreview(md: string, max = 160) {
  const t = String(md || '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t || '—'
  return `${t.slice(0, max)}…`
}

export function MiningPromptRefinementConsolePage(props: {
  onBackToForge: () => void
  onOpenMiningPromptRefinementProfiles?: () => void
  onOpenMiningPresets?: () => void
  onOpenMiningPromptCandidates?: () => void
  onOpenEvaluationBenchmarkSets?: () => void
  onOpenResearch?: () => void
}) {
  const [jobs, setJobs] = useState<ResearchJob[]>([])
  const [jobsLoading, setJobsLoading] = useState(true)
  const [presets, setPresets] = useState<MiningPreset[]>([])
  const [refinementProfiles, setRefinementProfiles] = useState<MiningPromptRefinementProfile[]>([])
  const [profilesLoading, setProfilesLoading] = useState(true)

  const [jobId, setJobId] = useState('')
  const [smeltEntries, setSmeltEntries] = useState<SmeltExecutionHistoryEntry[]>([])
  const [smeltLoading, setSmeltLoading] = useState(false)
  const [smeltListErr, setSmeltListErr] = useState('')
  const [smeltEntryId, setSmeltEntryId] = useState('')
  const [presetKey, setPresetKey] = useState('')
  const [refinementProfileKey, setRefinementProfileKey] = useState('')

  const [refinementBusy, setRefinementBusy] = useState(false)
  const [refinementErr, setRefinementErr] = useState('')
  const [refinementResult, setRefinementResult] = useState<MiningPromptRefinementResult | null>(null)
  const [refinementMdView, setRefinementMdView] = useState<RunBodyView>('render')
  const [candidateMdView, setCandidateMdView] = useState<RunBodyView>('render')

  const [saveBusy, setSaveBusy] = useState(false)
  const [linkedCandidate, setLinkedCandidate] = useState<MiningPromptCandidate | null>(null)
  const [benchmarkSets, setBenchmarkSets] = useState<EvaluationBenchmarkSet[]>([])
  const [benchmarkSetKey, setBenchmarkSetKey] = useState('')
  const [benchmarkBusy, setBenchmarkBusy] = useState(false)
  const [gateBusy, setGateBusy] = useState(false)
  const [presetDraftBusy, setPresetDraftBusy] = useState(false)
  const [lastRun, setLastRun] = useState<MiningPromptBenchmarkRun | null>(null)

  const selectedJob = useMemo(() => jobs.find((j) => j.id === jobId) || null, [jobs, jobId])
  const selectedPreset = useMemo(() => presets.find((p) => p.key === presetKey) || null, [presets, presetKey])
  const selectedSmeltEntry = useMemo(
    () => smeltEntries.find((e) => e.id === smeltEntryId) || null,
    [smeltEntries, smeltEntryId],
  )
  const smeltExecution = selectedSmeltEntry?.execution as SmeltExecutionResult | undefined
  const publishedRefinementProfiles = useMemo(
    () => refinementProfiles.filter((p) => p.status === 'published'),
    [refinementProfiles],
  )
  const publishedBenchmarkSets = useMemo(
    () => benchmarkSets.filter((b) => b.status === 'published'),
    [benchmarkSets],
  )

  const inputIssues = useMemo(() => {
    const issues: string[] = []
    if (!jobId) issues.push('未选择研究任务（job）')
    if (jobId && !smeltEntryId) issues.push('未选择熔炼结果记录')
    if (!presetKey) issues.push('未选择基线 MiningPreset')
    if (presetKey && !String(selectedPreset?.prompt || '').trim()) issues.push('基线 MiningPreset 的 prompt 为空')
    if (!refinementProfileKey) issues.push('未选择已发布的反推工艺')
    return issues
  }, [jobId, smeltEntryId, presetKey, refinementProfileKey, selectedPreset?.prompt])

  const canRun = inputIssues.length === 0 && !refinementBusy

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setJobsLoading(true)
      const r = await listJobs()
      if (cancelled) return
      setJobsLoading(false)
      if (!r.ok) {
        setJobs([])
        return
      }
      setJobs(r.data.items || [])
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [pm, pr, bs] = await Promise.all([
        listMiningPresets(),
        listMiningPromptRefinementProfiles(),
        listEvaluationBenchmarkSets(),
      ])
      if (cancelled) return
      setProfilesLoading(false)
      if (pm.ok) setPresets(pm.data.items || [])
      else setPresets([])
      if (pr.ok) setRefinementProfiles(pr.data.items || [])
      else setRefinementProfiles([])
      if (bs.ok) {
        const pub = (bs.data.items || []).filter((x) => x.status === 'published')
        setBenchmarkSets(pub)
        setBenchmarkSetKey((cur) => {
          if (cur && pub.some((x) => x.key === cur)) return cur
          const baseline = pub.find((x) => x.key === 'content_mining_benchmark_baseline_v1')
          return baseline?.key || pub[0]?.key || ''
        })
      } else {
        setBenchmarkSets([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const refreshSmeltList = useCallback(async (jid: string) => {
    if (!jid) {
      setSmeltEntries([])
      setSmeltEntryId('')
      setSmeltListErr('')
      return
    }
    setSmeltLoading(true)
    setSmeltListErr('')
    const r = await listSmeltExecutionsForJob(jid)
    setSmeltLoading(false)
    if (!r.ok) {
      setSmeltEntries([])
      setSmeltEntryId('')
      setSmeltListErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    const items = r.data.items || []
    setSmeltListErr('')
    setSmeltEntries(items)
    setSmeltEntryId((cur) => {
      if (cur && items.some((x) => x.id === cur)) return cur
      return items[0]?.id || ''
    })
  }, [])

  useEffect(() => {
    void refreshSmeltList(jobId)
  }, [jobId, refreshSmeltList])

  useEffect(() => {
    if (!selectedJob?.presetKey) return
    setPresetKey((cur) => {
      if (cur && presets.some((p) => p.key === cur)) return cur
      if (presets.some((p) => p.key === selectedJob.presetKey)) return selectedJob.presetKey
      return cur
    })
  }, [selectedJob?.presetKey, presets])

  useEffect(() => {
    if (publishedRefinementProfiles.length === 0) {
      setRefinementProfileKey('')
      return
    }
    setRefinementProfileKey((cur) =>
      cur && publishedRefinementProfiles.some((p) => p.key === cur)
        ? cur
        : publishedRefinementProfiles[0].key,
    )
  }, [publishedRefinementProfiles])

  async function onRunRefinement() {
    setRefinementErr('')
    setRefinementResult(null)
    if (!canRun || !smeltExecution) return
    setRefinementBusy(true)
    const r = await postMiningPromptRefinement({
      refinementProfileKey,
      currentMiningPresetKey: presetKey,
      jobId: jobId || undefined,
      smeltExecution,
    })
    setRefinementBusy(false)
    if (!r.ok) {
      setRefinementErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    setRefinementResult(r.data)
    setLinkedCandidate(null)
    setLastRun(null)
  }

  async function onSaveCandidate() {
    if (!refinementResult) return
    setSaveBusy(true)
    setRefinementErr('')
    const r = await createMiningPromptCandidate({
      name: `反推执行台 · ${selectedJob?.name || jobId || 'job'} · ${new Date().toISOString().slice(0, 10)}`,
      candidateMiningPromptMarkdown: refinementResult.candidateMiningPromptMarkdown,
      refinementMarkdown: refinementResult.refinementMarkdown,
      dimensionsToAdd: refinementResult.dimensionsToAdd,
      anglesToStrengthen: refinementResult.anglesToStrengthen,
      questionsToRemove: refinementResult.questionsToRemove,
      retrievalHints: refinementResult.retrievalHints,
      sourceRefinementProfileKey: refinementResult.refinementProfileKey,
      sourceRefinementProfileVersion: refinementResult.refinementProfileVersion,
      sourceSmeltPromptProfileKey: refinementResult.sourceSmeltPromptProfileKey,
      sourceSmeltPromptProfileVersion: refinementResult.sourceSmeltPromptProfileVersion,
      sourceContentDimensionSchemaKey: refinementResult.sourceContentDimensionSchemaKey,
      sourceContentDimensionSchemaVersion: refinementResult.sourceContentDimensionSchemaVersion,
    })
    setSaveBusy(false)
    if (!r.ok) {
      setRefinementErr(`保存候选失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setLinkedCandidate(r.data.candidate)
    if (r.data.candidate.latestBenchmarkRunId) {
      const br = await getMiningPromptBenchmarkRun(r.data.candidate.latestBenchmarkRunId)
      if (br.ok) setLastRun(br.data.run)
    } else {
      setLastRun(null)
    }
  }

  async function onBenchmark() {
    if (!linkedCandidate || !benchmarkSetKey || benchmarkBusy) return
    setBenchmarkBusy(true)
    const r = await postMiningPromptBenchmarkRun({
      candidateKey: linkedCandidate.key,
      benchmarkSetKey,
    })
    setBenchmarkBusy(false)
    if (!r.ok) {
      window.alert(`Benchmark 失败：${r.error.code}: ${r.error.message}`)
      return
    }
    setLinkedCandidate(r.data.candidate)
    setLastRun(r.data.run)
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="挖矿 Prompt 反推执行台"
        storageKey={STORAGE_HINT}
        inventoryLine={`任务 ${jobs.length} 个 · 基线模板 ${presets.length} 条`}
        modeDescription="显式选择旧 MiningPreset + 某次熔炼结果 + 反推工艺，执行反推并进入候选治理。"
        hint="本页用于执行反推；修改 system/user 工艺请前往「挖矿 Prompt 反推」管理页。不会自动写回 MiningPreset。"
      />

      <div className="rounded-lg border border-cyan-500/25 bg-cyan-950/[0.12] px-3 py-2 text-[11px] leading-relaxed text-cyan-50/90">
        <span className="font-semibold text-cyan-100/95">关系式：</span>
        旧工艺（MiningPreset.prompt）+ 熔炼结果（smeltExecution）+ 反推工艺（MiningPromptRefinementProfile）→ 候选新挖矿
        Prompt。下方列表<strong className="text-cyan-100/90">仅</strong>收录「定时研究」里<strong className="text-cyan-100/90">生成熔炼草案</strong>（POST
        smelt-executions）成功后的记录；仅「开始熔矿」、仅看 OpenClaw runs 正文，都不会进入此列表。
      </div>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">反推执行台</div>
          <div className="mt-1 text-sm text-white/55">与「挖矿 Prompt 反推」工艺管理页并列；此处只做执行与治理后续。</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => props.onBackToForge()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          {props.onOpenMiningPromptRefinementProfiles ? (
            <button
              type="button"
              onClick={() => props.onOpenMiningPromptRefinementProfiles?.()}
              className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-sm text-violet-100 hover:bg-violet-500/15"
            >
              挖矿 Prompt 反推（工艺）
            </button>
          ) : null}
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

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-xl border border-white/10 bg-black/25 p-4">
          <div className="text-sm font-semibold text-white/90">输入区</div>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-white/55">1. 研究任务（用于拉取熔炼记录）</span>
            <select
              className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
              value={jobId}
              disabled={jobsLoading}
              onChange={(e) => {
                setJobId(e.target.value)
                setSmeltEntryId('')
              }}
            >
              <option value="">{jobsLoading ? '加载任务…' : '请选择 job'}</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name || j.id} · {j.id}
                </option>
              ))}
            </select>
            {selectedJob ? (
              <div className="text-[10px] text-white/45">
                任务绑定 presetKey：<span className="font-mono text-white/65">{selectedJob.presetKey || '—'}</span>
              </div>
            ) : null}
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-white/55">2. 熔炼结果（本任务已记录）</span>
            <select
              className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
              value={smeltEntryId}
              disabled={!jobId || smeltLoading}
              onChange={(e) => setSmeltEntryId(e.target.value)}
            >
              <option value="">{!jobId ? '先选任务' : smeltLoading ? '加载中…' : '请选择一次熔炼'}</option>
              {smeltEntries.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.createdAt.slice(0, 19)} · {e.execution?.smeltPromptProfileKey || '—'} ·{' '}
                  {e.execution?.contentDimensionSchemaKey || '—'}
                </option>
              ))}
            </select>
            {smeltListErr ? (
              <p className="text-[10px] text-rose-200/90">
                拉取熔炼历史失败：{smeltListErr}。若熔炼已成功但此处仍空，请查服务端日志关键字 appendSmeltExecutionHistory。
              </p>
            ) : null}
            {jobId && !smeltLoading && !smeltListErr && smeltEntries.length === 0 ? (
              <p className="text-[10px] text-amber-200/85">
                暂无记录。请先到「定时研究」对该任务点击「生成熔炼草案」并等到成功（不是只点「开始熔矿」）；成功后写入
                server/data/smeltExecutionsHistory.json。
              </p>
            ) : null}
            {smeltExecution ? (
              <p className="text-[10px] leading-relaxed text-white/50">
                smelt 摘要：{smeltPreview(smeltExecution.smeltMarkdown)}
              </p>
            ) : null}
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-white/55">3. 基线 MiningPreset（旧挖矿工艺）</span>
            <select
              className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
              value={presetKey}
              onChange={(e) => setPresetKey(e.target.value)}
            >
              <option value="">请选择模板</option>
              {presets.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name} ({p.key}){!String(p.prompt || '').trim() ? ' · prompt 空' : ''}
                </option>
              ))}
            </select>
            {selectedPreset ? (
              <div className="text-[10px] text-white/45">
                prompt：{String(selectedPreset.prompt || '').trim() ? '已配置' : '未配置（无法反推）'}
              </div>
            ) : null}
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-white/55">4. 反推工艺（仅已发布）</span>
            <select
              className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
              value={refinementProfileKey}
              disabled={profilesLoading || publishedRefinementProfiles.length === 0}
              onChange={(e) => setRefinementProfileKey(e.target.value)}
            >
              {publishedRefinementProfiles.length === 0 ? (
                <option value="">{profilesLoading ? '加载中…' : '无已发布工艺'}</option>
              ) : (
                publishedRefinementProfiles.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name} ({p.key}) · v{p.version}
                  </option>
                ))
              )}
            </select>
          </label>

          {inputIssues.length > 0 ? (
            <ul className="list-inside list-disc rounded-md border border-amber-500/25 bg-amber-950/20 px-2 py-2 text-[11px] text-amber-100/90">
              {inputIssues.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : (
            <div className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-2 text-[11px] text-white/60">
              <div className="font-semibold text-white/75">执行前摘要</div>
              <div className="mt-1">
                基线工艺：<span className="font-mono text-white/85">{presetKey}</span>
              </div>
              <div>
                熔炼结果：<span className="font-mono text-white/85">{smeltEntryId || '—'}</span>
                {selectedSmeltEntry ? <span className="text-white/45"> · {selectedSmeltEntry.createdAt.slice(0, 19)}</span> : null}
              </div>
              <div>
                反推工艺：<span className="font-mono text-white/85">{refinementProfileKey}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={!canRun}
            onClick={() => void onRunRefinement()}
            className={[
              'w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition',
              !canRun
                ? 'cursor-not-allowed border border-white/10 bg-white/5 text-white/35'
                : 'border border-lime-400/40 bg-lime-500/25 text-lime-50 hover:bg-lime-500/35',
            ].join(' ')}
          >
            {refinementBusy ? '反推中…' : '生成候选挖矿 Prompt'}
          </button>
          {refinementErr ? (
            <div className="rounded-md border border-red-400/30 bg-red-950/25 px-2 py-2 text-[11px] text-red-100">
              {refinementErr}
            </div>
          ) : null}
        </div>

        <div className="space-y-4 rounded-xl border border-white/10 bg-black/25 p-4">
          <div className="text-sm font-semibold text-white/90">结果区</div>
          {!refinementResult ? (
            <div className="text-sm text-white/45">执行反推后在此展示 refinement 与候选正文。</div>
          ) : (
            <div className="space-y-3 text-[11px] text-white/70">
              <div className="text-[10px] text-white/50">{refinementResult.message}</div>
              {refinementResult.sourceMiningPresetKey ? (
                <div className="text-[10px] text-white/48">
                  基线 preset：<span className="font-mono text-lime-200/85">{refinementResult.sourceMiningPresetKey}</span>
                </div>
              ) : null}

              {refinementResult.promptDeltaSummary ? (
                <div className="rounded-md border border-lime-500/20 bg-black/30 px-2 py-1.5">
                  <div className="font-semibold text-lime-100/90">相对旧版 Prompt 的改动摘要</div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>
                      新增维度{' '}
                      <span className="tabular-nums text-white">
                        {refinementResult.promptDeltaSummary.addedDimensions.length}
                      </span>
                    </span>
                    <span>
                      加强角度{' '}
                      <span className="tabular-nums text-white">
                        {refinementResult.promptDeltaSummary.strengthenedAngles.length}
                      </span>
                    </span>
                    <span>
                      删除问题{' '}
                      <span className="tabular-nums text-white">
                        {refinementResult.promptDeltaSummary.removedQuestions.length}
                      </span>
                    </span>
                    <span>
                      保留核心问题{' '}
                      <span className="tabular-nums text-white">
                        {refinementResult.promptDeltaSummary.keptCoreQuestions.length}
                      </span>
                    </span>
                  </div>
                  {refinementResult.promptDeltaSummary.whyThisMutation ? (
                    <p className="mt-1 text-[10px] leading-relaxed text-white/65">
                      {refinementResult.promptDeltaSummary.whyThisMutation}
                    </p>
                  ) : null}
                  <details className="mt-1.5">
                    <summary className="cursor-pointer text-[10px] text-lime-200/90">展开完整 promptDeltaSummary</summary>
                    <pre className="mt-1 max-h-36 overflow-y-auto whitespace-pre-wrap rounded border border-white/10 bg-black/40 p-2 font-mono text-[9px] text-white/80">
                      {JSON.stringify(refinementResult.promptDeltaSummary, null, 2)}
                    </pre>
                  </details>
                </div>
              ) : (
                <div className="text-[10px] text-white/40">本轮未返回 promptDeltaSummary（可选）。</div>
              )}

              <div>
                <div className="mb-0.5 text-[10px] font-semibold text-white/55">反推说明（refinementMarkdown）</div>
                <div className="mb-1 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRefinementMdView('render')}
                    className={[
                      'rounded px-2 py-0.5 text-[10px] font-semibold',
                      refinementMdView === 'render' ? 'bg-lime-500/25 text-lime-100' : 'border border-white/15 text-white/60',
                    ].join(' ')}
                  >
                    渲染
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefinementMdView('raw')}
                    className={[
                      'rounded px-2 py-0.5 text-[10px] font-semibold',
                      refinementMdView === 'raw' ? 'bg-lime-500/25 text-lime-100' : 'border border-white/15 text-white/60',
                    ].join(' ')}
                  >
                    Raw
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto rounded border border-white/10 bg-black/35 p-2">
                  <ResearchRunContentPanel view={refinementMdView} markdown={refinementResult.refinementMarkdown} />
                </div>
              </div>

              <details className="rounded border border-white/10 bg-black/30 px-2 py-1.5">
                <summary className="cursor-pointer text-[10px] text-lime-200/90">候选挖矿 Prompt（Markdown）</summary>
                <div className="mb-1 mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCandidateMdView('render')}
                    className={[
                      'rounded px-2 py-0.5 text-[10px]',
                      candidateMdView === 'render' ? 'bg-lime-500/20 text-lime-100' : 'border border-white/15 text-white/55',
                    ].join(' ')}
                  >
                    渲染
                  </button>
                  <button
                    type="button"
                    onClick={() => setCandidateMdView('raw')}
                    className={[
                      'rounded px-2 py-0.5 text-[10px]',
                      candidateMdView === 'raw' ? 'bg-lime-500/20 text-lime-100' : 'border border-white/15 text-white/55',
                    ].join(' ')}
                  >
                    Raw
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto">
                  <ResearchRunContentPanel
                    view={candidateMdView}
                    markdown={refinementResult.candidateMiningPromptMarkdown}
                  />
                </div>
              </details>

              <div className="border-t border-white/10 pt-2">
                <button
                  type="button"
                  disabled={saveBusy}
                  onClick={() => void onSaveCandidate()}
                  className="w-full rounded-md border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
                >
                  {saveBusy ? '保存中…' : '保存为候选挖矿 Prompt'}
                </button>
              </div>

              {linkedCandidate ? (
                <div className="space-y-2 rounded-md border border-white/10 bg-black/30 p-2 text-[10px] text-white/75">
                  <div className="font-semibold text-white/55">候选治理</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-lime-200/90">{linkedCandidate.key}</span>
                    <span className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] uppercase">
                      {linkedCandidate.status}
                    </span>
                  </div>
                  {linkedCandidate.latestBenchmarkSummary ? (
                    <div className="text-white/55">
                      benchmark：{linkedCandidate.latestBenchmarkSummary.recommendation || '—'} · 样本{' '}
                      {linkedCandidate.latestBenchmarkSummary.passedSampleCount}/{linkedCandidate.latestBenchmarkSummary.sampleCount}
                    </div>
                  ) : (
                    <div className="text-amber-200/80">尚未运行 benchmark。</div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      className="min-w-[10rem] flex-1 rounded border border-white/15 bg-black/40 px-2 py-1 text-[10px] text-white"
                      value={benchmarkSetKey}
                      onChange={(e) => setBenchmarkSetKey(e.target.value)}
                      disabled={publishedBenchmarkSets.length === 0 || benchmarkBusy}
                    >
                      {publishedBenchmarkSets.length === 0 ? (
                        <option value="">无已发布基准</option>
                      ) : (
                        publishedBenchmarkSets.map((b) => (
                          <option key={b.key} value={b.key}>
                            {b.name}
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={benchmarkBusy || !benchmarkSetKey || linkedCandidate.status === 'archived'}
                      onClick={() => void onBenchmark()}
                      className="rounded border border-cyan-400/35 bg-cyan-500/15 px-2 py-1 text-[10px] text-cyan-50 hover:bg-cyan-500/25 disabled:opacity-40"
                    >
                      {benchmarkBusy ? '运行中…' : '运行 Benchmark'}
                    </button>
                  </div>
                  {lastRun && lastRun.candidateKey === linkedCandidate.key ? (
                    <details className="rounded border border-white/10 bg-black/25 px-2 py-1">
                      <summary className="cursor-pointer text-[10px] text-cyan-200/90">本次 benchmark 摘要</summary>
                      <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-[9px] text-white/75">
                        {lastRun.summaryMarkdown}
                      </pre>
                    </details>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {linkedCandidate.status === 'draft' ? (
                      <button
                        type="button"
                        disabled={gateBusy}
                        onClick={() => {
                          setGateBusy(true)
                          void (async () => {
                            const r = await markMiningPromptCandidateAsCandidate(linkedCandidate.key)
                            setGateBusy(false)
                            if (!r.ok) {
                              window.alert(r.error.message)
                              return
                            }
                            setLinkedCandidate(r.data.candidate)
                          })()
                        }}
                        className="rounded border border-sky-400/30 bg-sky-500/15 px-2 py-1 text-[10px] text-sky-100 hover:bg-sky-500/25 disabled:opacity-40"
                      >
                        标记为 candidate
                      </button>
                    ) : null}
                    {linkedCandidate.status === 'candidate' ? (
                      <button
                        type="button"
                        disabled={gateBusy}
                        onClick={() => {
                          const sum = linkedCandidate.latestBenchmarkSummary
                          const warn =
                            !linkedCandidate.latestBenchmarkRunId || (sum && sum.recommendation !== 'publishable')
                          if (warn) {
                            const ok = window.confirm(
                              '尚未跑 benchmark 或最新推荐不是 publishable。仍要发布为已发布候选资产吗？（不会改写 MiningPreset）',
                            )
                            if (!ok) return
                          }
                          setGateBusy(true)
                          void (async () => {
                            const r = await publishMiningPromptCandidate(linkedCandidate.key)
                            setGateBusy(false)
                            if (!r.ok) {
                              window.alert(r.error.message)
                              return
                            }
                            setLinkedCandidate(r.data.candidate)
                          })()
                        }}
                        className="rounded border border-emerald-400/30 bg-emerald-500/15 px-2 py-1 text-[10px] text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-40"
                      >
                        发布
                      </button>
                    ) : null}
                    {linkedCandidate.status === 'published' ? (
                      <button
                        type="button"
                        disabled={presetDraftBusy}
                        onClick={() => {
                          setPresetDraftBusy(true)
                          void (async () => {
                            const r = await createMiningPresetDraftFromCandidate(linkedCandidate.key)
                            setPresetDraftBusy(false)
                            if (!r.ok) {
                              window.alert(`生成失败：${r.error.code}: ${r.error.message}`)
                              return
                            }
                            window.alert(
                              `${r.data.message}\n新草案 key：${r.data.createdMiningPreset.key}（请到挖矿模板库审阅）`,
                            )
                          })()
                        }}
                        className="rounded border border-amber-400/35 bg-amber-500/15 px-2 py-1 text-[10px] text-amber-50 hover:bg-amber-500/25 disabled:opacity-40"
                      >
                        {presetDraftBusy ? '生成中…' : '生成 MiningPreset 草案'}
                      </button>
                    ) : null}
                    {props.onOpenMiningPromptCandidates ? (
                      <button
                        type="button"
                        onClick={() => props.onOpenMiningPromptCandidates?.()}
                        className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10"
                      >
                        打开候选管理页
                      </button>
                    ) : null}
                    {props.onOpenEvaluationBenchmarkSets ? (
                      <button
                        type="button"
                        onClick={() => props.onOpenEvaluationBenchmarkSets?.()}
                        className="rounded border border-white/15 bg-white/5 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10"
                      >
                        评测基准
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
