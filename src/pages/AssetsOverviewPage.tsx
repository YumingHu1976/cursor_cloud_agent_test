import { useCallback, useEffect, useMemo, useState } from 'react'
import { AssetRelationshipChains } from '../components/AssetRelationshipChains'
import type { TopNavItemId } from '../components/TopNav'
import { ASSET_REGISTRY } from '../lib/assetRegistry'
import {
  INSTANCE_CATALOG_IDS,
  buildRawMineArchiveCandidateCounts,
  mapMiningPresetsToInstanceRows,
  mapRawMineArchivesToInstanceRows,
  readAssetInstanceRows,
  wireHintLabel,
  type InstanceCatalogId,
} from '../lib/readAssetInstances'
import {
  formatCountForEntry,
  summarizeRegistryCounts,
} from '../lib/readAssetOverviewCounts'
import {
  listContentDimensionSchemas,
  listCorpusSources,
  listEvaluationBenchmarkSets,
  listMiningPromptCandidates,
  listMiningPromptRefinementProfiles,
  listJobs,
  listMiningPresets,
  listRawMineArchives,
  listSmeltPromptProfiles,
} from '../services/research/client'
import type { MiningPreset, ResearchJob } from '../services/research/client'

function tierBadgeClass(tier: string) {
  if (tier === 'formal') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
  if (tier === 'draft') return 'border-amber-500/30 bg-amber-500/10 text-amber-100'
  if (tier === 'external') return 'border-violet-500/30 bg-violet-500/10 text-violet-100'
  return 'border-sky-500/30 bg-sky-500/10 text-sky-100'
}

function isInstanceCatalogId(id: string): id is InstanceCatalogId {
  return (INSTANCE_CATALOG_IDS as readonly string[]).includes(id)
}

function wireBadgeClass(w: string) {
  if (w === 'ok') return 'border-emerald-500/30 text-emerald-100/90'
  if (w === 'orphan') return 'border-rose-500/35 text-rose-100/90'
  if (w === 'half-wired') return 'border-amber-500/35 text-amber-100/90'
  return 'border-white/20 text-white/70'
}

function pickLatestRunJob(jobs: ResearchJob[]): ResearchJob | null {
  let best: ResearchJob | null = null
  for (const j of jobs) {
    const t = j.lastRunAt
    if (!t || !String(t).trim()) continue
    if (!best || String(t) > String(best.lastRunAt || '')) best = j
  }
  return best
}

export function AssetsOverviewPage(props: {
  onBackToForge: () => void
  onNavigate: (id: TopNavItemId) => void
}) {
  const [tick, setTick] = useState(0)
  const [researchJobs, setResearchJobs] = useState<ResearchJob[] | null>(null)
  const [researchErr, setResearchErr] = useState(false)
  const [miningPresets, setMiningPresets] = useState<MiningPreset[] | null>(null)
  const [miningPresetErr, setMiningPresetErr] = useState(false)
  const [rawMineArchives, setRawMineArchives] = useState<
    Array<{
      id: string
      title: string
      presetKey: string
      jobId: string
      runId: string
      status: string
      createdAt: string
      updatedAt: string
    }> | null
  >(null)
  const [rawMineErr, setRawMineErr] = useState(false)
  const [smeltProfileN, setSmeltProfileN] = useState<number | null>(null)
  const [smeltProfileErr, setSmeltProfileErr] = useState(false)
  const [cdsSchemaN, setCdsSchemaN] = useState<number | null>(null)
  const [cdsSchemaErr, setCdsSchemaErr] = useState(false)
  const [refinementProfileN, setRefinementProfileN] = useState<number | null>(null)
  const [refinementProfileErr, setRefinementProfileErr] = useState(false)
  const [miningPromptCandidateN, setMiningPromptCandidateN] = useState<number | null>(null)
  const [miningPromptCandidateErr, setMiningPromptCandidateErr] = useState(false)
  const [evalBenchmarkN, setEvalBenchmarkN] = useState<number | null>(null)
  const [evalBenchmarkErr, setEvalBenchmarkErr] = useState(false)
  const [corpusSourceN, setCorpusSourceN] = useState<number | null>(null)
  const [corpusSourceErr, setCorpusSourceErr] = useState(false)
  const [expandedInstance, setExpandedInstance] = useState<InstanceCatalogId | null>(null)

  const refreshLocal = useCallback(() => {
    setTick((x) => x + 1)
  }, [])

  useEffect(() => {
    refreshLocal()
  }, [refreshLocal])

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshLocal()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [refreshLocal])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [r, m, raw, smelt, cds, ref, mpc, ebs, corp] = await Promise.all([
        listJobs(),
        listMiningPresets(),
        listRawMineArchives(),
        listSmeltPromptProfiles(),
        listContentDimensionSchemas(),
        listMiningPromptRefinementProfiles(),
        listMiningPromptCandidates(),
        listEvaluationBenchmarkSets(),
        listCorpusSources(),
      ])
      if (cancelled) return
      if (r.ok) {
        setResearchJobs(r.data.items)
        setResearchErr(false)
      } else {
        setResearchJobs(null)
        setResearchErr(true)
      }
      if (m.ok) {
        setMiningPresets(m.data.items)
        setMiningPresetErr(false)
      } else {
        setMiningPresets(null)
        setMiningPresetErr(true)
      }
      if (raw.ok) {
        setRawMineArchives(raw.data.items || [])
        setRawMineErr(false)
      } else {
        setRawMineArchives(null)
        setRawMineErr(true)
      }
      if (smelt.ok) {
        setSmeltProfileN((smelt.data.items || []).length)
        setSmeltProfileErr(false)
      } else {
        setSmeltProfileN(null)
        setSmeltProfileErr(true)
      }
      if (cds.ok) {
        setCdsSchemaN((cds.data.items || []).length)
        setCdsSchemaErr(false)
      } else {
        setCdsSchemaN(null)
        setCdsSchemaErr(true)
      }
      if (ref.ok) {
        setRefinementProfileN((ref.data.items || []).length)
        setRefinementProfileErr(false)
      } else {
        setRefinementProfileN(null)
        setRefinementProfileErr(true)
      }
      if (mpc.ok) {
        setMiningPromptCandidateN((mpc.data.items || []).length)
        setMiningPromptCandidateErr(false)
      } else {
        setMiningPromptCandidateN(null)
        setMiningPromptCandidateErr(true)
      }
      if (ebs.ok) {
        setEvalBenchmarkN((ebs.data.items || []).length)
        setEvalBenchmarkErr(false)
      } else {
        setEvalBenchmarkN(null)
        setEvalBenchmarkErr(true)
      }
      if (corp.ok) {
        setCorpusSourceN((corp.data.items || []).length)
        setCorpusSourceErr(false)
      } else {
        setCorpusSourceN(null)
        setCorpusSourceErr(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [tick])

  const researchN = researchJobs?.length ?? null
  const miningPresetN = miningPresets?.length ?? null
  const rawMineN = rawMineArchives?.length ?? null

  const researchLatest = useMemo(() => {
    if (!researchJobs || researchJobs.length === 0) return null
    return pickLatestRunJob(researchJobs)
  }, [researchJobs])

  const rawMineLinkCounts = useMemo(() => buildRawMineArchiveCandidateCounts(), [tick])

  const instanceRows = useMemo(() => {
    if (!expandedInstance) return []
    if (expandedInstance === 'mining_preset') {
      return mapMiningPresetsToInstanceRows(miningPresets || [])
    }
    if (expandedInstance === 'raw_mine_archive') {
      return mapRawMineArchivesToInstanceRows(rawMineArchives || [], rawMineLinkCounts)
    }
    return readAssetInstanceRows(expandedInstance)
  }, [expandedInstance, tick, miningPresets, rawMineArchives, rawMineLinkCounts])

  const rows = useMemo(() => {
    return ASSET_REGISTRY.map((e) => {
      let count = formatCountForEntry(e)
      if (e.id === 'research_job') {
        if (researchErr) count = '（未能拉取）'
        else if (researchN == null) count = '加载中…'
        else count = String(researchN)
      }
      if (e.id === 'mining_preset') {
        if (miningPresetErr) count = '（未能拉取）'
        else if (miningPresetN == null) count = '加载中…'
        else count = String(miningPresetN)
      }
      if (e.id === 'raw_mine_archive') {
        if (rawMineErr) count = '（未能拉取）'
        else if (rawMineN == null) count = '加载中…'
        else count = String(rawMineN)
      }
      if (e.id === 'smelt_prompt_profile') {
        if (smeltProfileErr) count = '（未能拉取）'
        else if (smeltProfileN == null) count = '加载中…'
        else count = String(smeltProfileN)
      }
      if (e.id === 'content_dimension_schema') {
        if (cdsSchemaErr) count = '（未能拉取）'
        else if (cdsSchemaN == null) count = '加载中…'
        else count = String(cdsSchemaN)
      }
      if (e.id === 'mining_prompt_refinement_profile') {
        if (refinementProfileErr) count = '（未能拉取）'
        else if (refinementProfileN == null) count = '加载中…'
        else count = String(refinementProfileN)
      }
      if (e.id === 'mining_prompt_candidate') {
        if (miningPromptCandidateErr) count = '（未能拉取）'
        else if (miningPromptCandidateN == null) count = '加载中…'
        else count = String(miningPromptCandidateN)
      }
      if (e.id === 'evaluation_benchmark_set') {
        if (evalBenchmarkErr) count = '（未能拉取）'
        else if (evalBenchmarkN == null) count = '加载中…'
        else count = String(evalBenchmarkN)
      }
      if (e.id === 'corpus_source') {
        if (corpusSourceErr) count = '（未能拉取）'
        else if (corpusSourceN == null) count = '加载中…'
        else count = String(corpusSourceN)
      }
      return { entry: e, count }
    })
  }, [
    tick,
    researchN,
    researchErr,
    miningPresetN,
    miningPresetErr,
    rawMineN,
    rawMineErr,
    smeltProfileN,
    smeltProfileErr,
    cdsSchemaN,
    cdsSchemaErr,
    refinementProfileN,
    refinementProfileErr,
    miningPromptCandidateN,
    miningPromptCandidateErr,
    evalBenchmarkN,
    evalBenchmarkErr,
    corpusSourceN,
    corpusSourceErr,
  ])

  const summary = useMemo(() => summarizeRegistryCounts(ASSET_REGISTRY), [tick])

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">系统沉淀资产总览</div>
          <div className="mt-1 text-sm text-white/60">
            基于当前浏览器 localStorage 与（可选）研究任务接口的只读盘点；点击「进入」跳转到对应功能页。研究侧已形成
            <strong className="text-white/75"> 受控自进化工作流 </strong>
            （工艺与数据来源资产化、显式熔炼/反推/候选治理），
            <strong className="text-white/75"> 非全自动替换 MiningPreset </strong>。完整口径与操作步骤见仓库{' '}
            <code className="rounded bg-black/40 px-1 font-mono text-xs text-teal-100/90">
              docs/story-forge-evolution-workflow.md
            </code>
            。
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={refreshLocal}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
          >
            刷新统计
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-cyan-500/25 bg-gradient-to-br from-cyan-500/[0.12] via-black/20 to-black/40 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-cyan-50">研究主链路（推荐）</div>
            <p className="mt-1 text-xs leading-relaxed text-white/55">
              主链路（逻辑顺序）：
              <span className="text-teal-200/90"> CorpusSource</span>（语料来源，可选）→
              <span className="text-cyan-200/90"> MiningPreset</span>（挖矿工艺）→
              <span className="text-cyan-200/90"> 定时研究</span>
              （远端原矿 ± 语料检索勾选，显式；合计 ≤20 条）→
              <span className="text-cyan-200/90"> SmeltPromptProfile</span>（熔炼工艺）+
              <span className="text-cyan-200/90"> ContentDimensionSchema</span>（内容维度）→
              <span className="text-cyan-200/90"> 熔炼草案</span> →
              <span className="text-white/60"> MiningPromptRefinementProfile</span>（反推）→
              <span className="text-white/60"> MiningPromptCandidate</span> →
              <span className="text-white/60"> EvaluationBenchmarkSet</span>（评测）→
              <span className="text-white/60"> 已发布候选 → MiningPreset 草案（新 key，人工启用）</span>。
              各步多为页面按钮触发，不会自动替换当前 MiningPreset。详情见{' '}
              <code className="rounded bg-black/35 px-1 font-mono text-[10px] text-teal-100/85">
                docs/story-forge-evolution-workflow.md
              </code>
              。点击下方卡片进入各页。
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-white/50">
              「定时研究」页会根据当前链路进度给出<strong className="text-white/70">下一步建议</strong>
              ，便于你顺着显式按钮继续；建议与跳转不会自动替换现有 MiningPreset。
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <button
            type="button"
            onClick={() => props.onNavigate('miningPresets')}
            className="rounded-lg border border-white/10 bg-black/30 p-3 text-left transition hover:border-cyan-400/30 hover:bg-black/45"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white/90">
                1
              </span>
              <div className="min-w-0 text-sm font-semibold text-white/90">挖矿模板库</div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-white/50">配置「怎么挖」：MiningPreset 真源</p>
          </button>
          <button
            type="button"
            onClick={() => props.onNavigate('research')}
            className="rounded-lg border border-cyan-400/40 bg-cyan-500/15 p-3 text-left ring-1 ring-cyan-400/25 transition hover:bg-cyan-500/25"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-cyan-500/30 text-xs font-semibold text-cyan-50">
                2
              </span>
              <div className="min-w-0 text-sm font-semibold text-cyan-50">定时研究</div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-cyan-100/70">
              主实验：任务 / runs / 远端原矿与可选 CorpusSource 语料；熔炼为显式多步（选原矿 → 选已发布熔炼工艺与内容维度 →
              熔矿 / 生成草案）；后续反推、候选与 benchmark 均为人工门控
            </p>
          </button>
          <button
            type="button"
            onClick={() => props.onNavigate('smeltPromptProfiles')}
            className="rounded-lg border border-white/10 bg-black/30 p-3 text-left transition hover:border-cyan-400/30 hover:bg-black/45"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white/90">
                3
              </span>
              <div className="min-w-0 text-sm font-semibold text-white/90">熔炼 Prompt</div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-white/50">
              SmeltPromptProfile：规定原矿→熔炼草案的分析层级、输出结构与禁区；在定时研究中选用
            </p>
          </button>
          <button
            type="button"
            onClick={() => props.onNavigate('rawMineArchives')}
            className="rounded-lg border border-white/10 bg-black/30 p-3 text-left transition hover:border-cyan-400/30 hover:bg-black/45"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white/90">
                4
              </span>
              <div className="min-w-0 text-sm font-semibold text-white/90">原矿档案库</div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-white/50">查看已归档原矿与深读</p>
          </button>
          <button
            type="button"
            onClick={() => props.onNavigate('researchTopicCandidates')}
            className="rounded-lg border border-white/10 bg-black/30 p-3 text-left transition hover:border-cyan-400/30 hover:bg-black/45"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white/90">
                5
              </span>
              <div className="min-w-0 text-sm font-semibold text-white/90">研究选题候选</div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-white/50">把原矿 / run 沉淀为候选资产</p>
          </button>
        </div>
        <div className="mt-3 rounded-lg border border-teal-500/25 bg-teal-950/20 px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] leading-relaxed text-teal-100/85">
              <span className="font-semibold text-teal-50/95">CorpusSource（语料来源）</span>：声明原矿从哪个
              <strong className="text-white/80"> 服务端本地目录 </strong>
              按 glob 读取；不等于 prompt、不等于熔炼结果。定时研究页可显式检索后勾选进入熔矿。
            </p>
            <button
              type="button"
              onClick={() => props.onNavigate('corpusSources')}
              className="shrink-0 rounded-md border border-teal-400/35 bg-teal-500/15 px-2.5 py-1 text-[11px] font-semibold text-teal-50 hover:bg-teal-500/25"
            >
              管理语料来源
            </button>
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <SummaryCard label="正式资产条数（合计）" value={String(summary.formalRecords)} hint="各数组型条数之和" />
        <SummaryCard label="草案资产条数（合计）" value={String(summary.draftRecords)} />
        <SummaryCard label="页面态（已活跃项）" value={String(summary.ephemeralActive)} hint="粗粒度：非空/已选等" />
        <SummaryCard label="闭环「是」的类别数" value={String(summary.closureFull)} hint="注册表内标注" />
        <SummaryCard label="外部真源类别" value={String(summary.externalTypes)} hint="如定时研究" />
      </section>

      <AssetRelationshipChains />

      <section className="overflow-x-auto rounded-xl border border-white/10 bg-white/[0.03]">
        <table className="min-w-[1180px] w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-white/10 text-xs text-white/55">
              <th className="px-3 py-3 font-medium">资产类别</th>
              <th className="px-3 py-3 font-medium">资产名称</th>
              <th className="px-3 py-3 font-medium">状态</th>
              <th className="px-3 py-3 font-medium">数量</th>
              <th className="px-3 py-3 font-medium">存储位置</th>
              <th className="px-3 py-3 font-medium">入口页面</th>
              <th className="px-3 py-3 font-medium">当前用途</th>
              <th className="px-3 py-3 font-medium">闭环</th>
              <th className="px-3 py-3 font-medium">实例</th>
              <th className="px-3 py-3 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ entry: e, count }) => {
              const canInstance = isInstanceCatalogId(e.id)
              const open = expandedInstance === e.id
              return (
                <tr key={e.id} className="border-b border-white/5 align-top text-white/85">
                  <td className="px-3 py-3 text-xs text-white/70">{e.category}</td>
                  <td className="px-3 py-3 font-mono text-xs text-white">{e.name}</td>
                  <td className="px-3 py-3">
                    <span
                      className={[
                        'inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium',
                        tierBadgeClass(e.tier),
                      ].join(' ')}
                    >
                      {e.tierLabel}
                    </span>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs">{count}</td>
                  <td className="px-3 py-3 max-w-[220px] break-all font-mono text-[11px] text-white/65">
                    {e.storageLocation}
                  </td>
                  <td className="px-3 py-3 text-xs">{e.entryLabel}</td>
                  <td className="px-3 py-3 max-w-xs text-xs text-white/60">{e.purpose}</td>
                  <td className="px-3 py-3 text-xs">{e.closure}</td>
                  <td className="px-3 py-3">
                    {canInstance ? (
                      <button
                        type="button"
                        onClick={() => setExpandedInstance((prev) => (prev === e.id ? null : (e.id as InstanceCatalogId)))}
                        className={[
                          'rounded-md border px-2.5 py-1 text-xs',
                          open
                            ? 'border-cyan-400/40 bg-cyan-500/20 text-cyan-50'
                            : 'border-white/15 bg-white/5 text-white/80 hover:bg-white/10',
                        ].join(' ')}
                      >
                        {open ? '收起明细' : '实例明细'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-white/35">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => props.onNavigate(e.navTarget)}
                      className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-xs text-white hover:bg-white/15"
                    >
                      进入
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <ResearchRuntimeStrip
        jobs={researchJobs}
        error={researchErr}
        latestJob={researchLatest}
        onOpenResearch={() => props.onNavigate('research')}
      />

      {expandedInstance ? (
        <section className="rounded-xl border border-cyan-500/20 bg-black/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-white">
              实例明细：<span className="font-mono text-cyan-100/90">{expandedInstance}</span>
            </div>
            <button
              type="button"
              onClick={() => setExpandedInstance(null)}
              className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/70 hover:bg-white/10"
            >
              收起
            </button>
          </div>
          {instanceRows.length === 0 ? (
            <div className="mt-3 text-sm text-white/50">当前类型下无实例（或 localStorage 不可读）。</div>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-[960px] w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-white/50">
                    <th className="py-2 pr-3">id</th>
                    <th className="py-2 pr-3">label</th>
                    <th className="py-2 pr-3">created_at</th>
                    <th className="py-2 pr-3">updated_at</th>
                    <th className="py-2 pr-3">storageKey</th>
                    <th className="py-2 pr-3">relations</th>
                    <th className="py-2 pr-3">wire</th>
                    <th className="py-2 pr-3">notes</th>
                  </tr>
                </thead>
                <tbody>
                  {instanceRows.map((r, idx) => (
                    <tr key={`${expandedInstance}-${idx}-${r.id}`} className="border-b border-white/5 align-top text-white/80">
                      <td className="py-2 pr-3 font-mono text-[10px]">{r.id}</td>
                      <td className="py-2 pr-3 max-w-[140px] break-words">{r.label}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-white/55">{r.created_at}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-white/55">{r.updated_at}</td>
                      <td className="py-2 pr-3 font-mono text-[10px] text-white/50">{r.storageKey}</td>
                      <td className="py-2 pr-3 max-w-xs text-white/65">{r.relations}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={[
                            'inline-block rounded border px-1.5 py-0.5 font-mono text-[10px]',
                            wireBadgeClass(r.wire),
                          ].join(' ')}
                        >
                          {wireHintLabel(r.wire)}
                        </span>
                      </td>
                      <td className="py-2 pr-3 max-w-sm text-white/50">{r.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <section className="rounded-lg border border-white/10 bg-black/20 p-4 text-xs text-white/55">
        <div className="font-semibold text-white/70">图例</div>
        <ul className="mt-2 list-inside list-disc space-y-1">
          <li>
            <strong className="text-white/80">正式</strong>：数组型持久化资产（条数 = 数组长度）。
          </li>
          <li>
            <strong className="text-white/80">草案</strong>：候选层；可在单维提炼台对规则/模板候选<strong>显式升格</strong>为正式资产；定时研究 run
            仅<strong>手动写入</strong>候选（不自动）。
          </li>
          <li>
            <strong className="text-white/80">页面态</strong>：对象或字符串缓存；展示为「已设置 / 未设置」或「已存在 /
            空」等。
          </li>
          <li>
            <strong className="text-white/80">执行器（调试）</strong>：OpenClaw 仅负责执行与调试读取；任务/调度/原矿真源在 story-forge-lab。
          </li>
        </ul>
      </section>
    </div>
  )
}

function ResearchRuntimeStrip(props: {
  jobs: ResearchJob[] | null
  error: boolean
  latestJob: ResearchJob | null
  onOpenResearch: () => void
}) {
  const loading = props.jobs === null && !props.error
  const n = props.jobs?.length
  const lastAt = props.latestJob?.lastRunAt
  const lastStatus = props.latestJob?.lastRunStatus
  const lastName = props.latestJob?.name

  return (
    <section className="rounded-xl border border-violet-500/25 bg-violet-500/[0.06] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-white">定时研究 · 运行态（OpenClaw 真源）</div>
          <div className="mt-1 text-xs text-white/55">
            数据来自 <code className="rounded bg-black/35 px-1">GET /api/research/jobs</code>；不写入本地 storyforge.* 键。
          </div>
        </div>
        <button
          type="button"
          onClick={props.onOpenResearch}
          className="rounded-md border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/15"
        >
          进入定时研究
        </button>
      </div>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        <div>
          <dt className="text-white/45">jobs 数量</dt>
          <dd className="mt-0.5 font-mono text-white">
            {loading ? '加载中…' : props.error ? '未知' : String(n ?? 0)}
          </dd>
        </div>
        <div>
          <dt className="text-white/45">最近 run 时间（按 lastRunAt 最大）</dt>
          <dd className="mt-0.5 font-mono text-white/85">
            {loading
              ? '加载中…'
              : props.error
                ? '未知'
                : n === 0
                  ? '—'
                  : lastAt
                    ? String(lastAt)
                    : '未知（接口未返回可用的 lastRunAt）'}
          </dd>
        </div>
        <div>
          <dt className="text-white/45">最近 run 状态（同上 job）</dt>
          <dd className="mt-0.5 font-mono text-white/85">
            {loading ? '加载中…' : props.error ? '未知' : !props.latestJob ? '—' : lastStatus ? String(lastStatus) : '未知（空字符串）'}
          </dd>
        </div>
        <div>
          <dt className="text-white/45">对应 job 名称</dt>
          <dd className="mt-0.5 text-white/85">{loading ? '加载中…' : props.error ? '未知' : lastName || '—'}</dd>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <dt className="text-white/45">OpenClaw 是否会自动写入本地候选</dt>
          <dd className="mt-0.5 font-semibold text-emerald-100/90">
            否。运行态仅展示；写入候选须在「定时研究」页对单次 run 手动点生成（不自动回流）。
          </dd>
        </div>
      </dl>
    </section>
  )
}

function SummaryCard(props: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-4">
      <div className="text-[11px] font-medium text-white/50">{props.label}</div>
      <div className="mt-2 text-2xl font-semibold text-white">{props.value}</div>
      {props.hint ? <div className="mt-1 text-[10px] text-white/40">{props.hint}</div> : null}
    </div>
  )
}
