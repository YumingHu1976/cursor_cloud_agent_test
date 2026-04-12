import type { MiningPromptCandidate } from '../domain/miningPromptCandidate'

/** 与 ResearchJobsPage 熔炼 / 反推 / 候选区进度对齐的轻量步骤键（仅用于建议文案，非持久状态机） */
export type WorkflowStepKey =
  | 'pick_task'
  | 'pick_inputs'
  | 'run_smelt_draft'
  | 'run_smelt_exec'
  | 'run_refinement'
  | 'save_candidate'
  | 'run_benchmark'
  | 'mark_candidate'
  | 'publish_candidate'
  | 'create_preset_draft'
  | 'review_preset_draft'

/** 由父组件解析为 scroll / 点击现有按钮 / 打开其它页 */
export type WorkflowPrimaryAction =
  | 'scroll_ore_smelt'
  | 'click_smelt_draft'
  | 'click_smelt_exec'
  | 'click_refinement'
  | 'click_save_candidate'
  | 'click_benchmark'
  | 'click_mark_candidate'
  | 'click_publish_candidate'
  | 'click_create_preset_draft'
  | 'open_mining_presets'
  | 'open_mining_candidates'
  | 'open_research'
  | 'none'

export type WorkflowSuggestion = {
  stepKey: WorkflowStepKey
  title: string
  description: string
  actionLabel: string
  isAvailable: boolean
  blockedReason?: string
  primaryAction: WorkflowPrimaryAction
  secondary?: {
    title: string
    description?: string
    actionLabel: string
    action: WorkflowPrimaryAction
  }
}

const MAX_INPUTS = 20

export type ResearchJobsWorkflowContext = {
  hasJob: boolean
  inputTotal: number
  smeltDraftOk: boolean
  smeltDraftBusy: boolean
  smeltExecOk: boolean
  smeltExecBusy: boolean
  refinementOk: boolean
  refinementBusy: boolean
  linkedCandidate: MiningPromptCandidate | null
  linkedCandidateLoading: boolean
  saveCandidateBusy: boolean
  benchmarkRunBusy: boolean
  gateBusy: boolean
  miningPresetDraftBusy: boolean
  smeltProfileKey: string
  cdsSchemaKey: string
  refinementProfileKey: string
  hasSmeltProfiles: boolean
  hasCdsSchemas: boolean
  hasRefinementProfiles: boolean
  /** 任务已绑定 preset 且该 MiningPreset 的 prompt 非空（反推 H0 基线） */
  refinementBaselineReady: boolean
  /** 是否可从本页打开挖矿模板库（导航能力） */
  hasOpenMiningPresets: boolean
  /**
   * 已发布关联候选是否已在当前 MiningPreset 列表中匹配到来源草案（列表加载失败时为 false，保守建议「生成草案」）。
   */
  publishedCandidateHasPresetDraft: boolean
}

/**
 * 仅返回「当前最合理的一步」主建议；不自动执行任何操作。
 * 优先级：任务 → 原矿 → 熔矿包 → 熔炼草案 → 反推 → 保存候选 → benchmark → 标记 → 发布 → 生成 preset 草案。
 */
export function deriveResearchJobsWorkflowSuggestion(ctx: ResearchJobsWorkflowContext): WorkflowSuggestion {
  if (!ctx.hasJob) {
    return {
      stepKey: 'pick_task',
      title: '下一步建议：选择研究任务',
      description: '在左侧任务列表选择一条 job，后续原矿与熔炼面板才会出现。',
      actionLabel: '选择任务',
      isAvailable: false,
      blockedReason: '尚未选择任务。',
      primaryAction: 'none',
    }
  }

  if (ctx.inputTotal === 0) {
    return {
      stepKey: 'pick_inputs',
      title: '下一步建议：选择原矿',
      description: '请勾选远端 .md 和/或通过 CorpusSource 检索勾选语料；合计不超过 20 条后再熔矿。',
      actionLabel: '跳到原矿与熔炼区',
      isAvailable: true,
      primaryAction: 'scroll_ore_smelt',
    }
  }

  if (ctx.inputTotal > MAX_INPUTS) {
    return {
      stepKey: 'pick_inputs',
      title: '下一步建议：减少勾选',
      description: `远端原矿与语料合计超过 ${MAX_INPUTS} 条，请减少勾选后再继续。`,
      actionLabel: '跳到原矿与熔炼区',
      isAvailable: true,
      primaryAction: 'scroll_ore_smelt',
    }
  }

  if (!ctx.smeltDraftOk) {
    const hasProfiles = ctx.hasSmeltProfiles && !!ctx.smeltProfileKey && ctx.hasCdsSchemas && !!ctx.cdsSchemaKey
    const can = !ctx.smeltDraftBusy && hasProfiles
    return {
      stepKey: 'run_smelt_draft',
      title: '下一步建议：开始熔矿',
      description: '已选原矿输入；请选择已发布熔炼工艺与内容维度后，点击「开始熔矿」组装输入包（不调用大模型）。',
      actionLabel: '开始熔矿',
      isAvailable: can,
      blockedReason: !hasProfiles
        ? '请先在下拉框中选择已发布的 SmeltPromptProfile 与 ContentDimensionSchema。'
        : ctx.smeltDraftBusy
          ? '熔矿请求进行中…'
          : undefined,
      primaryAction: 'click_smelt_draft',
    }
  }

  if (!ctx.smeltExecOk) {
    const can = !ctx.smeltExecBusy && ctx.smeltDraftOk
    return {
      stepKey: 'run_smelt_exec',
      title: '下一步建议：生成熔炼草案',
      description: '熔矿已成功；可基于同一批输入与所选配方/schema 生成熔炼草案（调用大模型）。',
      actionLabel: '生成熔炼草案',
      isAvailable: can,
      blockedReason: ctx.smeltExecBusy ? '熔炼请求进行中…' : undefined,
      primaryAction: 'click_smelt_exec',
    }
  }

  if (!ctx.refinementOk) {
    const can =
      !ctx.refinementBusy &&
      ctx.hasRefinementProfiles &&
      !!ctx.refinementProfileKey &&
      ctx.smeltExecOk &&
      ctx.refinementBaselineReady
    return {
      stepKey: 'run_refinement',
      title: '下一步建议：生成候选挖矿 Prompt',
      description:
        '已有熔炼草案；反推将基于当前任务的 MiningPreset 旧 prompt + 本次熔炼结果 + schema 做受控进化（非凭空重写）。请选择已发布反推工艺后执行。',
      actionLabel: '生成候选挖矿 Prompt',
      isAvailable: can,
      blockedReason: !ctx.refinementBaselineReady
        ? '需要任务绑定 MiningPreset，且该工艺 prompt 非空（请到挖矿模板库补全）。'
        : !ctx.hasRefinementProfiles || !ctx.refinementProfileKey
          ? '请先选择已发布的 MiningPromptRefinementProfile。'
          : ctx.refinementBusy
            ? '反推进行中…'
            : undefined,
      primaryAction: 'click_refinement',
    }
  }

  if (!ctx.linkedCandidate && !ctx.linkedCandidateLoading) {
    const can = !ctx.saveCandidateBusy && ctx.refinementOk
    return {
      stepKey: 'save_candidate',
      title: '下一步建议：保存为候选挖矿 Prompt',
      description: '反推已成功；保存为服务端 MiningPromptCandidate（默认 draft），便于 benchmark 与发布门治理。',
      actionLabel: '保存为候选挖矿 Prompt',
      isAvailable: can,
      blockedReason: ctx.saveCandidateBusy ? '保存进行中…' : undefined,
      primaryAction: 'click_save_candidate',
    }
  }

  if (ctx.linkedCandidateLoading) {
    return {
      stepKey: 'save_candidate',
      title: '正在同步已关联候选…',
      description: '保存后系统会从本机记忆拉取候选；请稍候再查看下一步建议。',
      actionLabel: '请稍候',
      isAvailable: false,
      primaryAction: 'none',
    }
  }

  const c = ctx.linkedCandidate
  if (c && c.status !== 'archived' && !c.latestBenchmarkRunId) {
    const can = !ctx.benchmarkRunBusy
    return {
      stepKey: 'run_benchmark',
      title: '下一步建议：运行 Benchmark',
      description: '已有关联候选；建议先选择已发布 EvaluationBenchmarkSet 并运行，以得到最小评测摘要与发布门参考。',
      actionLabel: '运行 Benchmark',
      isAvailable: can,
      blockedReason: ctx.benchmarkRunBusy ? 'Benchmark 运行中…' : undefined,
      primaryAction: 'click_benchmark',
    }
  }

  if (c?.status === 'draft') {
    const can = !ctx.gateBusy
    return {
      stepKey: 'mark_candidate',
      title: '下一步建议：标记为 candidate',
      description: '候选仍为 draft；标记为 candidate 后进入发布门前状态（不会改写 MiningPreset）。',
      actionLabel: '标记为 candidate',
      isAvailable: can,
      blockedReason: ctx.gateBusy ? '状态变更进行中…' : undefined,
      primaryAction: 'click_mark_candidate',
    }
  }

  if (c?.status === 'candidate') {
    const can = !ctx.gateBusy
    return {
      stepKey: 'publish_candidate',
      title: '下一步建议：发布候选',
      description:
        c.latestBenchmarkSummary?.recommendation === 'publishable'
          ? '最新 benchmark 推荐为 publishable，可继续发布为已发布候选资产。'
          : '若 benchmark 非 publishable，仍可发布（页面将二次确认）；不会自动替换 MiningPreset。',
      actionLabel: '发布',
      isAvailable: can,
      blockedReason: ctx.gateBusy ? '状态变更进行中…' : undefined,
      primaryAction: 'click_publish_candidate',
    }
  }

  if (c?.status === 'published') {
    if (ctx.publishedCandidateHasPresetDraft) {
      return {
        stepKey: 'review_preset_draft',
        title: '下一步建议：去挖矿模板库审阅草案',
        description:
          '该候选已生成过 MiningPreset 草案（列表中可匹配来源字段 sourceMiningPromptCandidateKey）；下一步建议去模板库审阅并决定是否启用，不会自动替换当前 preset。',
        actionLabel: '打开挖矿模板库',
        isAvailable: ctx.hasOpenMiningPresets,
        blockedReason: !ctx.hasOpenMiningPresets ? '当前未配置跳转到挖矿模板库。' : undefined,
        primaryAction: 'open_mining_presets',
        secondary: {
          title: '需要另一条草案 key',
          description: '仍可再次回流生成新草稿；不会覆盖已有条目，也不会自动启用。',
          actionLabel: '生成 MiningPreset 草案',
          action: 'click_create_preset_draft',
        },
      }
    }
    const can = !ctx.miningPresetDraftBusy
    return {
      stepKey: 'create_preset_draft',
      title: '下一步建议：生成 MiningPreset 草案',
      description:
        '该候选已发布，可回流为新的 MiningPreset 草案（新 key）。此操作不会自动启用或替换当前 MiningPreset，请在挖矿模板库审阅后再手动启用。',
      actionLabel: '生成 MiningPreset 草案',
      isAvailable: can,
      blockedReason: ctx.miningPresetDraftBusy ? '生成中…' : undefined,
      primaryAction: 'click_create_preset_draft',
      secondary: ctx.hasOpenMiningPresets
        ? {
            title: '先去模板库',
            description: '若已手动创建过草案，可到模板库按 key 查找。',
            actionLabel: '去挖矿模板库',
            action: 'open_mining_presets',
          }
        : undefined,
    }
  }

  if (c?.status === 'archived') {
    return {
      stepKey: 'review_preset_draft',
      title: '当前关联候选已归档',
      description: '可清除本机对该任务的候选记忆，或在「挖矿 Prompt 候选」页继续管理其它条目。',
      actionLabel: '打开候选管理页',
      isAvailable: true,
      primaryAction: 'open_mining_candidates',
    }
  }

  return {
    stepKey: 'review_preset_draft',
    title: '可继续探索或更换任务',
    description: '当前链路暂无可自动推导的「单一」下一步；你可更换熔炼配方重试，或切换任务。',
    actionLabel: '了解',
    isAvailable: false,
    primaryAction: 'none',
  }
}

export type MiningPromptCandidatePageContext = {
  selected: MiningPromptCandidate | null
  presetDraftBusy: boolean
  hasOpenResearch: boolean
  hasOpenMiningPresets: boolean
  /** 列表已成功加载且存在匹配当前候选 key 的 preset 草案 */
  publishedCandidateHasPresetDraft: boolean
}

/**
 * 候选管理页：无 benchmark 运行入口时，引导回定时研究；其余步骤尽量用本页现有按钮。
 */
export function deriveMiningPromptCandidatePageSuggestion(
  ctx: MiningPromptCandidatePageContext,
): WorkflowSuggestion | null {
  const { selected } = ctx
  if (!selected) return null

  if (selected.status === 'archived') {
    return {
      stepKey: 'review_preset_draft',
      title: '该候选已归档',
      description: '无需继续发布或回流；可在列表中选择其它候选。',
      actionLabel: '—',
      isAvailable: false,
      primaryAction: 'none',
    }
  }

  if (!selected.latestBenchmarkRunId) {
    return {
      stepKey: 'run_benchmark',
      title: '下一步建议：运行 Benchmark',
      description:
        '本页不承载 Benchmark 执行；请在「定时研究」页将本候选关联到任务后，使用「运行 Benchmark」。不会自动改候选状态。',
      actionLabel: ctx.hasOpenResearch ? '打开定时研究' : '前往定时研究页',
      isAvailable: ctx.hasOpenResearch,
      blockedReason: ctx.hasOpenResearch ? undefined : '当前未配置从本页跳转到定时研究。',
      primaryAction: 'open_research',
    }
  }

  if (selected.status === 'draft') {
    return {
      stepKey: 'mark_candidate',
      title: '下一步建议：标记为 candidate',
      description: '已有 benchmark 记录；可将状态从 draft 推进为 candidate，以便进入发布门。',
      actionLabel: '标记为 candidate',
      isAvailable: true,
      primaryAction: 'click_mark_candidate',
    }
  }

  if (selected.status === 'candidate') {
    const pub = selected.latestBenchmarkSummary?.recommendation === 'publishable'
    return {
      stepKey: 'publish_candidate',
      title: '下一步建议：发布候选',
      description: pub
        ? '最新 benchmark 推荐为 publishable，可发布为已发布候选资产（不改写 MiningPreset）。'
        : '最新 benchmark 推荐非 publishable；仍可发布（将二次确认）。',
      actionLabel: '发布',
      isAvailable: true,
      primaryAction: 'click_publish_candidate',
    }
  }

  if (selected.status === 'published') {
    if (ctx.publishedCandidateHasPresetDraft) {
      return {
        stepKey: 'review_preset_draft',
        title: '下一步建议：打开挖矿模板库审阅草案',
        description:
          '该候选已生成过 MiningPreset 草案，下一步建议去模板库审阅并决定是否启用；不会自动替换现有 preset。',
        actionLabel: '打开挖矿模板库',
        isAvailable: ctx.hasOpenMiningPresets,
        blockedReason: !ctx.hasOpenMiningPresets ? '当前未配置跳转到挖矿模板库。' : undefined,
        primaryAction: 'open_mining_presets',
        secondary: {
          title: '需要另一条草案',
          description: '仍可在此页再次生成新 key 的草案。',
          actionLabel: '生成 MiningPreset 草案',
          action: 'click_create_preset_draft',
        },
      }
    }
    const can = !ctx.presetDraftBusy
    return {
      stepKey: 'create_preset_draft',
      title: '下一步建议：生成 MiningPreset 草案',
      description:
        '该候选已发布，可回流为新的 MiningPreset 草案（新 key）；此操作不会自动替换当前 preset，请在挖矿模板库审阅后再手动启用。',
      actionLabel: '生成 MiningPreset 草案',
      isAvailable: can,
      blockedReason: ctx.presetDraftBusy ? '生成中…' : undefined,
      primaryAction: 'click_create_preset_draft',
      secondary: ctx.hasOpenMiningPresets
        ? {
            title: '审阅已有草案',
            description: '生成后可到模板库查找新 key。',
            actionLabel: '打开挖矿模板库',
            action: 'open_mining_presets',
          }
        : undefined,
    }
  }

  return null
}
