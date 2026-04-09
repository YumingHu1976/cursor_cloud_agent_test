import React from 'react'

type SectionProps = {
  title: string
  children: React.ReactNode
}

function Section(props: SectionProps) {
  return (
    <section style={{ border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, padding: 16 }}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>{props.title}</div>
      <div style={{ fontSize: 13, lineHeight: 1.55, opacity: 0.92 }}>{props.children}</div>
    </section>
  )
}

function Tag(props: { children: React.ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '2px 8px',
        borderRadius: 999,
        border: '1px solid rgba(255,255,255,0.16)',
        background: 'rgba(255,255,255,0.06)',
        fontSize: 12,
        marginRight: 8,
        marginBottom: 8,
      }}
    >
      {props.children}
    </span>
  )
}

export default function StoryForgeObjectLayerSummaryCanvas() {
  return (
    <div
      style={{
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, "Apple Color Emoji", "Segoe UI Emoji"',
        padding: 20,
        color: 'rgba(255,255,255,0.92)',
        background: 'linear-gradient(180deg, rgba(255,255,255,0.06), rgba(255,255,255,0.02))',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800 }}>StoryForge 对象层最小资产组装能力阶段总结</div>
          <div style={{ marginTop: 6, fontSize: 13, opacity: 0.75 }}>
            阶段封板点：AgentProfile × PromptTemplate × ForgeRule（最小资产链已立住）
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: 12, opacity: 0.7 }}>
          <div>范围：Phase 1-3</div>
          <div>原则：最小收敛 / 弱关联 / 人工裁决权</div>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <Tag>AgentProfile 可解析/可保存</Tag>
        <Tag>PromptTemplate 可绑定 1 个 AgentProfile</Tag>
        <Tag>PromptTemplate 可挂若干 ForgeRule</Tag>
      </div>

      <div style={{ marginTop: 18, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <Section title="已完成（封板结论）">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>
              <b>Phase 1</b>：原始角色 prompt → LLM 解析 → 预填草稿 → 人工应用到表单 → 本地保存（解析失败可见且不污染）
            </li>
            <li>
              <b>Phase 2</b>：PromptTemplate 增加 <code>agent_profile_id?: string</code>，编辑页下拉绑定 1 个 AgentProfile，可保存/回显
            </li>
            <li>
              <b>Phase 3</b>：PromptTemplate 增加 <code>default_rule_ids?: string[]</code>，编辑页可多选默认规则，可保存/回显，列表最小可见
            </li>
          </ul>
        </Section>

        <Section title="当前最小可用闭环（你现在能怎么用）">
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>在“身份模板库”粘贴角色 prompt → 智能解析 → 生成预填草稿 → 人工应用并调整 → 保存</li>
            <li>在“规则/经验库”创建若干 ForgeRule（触发/内容/风险等）</li>
            <li>在“Prompt 模板库”创建模板结构块，并绑定默认身份 + 多条默认规则</li>
            <li>回到锻造台选择模板/身份/启用规则进行组装预览（预览引擎不扩展，本阶段以最小可见为准）</li>
          </ol>
        </Section>

        <Section title="明确没做什么（边界保持）">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            <li>未做：多角色绑定 / 优先级 / 继承 / 推荐 / 分类优化</li>
            <li>未做：规则优先级、冲突解决、动态编排、自动启停、规则推荐</li>
            <li>未做：PromptTemplate 自动组装预览引擎（不做 DSL / engine）</li>
            <li>未做：WorkflowNodeProfile（避免引出节点枚举/UI/接线/对接等发散）</li>
          </ul>
        </Section>

        <Section title="对象关系（最小弱关联）">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10 }}>
            <div>
              <div style={{ fontWeight: 700 }}>AgentProfile（专业身份约束器）</div>
              <div style={{ opacity: 0.8, marginTop: 2 }}>
                被 PromptTemplate 以 <code>agent_profile_id</code> 单选引用
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 700 }}>PromptTemplate（任务执行框架）</div>
              <div style={{ opacity: 0.8, marginTop: 2 }}>
                结构块 + 默认角色（单选）+ 默认规则（多选 id 列表）
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 700 }}>ForgeRule（经验约束资产）</div>
              <div style={{ opacity: 0.8, marginTop: 2 }}>
                被 PromptTemplate 以 <code>default_rule_ids[]</code> 弱关联
              </div>
            </div>
          </div>
        </Section>
      </div>

      <div style={{ marginTop: 14 }}>
        <Section title="下一阶段建议（不在本阶段实现）">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <div style={{ fontWeight: 800 }}>建议优先：真实使用验证</div>
              <div style={{ opacity: 0.85, marginTop: 6 }}>
                先用“角色 + 模板 + 规则”的最小资产链跑一轮真实业务样例，验证字段是否够用、是否需要更细的块/规则位置语义。
              </div>
            </div>
            <div>
              <div style={{ fontWeight: 800 }}>若必须推进：Phase 4 只做轻建模</div>
              <div style={{ opacity: 0.85, marginTop: 6 }}>
                仅新增 <code>WorkflowNodeProfile</code> 的 type/repo/createEmpty/normalize，不强开页面；避免引出工作流图与对接的工程化发散。
              </div>
            </div>
          </div>
        </Section>
      </div>
    </div>
  )
}

