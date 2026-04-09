import { useMemo, useState } from 'react'
import {
  agentProfileRepo,
  forgeRuleRepo,
  promptTemplateRepo,
  selectedIdsRepo,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'

type CoreObjectId = 'agentProfile' | 'promptTemplate' | 'forgeRules' | 'preview'

const CORE_OBJECTS: Array<{
  id: CoreObjectId
  title: string
  subtitle: string
  bullets: string[]
}> = [
  {
    id: 'agentProfile',
    title: '身份模板（Agent Profile）',
    subtitle: '定义“这个智能体是谁”与边界',
    bullets: ['角色与权威来源', '核心技能与边界', '风格偏好与输出要求'],
  },
  {
    id: 'promptTemplate',
    title: 'Prompt 模板（Prompt Template）',
    subtitle: '把 Prompt 当作可拆解装配结构',
    bullets: ['结构块列表与顺序', '必选/可选块', '输出 schema（后续挂载）'],
  },
  {
    id: 'forgeRules',
    title: '规则/经验（Forge Rules / Conclusions）',
    subtitle: '把“有效写法”颗粒化沉淀为规则',
    bullets: ['触发条件与注入位置', '为什么有效（rationale）', '风险与 before/after 示例'],
  },
  {
    id: 'preview',
    title: 'Prompt 组装预览（Prompt Forge / Preview）',
    subtitle: '选择模板与规则 → 生成可比较的最终 Prompt',
    bullets: ['模板选择与组合', '变换/反转（后续）', '版本对比与保存（后续）'],
  },
]

export function ForgeWorkbench(props: {
  onOpenAgentProfiles: () => void
  onOpenPromptTemplates: () => void
  onOpenForgeRules: () => void
  onOpenDecomposer: () => void
  onOpenLlmPlayground: () => void
  onOpenPromptArchives: () => void
  onOpenDimensionRefinement: () => void
}) {
  const [focus, setFocus] = useState<CoreObjectId>('preview')

  const focusCard = useMemo(
    () => CORE_OBJECTS.find((x) => x.id === focus) ?? CORE_OBJECTS[0],
    [focus],
  )

  const [agentProfiles] = useLocalStorageJsonState(agentProfileRepo.storageKey, [])
  const [promptTemplates] = useLocalStorageJsonState(
    promptTemplateRepo.storageKey,
    [],
  )
  const [forgeRules] = useLocalStorageJsonState(forgeRuleRepo.storageKey, [])
  const [selectedIds, setSelectedIds] = useLocalStorageJsonState(
    selectedIdsRepo.storageKey,
    { agentProfileId: null, promptTemplateId: null, enabledForgeRuleIds: [] as string[] },
  )

  const selectedAgentProfile = useMemo(
    () =>
      agentProfiles.find((x: { id: string }) => x.id === selectedIds.agentProfileId) ??
      null,
    [agentProfiles, selectedIds.agentProfileId],
  )
  const selectedPromptTemplate = useMemo(
    () =>
      promptTemplates.find((x: { id: string }) => x.id === selectedIds.promptTemplateId) ??
      null,
    [promptTemplates, selectedIds.promptTemplateId],
  )

  const enabledForgeRules = useMemo(() => {
    const enabledIds: string[] = Array.isArray(selectedIds.enabledForgeRuleIds)
      ? selectedIds.enabledForgeRuleIds
      : []
    return forgeRules.filter((r: any) => enabledIds.includes(r.id))
  }, [forgeRules, selectedIds.enabledForgeRuleIds])

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-white/10 bg-gradient-to-b from-white/10 to-white/5 p-6">
        <h1 className="text-xl font-semibold">
          Prompt 锻造台：身份模板 × 结构模板 × 规则经验 × 变换
        </h1>
        <p className="mt-2 text-sm text-white/70">
          本阶段先把系统主入口与认知主轴切换为“锻造与沉淀”。内容生成（故事、分镜、评估等）
          作为后续可挂载的执行环节，而不是首页中心。
        </p>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        {CORE_OBJECTS.map((obj) => (
          <button
            key={obj.id}
            type="button"
            onClick={() => setFocus(obj.id)}
            className={[
              'group rounded-xl border p-5 text-left transition',
              obj.id === focus
                ? 'border-white/20 bg-white/10'
                : 'border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/10',
            ].join(' ')}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-base font-semibold">{obj.title}</div>
                <div className="mt-1 text-sm text-white/65">{obj.subtitle}</div>
              </div>
              <div className="shrink-0 rounded-full bg-black/30 px-2.5 py-1 text-xs text-white/60">
                入口
              </div>
            </div>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-white/70">
              {obj.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </button>
        ))}
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">工作台预览：{focusCard.title}</h2>
          <div className="text-xs text-white/60">
            当前为最小可运行骨架：支持本地创建与选择“身份模板/Prompt 模板”
          </div>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-white/10 bg-black/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold">最小输入：选择模板进入组装</div>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={props.onOpenAgentProfiles}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                >
                  管理身份模板
                </button>
                <button
                  type="button"
                  onClick={props.onOpenPromptTemplates}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                >
                  管理 Prompt 模板
                </button>
                <button
                  type="button"
                  onClick={props.onOpenForgeRules}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                >
                  管理规则/经验
                </button>
                <button
                  type="button"
                  onClick={props.onOpenPromptArchives}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                >
                  Prompt 档案库
                </button>
                <button
                  type="button"
                  onClick={props.onOpenDimensionRefinement}
                  className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                >
                  单维提炼台
                </button>
              </div>
            </div>
            <p className="mt-2 text-xs text-white/60">
              这里体现“结构化对象”是后续 Prompt 组装的核心输入：AgentProfile +
              PromptTemplate（规则/算子在后续分段接入）。原始 Prompt 可进档案库沉淀并提炼。
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <div className="space-y-2">
                <div className="text-white/70">身份模板（AgentProfile）</div>
                <select
                  value={selectedIds.agentProfileId ?? ''}
                  onChange={(e) =>
                    setSelectedIds((prev: any) => ({
                      ...prev,
                      agentProfileId: e.target.value || null,
                    }))
                  }
                  className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                >
                  <option value="">未选择</option>
                  {agentProfiles.map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.name || '(未命名)'} {p.category ? `· ${p.category}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="text-white/70">Prompt 模板（PromptTemplate）</div>
                <select
                  value={selectedIds.promptTemplateId ?? ''}
                  onChange={(e) =>
                    setSelectedIds((prev: any) => ({
                      ...prev,
                      promptTemplateId: e.target.value || null,
                    }))
                  }
                  className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
                >
                  <option value="">未选择</option>
                  {promptTemplates.map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.name || '(未命名)'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-white/70">规则/经验（ForgeRule / distilledRules）</div>
                  <div className="text-white/50">
                    已启用：{enabledForgeRules.length}
                  </div>
                </div>
                <div className="space-y-2">
                  {forgeRules.length === 0 && (
                    <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-3 text-xs text-white/60">
                      还没有规则/经验项。点击上方“管理规则/经验”创建后可在此开关启用。
                    </div>
                  )}
                  {forgeRules.slice(0, 8).map((r: any) => {
                    const enabled = Array.isArray(selectedIds.enabledForgeRuleIds)
                      ? selectedIds.enabledForgeRuleIds.includes(r.id)
                      : false
                    return (
                      <label
                        key={r.id}
                        className="flex cursor-pointer items-start justify-between gap-3 rounded-md border border-white/10 bg-black/20 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-white/90">
                            {r.name || '(未命名规则)'}
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-white/55">
                            {r.target_position} · {r.rule_type}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => {
                            const nextEnabled = e.target.checked
                            setSelectedIds((prev: any) => {
                              const list: string[] = Array.isArray(prev.enabledForgeRuleIds)
                                ? prev.enabledForgeRuleIds
                                : []
                              const next = nextEnabled
                                ? Array.from(new Set([...list, r.id]))
                                : list.filter((x) => x !== r.id)
                              return { ...prev, enabledForgeRuleIds: next }
                            })
                          }}
                          className="mt-0.5 h-4 w-4"
                        />
                      </label>
                    )
                  })}
                  {forgeRules.length > 8 && (
                    <div className="text-[11px] text-white/50">
                      仅展示前 8 条；更多请在“规则/经验库”管理。
                    </div>
                  )}
                </div>
              </div>
              <Field label="变换/反转" value="未接入（后续：TransformationOperator）" />
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-black/20 p-4">
            <AssemblerPreview
              agentProfile={selectedAgentProfile}
              promptTemplate={selectedPromptTemplate}
              forgeRules={enabledForgeRules}
              onSendToDecomposer={props.onOpenDecomposer}
              onSendToLlmPlayground={props.onOpenLlmPlayground}
            />
          </div>
        </div>
      </section>
    </div>
  )
}

function Field(props: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-white/10 bg-white/5 px-3 py-2">
      <div className="text-white/70">{props.label}</div>
      <div className="text-right text-white">{props.value}</div>
    </div>
  )
}

type PromptSectionSource = 'AgentProfile' | 'PromptTemplate' | 'ForgeRule'

type PromptSection = {
  key: string
  title: string
  source: PromptSectionSource
  source_ref: string
  content: string
}

function AssemblerPreview(props: {
  agentProfile: any
  promptTemplate: any
  forgeRules: any[]
  onSendToDecomposer: () => void
  onSendToLlmPlayground: () => void
}) {
  const [mode, setMode] = useState<'structured' | 'beforeAfter'>('structured')

  const assembled = useMemo(() => {
    return assemblePrompt({
      agentProfile: props.agentProfile,
      promptTemplate: props.promptTemplate,
      forgeRules: props.forgeRules,
    })
  }, [props.agentProfile, props.promptTemplate, props.forgeRules])

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm font-semibold">Prompt 组装器（Prompt Forge）</div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setMode('structured')}
            className={[
              'rounded-md border px-2.5 py-1',
              mode === 'structured'
                ? 'border-white/20 bg-white/10 text-white'
                : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
            ].join(' ')}
          >
            结构来源视图
          </button>
          <button
            type="button"
            onClick={() => setMode('beforeAfter')}
            className={[
              'rounded-md border px-2.5 py-1',
              mode === 'beforeAfter'
                ? 'border-white/20 bg-white/10 text-white'
                : 'border-white/10 bg-white/5 text-white/80 hover:bg-white/10',
            ].join(' ')}
          >
            注入前/后
          </button>
          {assembled.ok && (
            <>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem('storyforge.latestAssembledPrompt.v1', assembled.text_after)
                  } catch {
                    // ignore
                  }
                  props.onSendToDecomposer()
                }}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                title="把当前 Prompt 作为参考送入内容拆解器"
              >
                送入拆解器（作为参考 Prompt）
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.setItem('storyforge.latestAssembledPrompt.v1', assembled.text_after)
                  } catch {
                    // ignore
                  }
                  props.onSendToLlmPlayground()
                }}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
                title="把当前 Prompt 送入 LLM 测试台作为 System Prompt"
              >
                送入 LLM 测试台
              </button>
            </>
          )}
        </div>
      </div>

      {!assembled.ok && (
        <div className="mt-3 rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
          {assembled.message}
        </div>
      )}

      {assembled.ok && mode === 'structured' && (
        <div className="mt-3 space-y-3">
          {assembled.sections.map((s) => (
            <div key={s.key} className="rounded-md border border-white/10 bg-black/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white/90">{s.title}</div>
                <div className="text-[11px] text-white/55">
                  来源：<span className="text-white/75">{s.source}</span> · {s.source_ref}
                </div>
              </div>
              <pre className="mt-2 whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{s.content || '(空)'}
              </pre>
            </div>
          ))}
        </div>
      )}

      {assembled.ok && mode === 'beforeAfter' && (
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="rounded-md border border-white/10 bg-black/20 p-3">
            <div className="text-xs font-semibold text-white/90">注入前（不含规则）</div>
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{assembled.text_before}
            </pre>
          </div>
          <div className="rounded-md border border-white/10 bg-black/20 p-3">
            <div className="text-xs font-semibold text-white/90">注入后（已应用规则）</div>
            <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{assembled.text_after}
            </pre>
          </div>
        </div>
      )}
    </div>
  )
}

function assemblePrompt(args: {
  agentProfile: any
  promptTemplate: any
  forgeRules: any[]
}):
  | { ok: false; message: string }
  | {
      ok: true
      sections: PromptSection[]
      text_before: string
      text_after: string
    } {
  const { agentProfile, promptTemplate, forgeRules } = args
  if (!agentProfile || !promptTemplate) {
    return {
      ok: false,
      message: `未完成组装：请先选择 AgentProfile 与 PromptTemplate。\n\n- 当前 AgentProfile：${
        agentProfile ? '已选择' : '未选择'
      }\n- 当前 PromptTemplate：${promptTemplate ? '已选择' : '未选择'}`,
    }
  }

  const templateBlocks: Array<{ id: string; block_type: string; title?: string; content: string }> =
    Array.isArray(promptTemplate.structure_blocks) ? promptTemplate.structure_blocks : []

  const baseSections: PromptSection[] = []

  baseSections.push({
    key: 'agent_profile_identity',
    title: '身份模板：身份与权威（AgentProfile）',
    source: 'AgentProfile',
    source_ref: `agentProfile:${agentProfile.id}`,
    content: [
      agentProfile.name ? `name: ${agentProfile.name}` : null,
      agentProfile.category ? `category: ${agentProfile.category}` : null,
      agentProfile.role_definition ? `role_definition:\n${agentProfile.role_definition}` : null,
      agentProfile.authority_source ? `authority_source:\n${agentProfile.authority_source}` : null,
    ]
      .filter(Boolean)
      .join('\n\n'),
  })

  if (Array.isArray(agentProfile.core_skills) && agentProfile.core_skills.length > 0) {
    baseSections.push({
      key: 'agent_profile_core_skills',
      title: '身份模板：核心技能（AgentProfile）',
      source: 'AgentProfile',
      source_ref: `agentProfile:${agentProfile.id}`,
      content: agentProfile.core_skills.map((x: string) => `- ${x}`).join('\n'),
    })
  }

  if (Array.isArray(agentProfile.style_features) && agentProfile.style_features.length > 0) {
    baseSections.push({
      key: 'agent_profile_style_features',
      title: '身份模板：风格特征（AgentProfile）',
      source: 'AgentProfile',
      source_ref: `agentProfile:${agentProfile.id}`,
      content: agentProfile.style_features.map((x: string) => `- ${x}`).join('\n'),
    })
  }

  if (agentProfile.boundaries || agentProfile.forbidden_items) {
    baseSections.push({
      key: 'agent_profile_boundaries',
      title: '身份模板：边界与禁止（AgentProfile）',
      source: 'AgentProfile',
      source_ref: `agentProfile:${agentProfile.id}`,
      content: [
        agentProfile.boundaries ? `boundaries:\n${agentProfile.boundaries}` : null,
        agentProfile.forbidden_items ? `forbidden_items:\n${agentProfile.forbidden_items}` : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
    })
  }

  if (agentProfile.output_requirements || agentProfile.retrieval_requirements) {
    baseSections.push({
      key: 'agent_profile_requirements',
      title: '身份模板：输出/检索要求（AgentProfile）',
      source: 'AgentProfile',
      source_ref: `agentProfile:${agentProfile.id}`,
      content: [
        agentProfile.output_requirements
          ? `output_requirements:\n${agentProfile.output_requirements}`
          : null,
        agentProfile.retrieval_requirements
          ? `retrieval_requirements:\n${agentProfile.retrieval_requirements}`
          : null,
      ]
        .filter(Boolean)
        .join('\n\n'),
    })
  }

  const templateSections: PromptSection[] = templateBlocks.map((b) => ({
    key: `template_block:${b.id}`,
    title: `结构块：${b.title || b.block_type}`,
    source: 'PromptTemplate',
    source_ref: `promptTemplate:${promptTemplate.id}#${b.block_type}`,
    content: b.content || '',
  }))

  const beforeSections = [...baseSections, ...templateSections]

  const afterSections = applyForgeRules({
    sections: beforeSections,
    forgeRules: Array.isArray(forgeRules) ? forgeRules : [],
  })

  return {
    ok: true,
    sections: afterSections,
    text_before: renderPromptText(beforeSections),
    text_after: renderPromptText(afterSections),
  }
}

function applyForgeRules(args: { sections: PromptSection[]; forgeRules: any[] }) {
  const { sections, forgeRules } = args
  if (!forgeRules.length) return sections

  let next = [...sections]

  for (const r of forgeRules) {
    const ruleSection: PromptSection = {
      key: `forge_rule:${r.id}`,
      title: `经验注入：${r.name || '(未命名规则)'}`,
      source: 'ForgeRule',
      source_ref: `forgeRule:${r.id} · ${r.target_position}`,
      content: r.rule_content || '',
    }

    const pos = String(r.target_position || 'append_prompt')
    if (pos === 'prepend_prompt') {
      next = [ruleSection, ...next]
      continue
    }
    if (pos === 'append_prompt') {
      next = [...next, ruleSection]
      continue
    }
    if (pos.startsWith('before_block:')) {
      const bt = pos.slice('before_block:'.length)
      const idx = next.findIndex((s) => s.source === 'PromptTemplate' && s.source_ref.includes(`#${bt}`))
      if (idx >= 0) next = [...next.slice(0, idx), ruleSection, ...next.slice(idx)]
      else next = [...next, ruleSection]
      continue
    }
    if (pos.startsWith('after_block:')) {
      const bt = pos.slice('after_block:'.length)
      const idx = next.findIndex((s) => s.source === 'PromptTemplate' && s.source_ref.includes(`#${bt}`))
      if (idx >= 0) next = [...next.slice(0, idx + 1), ruleSection, ...next.slice(idx + 1)]
      else next = [...next, ruleSection]
      continue
    }

    next = [...next, ruleSection]
  }

  return next
}

function renderPromptText(sections: PromptSection[]) {
  const lines: string[] = []
  for (const s of sections) {
    lines.push(`[[SECTION]] ${s.title}`)
    lines.push(`[[SOURCE]] ${s.source} · ${s.source_ref}`)
    lines.push(s.content || '(空)')
    lines.push('')
  }
  return lines.join('\n').trim()
}

