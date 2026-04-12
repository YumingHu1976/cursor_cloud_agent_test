import type { TopNavItemId } from '../components/TopNav'
import {
  agentProfileRepo,
  decompositionRepo,
  dimensionRefinementRepo,
  forgeRuleRepo,
  promptArchiveDecompositionRepo,
  promptArchiveRepo,
  promptTemplateRepo,
  refinementDraftRepo,
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  selectedIdsRepo,
  templateCandidateDraftRepo,
} from '../storage/repos'

/** 与页面常量一致（非 repo 的裸 key） */
export const LATEST_ASSEMBLED_PROMPT_KEY = 'storyforge.latestAssembledPrompt.v1'
export const LLM_PLAYGROUND_DRAFT_KEY = 'storyforge.llmPlaygroundDraft.v1'

export type AssetTier = 'formal' | 'draft' | 'ephemeral' | 'external'

export type AssetClosureLabel = '是' | '否' | '部分'

export type AssetCountKind =
  | 'array'
  | 'selected-ids-object'
  | 'refinement-draft-object'
  | 'string-exists'
  | 'playground-draft-object'
  | 'external-research'
  | 'mining-presets-api'
  | 'smelt-prompt-profiles-api'
  | 'content-dimension-schemas-api'
  | 'mining-prompt-refinement-profiles-api'
  | 'mining-prompt-candidates-api'
  | 'evaluation-benchmark-sets-api'
  | 'corpus-sources-api'
  | 'raw-mine-archives-api'

export type AssetRegistryEntry = {
  id: string
  /** 表格展示用短名 */
  name: string
  /** 资产类别（表格列） */
  category: string
  tier: AssetTier
  tierLabel: string
  storageLocation: string
  navTarget: TopNavItemId
  entryLabel: string
  purpose: string
  closure: AssetClosureLabel
  countKind: AssetCountKind
  /** 用于 array / object / string 型；external 可忽略 */
  storageKey?: string
}

export const ASSET_REGISTRY: AssetRegistryEntry[] = [
  {
    id: 'agent_profile',
    name: 'AgentProfile',
    category: '身份模板',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: agentProfileRepo.storageKey,
    navTarget: 'agentProfiles',
    entryLabel: '身份模板库',
    purpose: '锻造台组装身份段；可解析原始 prompt 预填',
    closure: '是',
    countKind: 'array',
    storageKey: agentProfileRepo.storageKey,
  },
  {
    id: 'prompt_template',
    name: 'PromptTemplate',
    category: '结构模板',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: promptTemplateRepo.storageKey,
    navTarget: 'promptTemplates',
    entryLabel: 'Prompt 模板库',
    purpose: '结构块装配；锻造台消费 structure_blocks（default_rule_ids/agent_profile_id 未参与组装）',
    closure: '部分',
    countKind: 'array',
    storageKey: promptTemplateRepo.storageKey,
  },
  {
    id: 'forge_rule',
    name: 'ForgeRule',
    category: '规则/经验',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: forgeRuleRepo.storageKey,
    navTarget: 'forgeRules',
    entryLabel: '规则/经验库',
    purpose: '锻造台勾选启用后注入 Prompt',
    closure: '是',
    countKind: 'array',
    storageKey: forgeRuleRepo.storageKey,
  },
  {
    id: 'prompt_archive',
    name: 'PromptArchive',
    category: '原始档案',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: promptArchiveRepo.storageKey,
    navTarget: 'promptArchives',
    entryLabel: 'Prompt 档案库',
    purpose: '归档原文；参与单维提炼选集',
    closure: '是',
    countKind: 'array',
    storageKey: promptArchiveRepo.storageKey,
  },
  {
    id: 'prompt_archive_decomposition',
    name: 'PromptArchiveDecomposition',
    category: '档案拆解',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: promptArchiveDecompositionRepo.storageKey,
    navTarget: 'promptArchives',
    entryLabel: 'Prompt 档案库（详情拆解）',
    purpose: '档案详情页拆解结果；供单维提炼上下文',
    closure: '是',
    countKind: 'array',
    storageKey: promptArchiveDecompositionRepo.storageKey,
  },
  {
    id: 'dimension_refinement',
    name: 'DimensionRefinement',
    category: '单维提炼',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: dimensionRefinementRepo.storageKey,
    navTarget: 'dimensionRefinement',
    entryLabel: '单维提炼台',
    purpose: '多档案单维提炼归档',
    closure: '是',
    countKind: 'array',
    storageKey: dimensionRefinementRepo.storageKey,
  },
  {
    id: 'decomposition_result',
    name: 'DecompositionResult',
    category: '内容拆解',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: decompositionRepo.storageKey,
    navTarget: 'decomposer',
    entryLabel: '内容拆解器',
    purpose: '故事文本结构化拆解（与档案链无自动衔接）',
    closure: '部分',
    countKind: 'array',
    storageKey: decompositionRepo.storageKey,
  },
  {
    id: 'rule_candidate_draft',
    name: 'RuleCandidateDraft',
    category: '规则草案',
    tier: 'draft',
    tierLabel: '草案',
    storageLocation: ruleCandidateDraftRepo.storageKey,
    navTarget: 'dimensionRefinement',
    entryLabel: '单维提炼台（草案区）',
    purpose: '从提炼归档抽取；已采纳后可在提炼台显式升格为 ForgeRule；亦可从研究页手动写入候选',
    closure: '是',
    countKind: 'array',
    storageKey: ruleCandidateDraftRepo.storageKey,
  },
  {
    id: 'template_candidate_draft',
    name: 'TemplateCandidateDraft',
    category: '模板草案',
    tier: 'draft',
    tierLabel: '草案',
    storageLocation: templateCandidateDraftRepo.storageKey,
    navTarget: 'dimensionRefinement',
    entryLabel: '单维提炼台（草案区）',
    purpose: '从提炼归档抽取；已采纳后可在提炼台显式升格为 PromptTemplate；亦可从研究页手动写入候选',
    closure: '是',
    countKind: 'array',
    storageKey: templateCandidateDraftRepo.storageKey,
  },
  {
    id: 'research_topic_candidate_draft',
    name: 'ResearchTopicCandidateDraft',
    category: '研究选题候选',
    tier: 'draft',
    tierLabel: '草案',
    storageLocation: researchTopicCandidateDraftRepo.storageKey,
    navTarget: 'researchTopicCandidates',
    entryLabel: '研究选题候选页',
    purpose: '定时研究 run 手动写入本地候选；保留 job/run 证据；非正式资产',
    closure: '部分',
    countKind: 'array',
    storageKey: researchTopicCandidateDraftRepo.storageKey,
  },
  {
    id: 'selected_ids',
    name: 'selectedIds（锻造选择态）',
    category: '组装选择',
    tier: 'ephemeral',
    tierLabel: '页面态',
    storageLocation: selectedIdsRepo.storageKey,
    navTarget: 'forge',
    entryLabel: 'Prompt 锻造台',
    purpose: '当前选中的 AgentProfile / PromptTemplate / 启用规则 id',
    closure: '部分',
    countKind: 'selected-ids-object',
    storageKey: selectedIdsRepo.storageKey,
  },
  {
    id: 'latest_assembled_prompt',
    name: 'latestAssembledPrompt',
    category: '组装缓存',
    tier: 'ephemeral',
    tierLabel: '页面态',
    storageLocation: LATEST_ASSEMBLED_PROMPT_KEY,
    navTarget: 'forge',
    entryLabel: 'Prompt 锻造台 → 送入测试台/拆解器',
    purpose: '最近一次组装全文，供拆解器/测试台默认引用',
    closure: '部分',
    countKind: 'string-exists',
    storageKey: LATEST_ASSEMBLED_PROMPT_KEY,
  },
  {
    id: 'refinement_draft',
    name: 'RefinementDraftV1',
    category: '提炼选集',
    tier: 'ephemeral',
    tierLabel: '页面态',
    storageLocation: refinementDraftRepo.storageKey,
    navTarget: 'dimensionRefinement',
    entryLabel: '档案库 / 单维提炼台',
    purpose: '跨页传递已选档案 id 列表',
    closure: '部分',
    countKind: 'refinement-draft-object',
    storageKey: refinementDraftRepo.storageKey,
  },
  {
    id: 'playground_draft',
    name: 'PlaygroundDraft',
    category: 'LLM 测试台',
    tier: 'ephemeral',
    tierLabel: '页面态',
    storageLocation: LLM_PLAYGROUND_DRAFT_KEY,
    navTarget: 'llmPlayground',
    entryLabel: 'LLM 测试台',
    purpose: '模型配置与输入草稿；拆解结果为内存态未入库',
    closure: '部分',
    countKind: 'playground-draft-object',
    storageKey: LLM_PLAYGROUND_DRAFT_KEY,
  },
  {
    id: 'decomposer_draft',
    name: 'Decomposer 输入草稿',
    category: '拆解器草稿',
    tier: 'ephemeral',
    tierLabel: '页面态',
    storageLocation: decompositionRepo.draftStorageKey,
    navTarget: 'decomposer',
    entryLabel: '内容拆解器',
    purpose: '故事文本与参考 Prompt 输入草稿',
    closure: '部分',
    countKind: 'playground-draft-object',
    storageKey: decompositionRepo.draftStorageKey,
  },
  {
    id: 'mining_preset',
    name: 'MiningPreset',
    category: '挖矿模板',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/miningPresets.json + 内置 MiningPreset（researchPresets.mjs）',
    navTarget: 'miningPresets',
    entryLabel: '挖矿模板库',
    purpose: '定时研究用的挖矿 prompt 真源；合并内置与用户覆盖；非 PromptTemplate',
    closure: '是',
    countKind: 'mining-presets-api',
  },
  {
    id: 'smelt_prompt_profile',
    name: 'SmeltPromptProfile',
    category: '熔炼工艺',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/smeltPromptProfiles.json + builtinSmeltPromptProfiles.mjs（内置）',
    navTarget: 'smeltPromptProfiles',
    entryLabel: '熔炼 Prompt 管理',
    purpose:
      '定义「原矿 → 熔炼草案」的分析工艺：分析层级（analysisLayer）、输出结构（JSON 字段）、聚焦与禁止维度；定时研究仅可选用已发布（published）配方；熔炼结果记录配方 key / name / version / 层级及轻量 snapshot',
    closure: '是',
    countKind: 'smelt-prompt-profiles-api',
  },
  {
    id: 'content_dimension_schema',
    name: 'ContentDimensionSchema',
    category: '内容分析',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/contentDimensionSchemas.json + builtinContentDimensionSchemas.mjs（内置）',
    navTarget: 'contentDimensionSchemas',
    entryLabel: '内容维度 Schema',
    purpose:
      '内容分析维度资产：规定每轮内容向熔炼优先扫描哪些角度、哪些维度必看、各维度下的引导问题；与 SmeltPromptProfile 配合稳定「原矿→熔炼草案」的扫描口径，结果记录所用 schema 的 key / name / version 及维度轻量快照；不替代 Prompt、不做自动评测或自动优化',
    closure: '是',
    countKind: 'content-dimension-schemas-api',
  },
  {
    id: 'mining_prompt_refinement_profile',
    name: 'MiningPromptRefinementProfile',
    category: '反推工艺',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/miningPromptRefinementProfiles.json + builtinMiningPromptRefinementProfiles.mjs（内置）',
    navTarget: 'miningPromptRefinementProfiles',
    entryLabel: '挖矿 Prompt 反推',
    purpose:
      '反推工艺资产：根据一次熔炼结果（含 Phase B 缺口与 mutations）显式生成「候选」下一轮内容向挖矿 Prompt 与结构化改进方向；不自动替换 MiningPreset、不自动发布；仅已发布工艺可在定时研究页对当次 smelt 结果执行',
    closure: '是',
    countKind: 'mining-prompt-refinement-profiles-api',
  },
  {
    id: 'mining_prompt_candidate',
    name: 'MiningPromptCandidate',
    category: '反推产物',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/miningPromptCandidates.json',
    navTarget: 'miningPromptCandidates',
    entryLabel: '挖矿 Prompt 候选',
    purpose:
      '由一次反推结果保存而来的候选挖矿 Prompt 资产，可进入 candidate/published 状态流转，但不会自动替换当前 MiningPreset。',
    closure: '是',
    countKind: 'mining-prompt-candidates-api',
  },
  {
    id: 'evaluation_benchmark_set',
    name: 'EvaluationBenchmarkSet',
    category: '评测基准',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/evaluationBenchmarkSets.json + builtinEvaluationBenchmarkSets.mjs（内置）',
    navTarget: 'evaluationBenchmarkSets',
    entryLabel: '评测基准',
    purpose:
      '用于评估候选挖矿 Prompt 质量的固定样本集资产，帮助发布前做最小一致性检查。',
    closure: '是',
    countKind: 'evaluation-benchmark-sets-api',
  },
  {
    id: 'corpus_source',
    name: 'CorpusSource',
    category: '原矿供给',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/corpusSources.json',
    navTarget: 'corpusSources',
    entryLabel: '语料来源',
    purpose:
      '原矿供给来源资产：声明从哪个本地目录按 glob 读取语料；不等于 prompt、不等于熔炼结果。定时研究可显式检索后勾选进入熔矿。',
    closure: '是',
    countKind: 'corpus-sources-api',
  },
  {
    id: 'raw_mine_archive',
    name: 'RawMineArchive',
    category: '原矿档案',
    tier: 'formal',
    tierLabel: '正式',
    storageLocation: 'server/data/rawMineArchives.json',
    navTarget: 'rawMineArchives',
    entryLabel: '原矿档案库',
    purpose: '定时研究 run 完整 Markdown 本地真源 + 派生 JSON；比 ResearchTopicCandidateDraft 更原始',
    closure: '是',
    countKind: 'raw-mine-archives-api',
  },
  {
    id: 'research_job',
    name: 'ResearchJob',
    category: '定时研究',
    tier: 'external',
    tierLabel: '外部真源',
    storageLocation: 'OpenClaw Admin / Cron（非 localStorage）',
    navTarget: 'research',
    entryLabel: '定时研究',
    purpose: '定时资讯研究任务与 runs 展示',
    closure: '否',
    countKind: 'external-research',
  },
]
