/**
 * 资产总览：真实链路 + 闭环/弱关联标注（无图形库依赖）。
 */
export function AssetRelationshipChains() {
  return (
    <section className="space-y-4 rounded-xl border border-white/10 bg-gradient-to-b from-white/[0.06] to-white/[0.02] p-5">
      <div>
        <h2 className="text-base font-semibold text-white">资产关系链 / 地图</h2>
        <p className="mt-1 text-xs text-white/55">
          以下为当前仓库内<strong>已实现</strong>的数据流；弱关联与断点如实标注。
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChainCard
          title="A. 档案闭环链"
          closure="主链已闭环（本地）"
          tone="ok"
          lines={[
            'PromptArchive（原文）',
            '→ PromptArchiveDecomposition（档案详情页拆解）',
            '→ DimensionRefinement（单维提炼归档）',
            '→ RuleCandidateDraft / TemplateCandidateDraft（草案）',
            '→ ForgeRule / PromptTemplate（提炼台显式升格）',
          ]}
          foot="弱关联：提炼依赖你在提炼台勾选档案；拆解记录可孤儿（档案已删）。"
        />

        <ChainCard
          title="B. 锻造与测试链"
          closure="组装与缓存闭环；模板默认字段未进组装"
          tone="partial"
          lines={[
            'AgentProfile / PromptTemplate / ForgeRule（localStorage）',
            '→ 锻造台 assemble（消费 structure_blocks + 勾选规则）',
            '→ latestAssembledPrompt（可选写入）',
            '→ LLM 测试台 / 内容拆解器（读缓存字符串）',
          ]}
          foot="弱关联：PromptTemplate.agent_profile_id 与 default_rule_ids 不驱动锻造台组装（仅模板页沉淀）。"
        />

        <ChainCard
          title="C. 研究真源链"
          closure="挖矿模板在服务端；任务/run 在 Admin；原矿与候选均为手动（不自动）"
          tone="partial"
          lines={[
            'MiningPreset（内置 researchPresets.mjs + server/data/miningPresets.json 合并）',
            '→ 定时研究：presetKey 创建任务；后端展开 prompt 为 message → OpenClaw Admin 执行',
            '→ ResearchJob / runs（OpenClaw Admin / Cron）',
            '→ 远端原矿（Admin 目录 md）+ ContentDimensionSchema + SmeltPromptProfile：勾选原矿后选择已发布内容维度 schema（扫描坐标系）与已发布熔炼配方，再「开始熔矿」「生成熔炼草案」；结果带 schema / 配方元数据及轻量快照（当次响应，非 SmeltBatch 持久化）',
            '→ RawMineArchive（server/data/rawMineArchives.json）：用户在「定时研究」页手动「归档为原矿」；Markdown 真源 + 派生 JSON',
            '→ 候选：ResearchTopicCandidateDraft / RuleCandidateDraft / TemplateCandidateDraft（仍手动写入，比原矿更下游）',
            '→ 证据：原矿含 job/run；候选另含 envelope + job/run id（均非自动）',
          ]}
          foot="明确：MiningPreset 不是 PromptTemplate；ContentDimensionSchema 是内容分析坐标资产（非 Prompt）；SmeltPromptProfile 是熔炼工艺资产（非挖矿 prompt）；RawMineArchive 不是候选；不做 cron 完成后自动归档或自动写入候选；OpenClaw 仍为任务/run 真源。"
        />

        <ChainCard
          title="D. 研究候选 → 正式资产（未来）"
          closure="当前未自动闭环"
          tone="partial"
          lines={[
            'ResearchTopicCandidateDraft / 规则·模板草案（本地）',
            '→ 人工在提炼台 / 各库页精修',
            '→ 封板范围：不做自动写入候选、不做自动升格、不接 Archive 自动链',
          ]}
          foot="断点：无代码将候选自动晋升为正式库；需用户后续操作。"
        />
      </div>

      <div className="flex flex-wrap gap-2 text-[11px] text-white/45">
        <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-100/90">已闭环</span>
        <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-100/90">部分 / 弱关联</span>
        <span className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-rose-100/90">未闭环 / 断点</span>
      </div>
    </section>
  )
}

function ChainCard(props: {
  title: string
  closure: string
  tone: 'ok' | 'partial' | 'external'
  lines: string[]
  foot: string
}) {
  const border =
    props.tone === 'ok'
      ? 'border-emerald-500/25'
      : props.tone === 'partial'
        ? 'border-amber-500/25'
        : 'border-violet-500/25'
  return (
    <div className={`rounded-lg border ${border} bg-black/25 p-4`}>
      <div className="text-sm font-semibold text-white">{props.title}</div>
      <div className="mt-1 text-[11px] font-medium text-white/60">{props.closure}</div>
      <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-white/75">
        {props.lines.map((line, i) => (
          <li key={i} className="marker:text-white/35">
            {line}
          </li>
        ))}
      </ol>
      <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-white/50">{props.foot}</p>
    </div>
  )
}
