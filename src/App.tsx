import { useEffect, useMemo, useState } from 'react'
import { ForgeWorkbench } from './pages/ForgeWorkbench'
import { AssetsOverviewPage } from './pages/AssetsOverviewPage'
import { TopNav, type NavGroupConfig, type TopNavItem, type TopNavItemId } from './components/TopNav'
import { AgentProfilesPage } from './pages/AgentProfilesPage'
import { PromptTemplatesPage } from './pages/PromptTemplatesPage'
import { ForgeRulesPage } from './pages/ForgeRulesPage'
import { DecomposerPage } from './pages/DecomposerPage'
import { LlmPlaygroundPage } from './pages/LlmPlaygroundPage'
import { PromptArchivesPage } from './pages/PromptArchivesPage'
import { PromptArchiveDetailPage } from './pages/PromptArchiveDetailPage'
import { DimensionRefinementPage } from './pages/DimensionRefinementPage'
import { MiningTasksPage } from './pages/MiningTasksPage'
import { MiningPresetsPage } from './pages/MiningPresetsPage'
import { SmeltPromptProfilesPage } from './pages/SmeltPromptProfilesPage'
import { ContentDimensionSchemasPage } from './pages/ContentDimensionSchemasPage'
import { MiningPromptRefinementProfilesPage } from './pages/MiningPromptRefinementProfilesPage'
import { MiningPromptRefinementConsolePage } from './pages/MiningPromptRefinementConsolePage'
import { MiningPromptCandidatesPage } from './pages/MiningPromptCandidatesPage'
import { EvaluationBenchmarkSetsPage } from './pages/EvaluationBenchmarkSetsPage'
import { CorpusSourcesPage } from './pages/CorpusSourcesPage'
import {
  isRawMineArchivesPath,
  parseRawMineArchiveIdFromPathname,
  RAW_MINE_ARCHIVES_LIST_PATH,
  rawMineArchiveDetailPath,
} from './lib/rawMineArchiveUrl'
import { RawMineArchiveDetailPage } from './pages/RawMineArchiveDetailPage'
import { RawMineArchivesPage } from './pages/RawMineArchivesPage'
import {
  parseResearchRunDetailFromPathname,
  researchRunDetailPath,
  ResearchRunDetailPage,
} from './pages/ResearchRunDetailPage'
import { MINING_PRESET_OPEN_KEY, readMiningPresetKeyFromUrlSearch } from './lib/miningPresetDeepLink'
import { ResearchJobsPage } from './pages/ResearchJobsPage'
import { ResearchTopicCandidatesPage } from './pages/ResearchTopicCandidatesPage'
import { TextToImageAutoGeneratePage } from './pages/TextToImageAutoGeneratePage'
import { TextToImageComposePage } from './pages/TextToImageComposePage'
import { TextToImageSplitPage } from './pages/TextToImageSplitPage'
import { TextToImageTermsPage } from './pages/TextToImageTermsPage'
import { TextToImageHistoryPage } from './pages/TextToImageHistoryPage'
import { TextToImageSettingsPage } from './pages/TextToImageSettingsPage'

type PromptArchiveNav = { mode: 'list' } | { mode: 'detail'; id: string }
type RawMineArchiveNav = { mode: 'list' } | { mode: 'detail'; id: string }

function readInitialRawMineNav(): RawMineArchiveNav {
  if (typeof window === 'undefined') return { mode: 'list' }
  const id = parseRawMineArchiveIdFromPathname(window.location.pathname)
  return id ? { mode: 'detail', id } : { mode: 'list' }
}

function readInitialActiveFromPath(): TopNavItemId {
  if (typeof window === 'undefined') return 'forge'
  if (isRawMineArchivesPath(window.location.pathname)) return 'rawMineArchives'
  if (parseResearchRunDetailFromPathname(window.location.pathname)) return 'research'
  if (readMiningPresetKeyFromUrlSearch()) return 'miningPresets'
  return 'forge'
}

function readInitialResearchRunDetail(): { jobId: string; runId: string } | null {
  if (typeof window === 'undefined') return null
  return parseResearchRunDetailFromPathname(window.location.pathname)
}

export default function App() {
  /** 顶栏分组：少量一级入口 + 下拉，避免全站平铺；研究组突出「定时研究」主实验入口 */
  const navGroups = useMemo((): NavGroupConfig[] => {
    const forge: TopNavItem = {
      id: 'forge',
      label: 'Prompt 锻造台',
      description: '身份模板 × 结构模板 × 规则经验 × 变换 → Prompt 预览',
    }
    return [
      {
        id: 'grp-workbench',
        label: '工作台',
        items: [forge],
      },
      {
        id: 'grp-assets',
        label: '资产',
        items: [
          {
            id: 'assets',
            label: '资产总览',
            description: '系统已沉淀资产清单、数量、存储键与入口纠偏',
          },
          {
            id: 'agentProfiles',
            label: '身份模板库',
            description: 'AgentProfile：谁在写、凭什么写、如何写',
          },
          {
            id: 'promptTemplates',
            label: 'Prompt 模板库',
            description: 'PromptTemplate：结构块装配，而非整段大文本',
          },
          {
            id: 'forgeRules',
            label: '规则/经验库',
            description: 'ForgeRule / distilledRules：可开关、可注入、可沉淀',
          },
          {
            id: 'promptArchives',
            label: 'Prompt 档案库',
            description: '原始 Prompt 本地归档、结构拆解、进入单维提炼',
          },
        ],
      },
      {
        id: 'grp-text-to-image',
        label: '文生图',
        items: [
          {
            id: 'textToImageTerms',
            label: '提示词库管理',
            description: 'prompt.dimension.term：按 7 维管理提示词库（可启停/权重/使用次数）',
          },
          {
            id: 'textToImageSplit',
            label: 'Prompt 拆解',
            description: '输入完整 prompt → LLM 拆解为 7 维 JSON → 记录与入库',
          },
          {
            id: 'textToImageCompose',
            label: 'Prompt 拼接',
            description: '7 维多选 → 实时 Preview → 一键复制',
          },
          {
            id: 'textToImageAuto',
            label: '自动生成',
            description: '只输入主体（subject）→ LLM 自动补齐 7 维 → 生成并入库',
          },
          {
            id: 'textToImageHistory',
            label: '出图记录',
            description: 'RenderSnapshot：历史生成快照、复制、删除与一键复用',
          },
          {
            id: 'textToImageSettings',
            label: '设置',
            description: '推荐数、默认风格、导入策略与一键成图默认参数',
          },
        ],
      },
      {
        id: 'grp-research',
        label: '研究',
        highlight: true,
        items: [
          {
            id: 'research',
            label: '定时研究',
            description: '主实验入口：选任务 → runs / 原矿文件（本地真源）/ 归档与候选（Admin 仅调试入口）',
          },
          {
            id: 'miningPresets',
            label: '挖矿模板库',
            description: 'MiningPreset：定时研究用挖矿 prompt 真源（服务端 JSON + 内置）',
          },
          {
            id: 'corpusSources',
            label: '语料来源',
            description:
              'CorpusSource：原矿从哪个本地目录来（glob / 上限）；已发布来源可在定时研究中显式检索后勾选进入熔矿',
          },
          {
            id: 'smeltPromptProfiles',
            label: '熔炼 Prompt',
            description: 'SmeltPromptProfile：原矿 → 熔炼草案的配方与 analysisLayer 口径',
          },
          {
            id: 'contentDimensionSchemas',
            label: '内容维度 Schema',
            description: 'ContentDimensionSchema：内容分析坐标系（扫描角度与引导问题）',
          },
          {
            id: 'miningPromptRefinementProfiles',
            label: '挖矿 Prompt 反推',
            description:
              'MiningPromptRefinementProfile：编辑反推工艺（system/user）；不自动写回 MiningPreset',
          },
          {
            id: 'miningPromptRefinementConsole',
            label: '反推执行台',
            description:
              '显式选择基线 MiningPreset + 某次熔炼记录 + 已发布工艺，执行反推并保存候选 / benchmark / 发布 / 草案',
          },
          {
            id: 'miningPromptCandidates',
            label: '挖矿 Prompt 候选',
            description: 'MiningPromptCandidate：反推结果保存的候选资产，可评测与发布门（不自动替换 MiningPreset）',
          },
          {
            id: 'evaluationBenchmarkSets',
            label: '评测基准',
            description: 'EvaluationBenchmarkSet：固定 smelt 样本集 + 最小评测说明',
          },
          {
            id: 'rawMineArchives',
            label: '原矿档案库',
            description: 'RawMineArchive：run 完整 Markdown 本地归档 + 派生 JSON',
          },
          {
            id: 'researchTopicCandidates',
            label: '研究选题候选',
            description: 'ResearchTopicCandidateDraft：列表、来源与最小字段编辑',
          },
        ],
      },
      {
        id: 'grp-refine',
        label: '提炼 / 测试',
        items: [
          {
            id: 'dimensionRefinement',
            label: '单维提炼台',
            description: '多档案 × 固定维度 → 百炼提炼 → 结果归档',
          },
          {
            id: 'llmPlayground',
            label: 'LLM 测试台',
            description: '百炼接入骨架 + 最小联通测试',
          },
          {
            id: 'decomposer',
            label: '内容拆解器',
            description: '把内容拆成可编辑结构（DecompositionResult）',
          },
        ],
      },
      {
        id: 'grp-more',
        label: '更多',
        items: [
          {
            id: 'legacy',
            label: '旧链路（保留）',
            description: 'Script / Storyboard / Eval 暂时保留，但不作为主轴',
          },
          {
            id: 'about',
            label: '定位',
            description: '为什么 StoryForge 的核心是“锻造与沉淀”',
          },
          {
            id: 'mining',
            label: '旧版挖矿任务',
            description: '已从主导航收纳；避免误用 inbound/callback 链路',
          },
        ],
      },
    ]
  }, [])

  const [active, setActive] = useState<TopNavItemId>(readInitialActiveFromPath)
  const [promptArchiveNav, setPromptArchiveNav] = useState<PromptArchiveNav>({
    mode: 'list',
  })
  const [rawMineArchiveNav, setRawMineArchiveNav] = useState<RawMineArchiveNav>(readInitialRawMineNav)
  const [researchRunDetail, setResearchRunDetail] = useState<{
    jobId: string
    runId: string
  } | null>(readInitialResearchRunDetail)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      if (parseResearchRunDetailFromPathname(window.location.pathname)) return
      if (isRawMineArchivesPath(window.location.pathname)) return
      if (readMiningPresetKeyFromUrlSearch()) return
      const k = sessionStorage.getItem(MINING_PRESET_OPEN_KEY)?.trim()
      if (k) setActive('miningPresets')
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    const onPop = () => {
      const p = window.location.pathname
      if (isRawMineArchivesPath(p)) {
        const id = parseRawMineArchiveIdFromPathname(p)
        setActive('rawMineArchives')
        setRawMineArchiveNav(id ? { mode: 'detail', id } : { mode: 'list' })
        return
      }
      const rd = parseResearchRunDetailFromPathname(p)
      if (rd) {
        setActive('research')
        setResearchRunDetail(rd)
        return
      }
      setResearchRunDetail(null)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const goNav = (id: TopNavItemId) => {
    setActive(id)
    if (id === 'promptArchives') setPromptArchiveNav({ mode: 'list' })
    if (id === 'rawMineArchives') {
      setRawMineArchiveNav({ mode: 'list' })
      if (typeof window !== 'undefined' && window.history) {
        window.history.replaceState({}, '', RAW_MINE_ARCHIVES_LIST_PATH)
      }
    }
    if (id === 'research') {
      setResearchRunDetail(null)
      if (
        typeof window !== 'undefined' &&
        window.history &&
        parseResearchRunDetailFromPathname(window.location.pathname)
      ) {
        window.history.replaceState({}, '', '/')
      }
    }
    if (typeof window !== 'undefined' && window.history && id !== 'rawMineArchives') {
      if (isRawMineArchivesPath(window.location.pathname)) {
        window.history.replaceState({}, '', '/')
      }
    }
    if (typeof window !== 'undefined' && window.history && id !== 'research') {
      if (parseResearchRunDetailFromPathname(window.location.pathname)) {
        window.history.replaceState({}, '', '/')
      }
    }
  }

  return (
    <div className="min-h-full">
      <TopNav groups={navGroups} active={active} onChange={goNav} />

      <main
        className={[
          'mx-auto w-full py-8',
          // 仅对 mining 页面放宽：控制影响面
          active === 'mining' ||
          active === 'research' ||
          active === 'rawMineArchives' ||
          active === 'miningPresets' ||
          active === 'smeltPromptProfiles' ||
          active === 'contentDimensionSchemas' ||
          active === 'miningPromptRefinementProfiles' ||
          active === 'miningPromptRefinementConsole' ||
          active === 'miningPromptCandidates' ||
          active === 'evaluationBenchmarkSets' ||
          active === 'corpusSources' ||
          active === 'researchTopicCandidates' ||
          active === 'assets'
            ? 'max-w-screen-2xl px-4'
            : 'max-w-6xl px-6',
        ].join(' ')}
      >
        {active === 'forge' && (
          <ForgeWorkbench
            onOpenAgentProfiles={() => setActive('agentProfiles')}
            onOpenPromptTemplates={() => setActive('promptTemplates')}
            onOpenForgeRules={() => setActive('forgeRules')}
            onOpenDecomposer={() => setActive('decomposer')}
            onOpenLlmPlayground={() => setActive('llmPlayground')}
            onOpenPromptArchives={() => goNav('promptArchives')}
            onOpenDimensionRefinement={() => goNav('dimensionRefinement')}
          />
        )}
        {active === 'assets' && (
          <AssetsOverviewPage
            onBackToForge={() => setActive('forge')}
            onNavigate={(id) => goNav(id)}
          />
        )}
        {active === 'agentProfiles' && (
          <AgentProfilesPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'promptTemplates' && (
          <PromptTemplatesPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'forgeRules' && (
          <ForgeRulesPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'textToImageTerms' && (
          <TextToImageTermsPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'textToImageSplit' && (
          <TextToImageSplitPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'textToImageCompose' && (
          <TextToImageComposePage
            onBackToForge={() => setActive('forge')}
            onOpenHistory={() => setActive('textToImageHistory')}
          />
        )}
        {active === 'textToImageAuto' && (
          <TextToImageAutoGeneratePage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'textToImageHistory' && (
          <TextToImageHistoryPage
            onBackToForge={() => setActive('forge')}
            onOpenCompose={() => setActive('textToImageCompose')}
          />
        )}
        {active === 'textToImageSettings' && (
          <TextToImageSettingsPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'miningPresets' && (
          <MiningPresetsPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
            onOpenCorpusSources={() => setActive('corpusSources')}
          />
        )}
        {active === 'corpusSources' && (
          <CorpusSourcesPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
          />
        )}
        {active === 'smeltPromptProfiles' && (
          <SmeltPromptProfilesPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
          />
        )}
        {active === 'contentDimensionSchemas' && (
          <ContentDimensionSchemasPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
          />
        )}
        {active === 'miningPromptRefinementProfiles' && (
          <MiningPromptRefinementProfilesPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
            onOpenRefinementConsole={() => setActive('miningPromptRefinementConsole')}
          />
        )}
        {active === 'miningPromptRefinementConsole' && (
          <MiningPromptRefinementConsolePage
            onBackToForge={() => setActive('forge')}
            onOpenMiningPromptRefinementProfiles={() => setActive('miningPromptRefinementProfiles')}
            onOpenMiningPresets={() => setActive('miningPresets')}
            onOpenMiningPromptCandidates={() => setActive('miningPromptCandidates')}
            onOpenEvaluationBenchmarkSets={() => setActive('evaluationBenchmarkSets')}
            onOpenResearch={() => setActive('research')}
          />
        )}
        {active === 'miningPromptCandidates' && (
          <MiningPromptCandidatesPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
            onOpenMiningPresets={() => setActive('miningPresets')}
          />
        )}
        {active === 'evaluationBenchmarkSets' && (
          <EvaluationBenchmarkSetsPage
            onBackToForge={() => setActive('forge')}
            onOpenResearch={() => setActive('research')}
          />
        )}
        {active === 'mining' && (
          <MiningTasksPage
            onBackToForge={() => setActive('forge')}
            onGoResearch={() => setActive('research')}
          />
        )}
        {active === 'research' && researchRunDetail && (
          <ResearchRunDetailPage
            jobId={researchRunDetail.jobId}
            runId={researchRunDetail.runId}
            onBackToJobs={() => {
              setResearchRunDetail(null)
              if (typeof window !== 'undefined' && window.history) {
                window.history.replaceState({}, '', '/')
              }
            }}
          />
        )}
        {active === 'research' && !researchRunDetail && (
          <ResearchJobsPage
            onBackToForge={() => setActive('forge')}
            onOpenAssets={() => setActive('assets')}
            onOpenMiningPresets={() => setActive('miningPresets')}
            onOpenSmeltPromptProfiles={() => setActive('smeltPromptProfiles')}
            onOpenContentDimensionSchemas={() => setActive('contentDimensionSchemas')}
            onOpenMiningPromptRefinementProfiles={() => setActive('miningPromptRefinementProfiles')}
            onOpenMiningPromptRefinementConsole={() => setActive('miningPromptRefinementConsole')}
            onOpenMiningPromptCandidates={() => setActive('miningPromptCandidates')}
            onOpenEvaluationBenchmarkSets={() => setActive('evaluationBenchmarkSets')}
            onOpenCorpusSources={() => setActive('corpusSources')}
            onOpenDimensionRefinement={() => setActive('dimensionRefinement')}
            onOpenResearchTopicCandidates={() => setActive('researchTopicCandidates')}
            onOpenRawMineArchives={() => goNav('rawMineArchives')}
            onOpenRunDetail={(jobId, runId) => {
              setResearchRunDetail({ jobId, runId })
              window.history.pushState({}, '', researchRunDetailPath(jobId, runId))
            }}
          />
        )}
        {active === 'rawMineArchives' && rawMineArchiveNav.mode === 'list' && (
          <RawMineArchivesPage
            onBackToForge={() => setActive('forge')}
            onOpenResearchTopicCandidates={() => setActive('researchTopicCandidates')}
            onOpenDimensionRefinement={() => setActive('dimensionRefinement')}
            onOpenDetail={(archiveId) => {
              const id = String(archiveId || '').trim()
              if (!id) return
              setRawMineArchiveNav({ mode: 'detail', id })
              window.history.pushState({}, '', rawMineArchiveDetailPath(id))
            }}
          />
        )}
        {active === 'rawMineArchives' && rawMineArchiveNav.mode === 'detail' && (
          <RawMineArchiveDetailPage
            archiveId={rawMineArchiveNav.id}
            onBackToList={() => {
              setRawMineArchiveNav({ mode: 'list' })
              window.history.pushState({}, '', RAW_MINE_ARCHIVES_LIST_PATH)
            }}
            onBackToForge={() => {
              setRawMineArchiveNav({ mode: 'list' })
              setActive('forge')
              window.history.replaceState({}, '', '/')
            }}
            onOpenResearchTopicCandidates={() => setActive('researchTopicCandidates')}
            onOpenDimensionRefinement={() => setActive('dimensionRefinement')}
          />
        )}
        {active === 'researchTopicCandidates' && (
          <ResearchTopicCandidatesPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'promptArchives' && promptArchiveNav.mode === 'list' && (
          <PromptArchivesPage
            onBackToForge={() => setActive('forge')}
            onOpenDetail={(id) => setPromptArchiveNav({ mode: 'detail', id })}
            onOpenRefinement={() => setActive('dimensionRefinement')}
          />
        )}
        {active === 'promptArchives' && promptArchiveNav.mode === 'detail' && (
          <PromptArchiveDetailPage
            archiveId={promptArchiveNav.id}
            onBack={() => setPromptArchiveNav({ mode: 'list' })}
            onBackToForge={() => {
              setPromptArchiveNav({ mode: 'list' })
              setActive('forge')
            }}
            onOpenRefinement={() => setActive('dimensionRefinement')}
          />
        )}
        {active === 'dimensionRefinement' && (
          <DimensionRefinementPage
            onBackToForge={() => setActive('forge')}
            onOpenArchives={() => goNav('promptArchives')}
            onOpenForgeRules={() => setActive('forgeRules')}
            onOpenPromptTemplates={() => setActive('promptTemplates')}
            onOpenAssets={() => setActive('assets')}
          />
        )}
        {active === 'decomposer' && (
          <DecomposerPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'llmPlayground' && (
          <LlmPlaygroundPage onBackToForge={() => setActive('forge')} />
        )}
        {active === 'legacy' && (
          <section className="rounded-xl border border-white/10 bg-white/5 p-6">
            <h2 className="text-lg font-semibold">旧链路（暂时保留）</h2>
            <p className="mt-2 text-sm text-white/70">
              本阶段先把产品主轴切换到“Prompt 锻造与经验沉淀”。旧的 Script /
              Storyboard / Eval 生成链路可以继续存在，但不会再作为首页/主入口中心。
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <LegacyCard title="Script" hint="后续挂载：创作层执行环节" />
              <LegacyCard title="Storyboard" hint="后续挂载：生产层执行环节" />
              <LegacyCard title="Eval" hint="后续挂载：质量评价与回注" />
            </div>
          </section>
        )}
        {active === 'about' && (
          <section className="rounded-xl border border-white/10 bg-white/5 p-6">
            <h2 className="text-lg font-semibold">产品定位：Prompt 锻造与经验沉淀</h2>
            <p className="mt-2 text-sm text-white/70">
              StoryForge 的核心资产不是某一次生成的故事文本，而是可复用的
              <span className="text-white">智能体身份模板</span>、可拆解的
              <span className="text-white">Prompt 结构</span>、可沉淀的
              <span className="text-white">规则/经验</span>，以及支持
              <span className="text-white">变换/反转</span>的装配机制。
            </p>
            <p className="mt-3 text-sm text-white/70">
              因此首页优先呈现“锻造台”，把后续内容生成作为可挂载的执行环节。
            </p>
          </section>
        )}
      </main>
    </div>
  )
}

function LegacyCard(props: { title: string; hint: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-4">
      <div className="text-sm font-semibold">{props.title}</div>
      <div className="mt-1 text-xs text-white/60">{props.hint}</div>
    </div>
  )
}

