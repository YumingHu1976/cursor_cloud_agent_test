# 拆解师 v1（Prompt 资产）说明

本文件用于说明 StoryForge 当前阶段引入的“拆解师 v1 Prompt 资产”，它不是一个执行内容生成的提示词集，而是一组面向 **Prompt 资产系统** 的“分诊与拆解协议”。

## 这套拆解师 v1 是做什么的

目标：对“原始 Prompt 文本”做资产化分诊与拆解，产出结构化 JSON，供后续人工审核、候选草案管理、以及（未来）最小回流流程使用。

本轮只落地：
- 4 份 Prompt 资产（总控分诊 + 角色/模板/规则三类拆解）
- 最小统一 types/schema（用于约束结构化输出形状）
- 统一导出入口（便于被后续模块 import）
- 最小 strict parser（对 LLM 输出做 JSON 提取 + 基础字段校验）

## 有哪些 Prompt（4 份）

源码落点：`src/services/promptDecomposeV1/prompts.ts`

- 总控拆解师 Prompt：`decomposeTriagePromptV1()`
- 角色拆解协议 Prompt（AgentProfile）：`agentProfileDecomposePromptV1()`
- 模板拆解协议 Prompt（PromptTemplate）：`promptTemplateDecomposePromptV1()`
- 规则拆解协议 Prompt（ForgeRule）：`forgeRuleDecomposePromptV1()`

## schema/type 的作用

源码落点：`src/services/promptDecomposeV1/types.ts`

用于表达并复用以下最小结构：
- `DecomposeTriageResult`
- `ExtractionBasis`
- `AgentProfileCandidate` / `AgentProfileDecomposeOutput`
- `PromptTemplateCandidate` / `PromptTemplateDecomposeOutput`
- `ForgeRuleCandidate` / `ForgeRuleDecomposeOutput`
- `needs_human_confirmation`（统一存在于各协议输出中）

补充约定：
- `confidence` 约定为 0 到 1 的小数（例如 0.92），用于表达模型对判断/抽取的信心强弱。

它们的字段语义以“协议正文意图”为准，目的是让后续模块能：
- 静态 import 这些类型
- 对 LLM 输出做 parse/validate（后续再接入 strict parser）
- 在 UI 或草案管理里统一展示/流转

## 统一导出入口

源码落点：`src/services/promptDecomposeV1/index.ts`

对外导出：
- 4 个 Prompt 常量函数
- 全部 types
- strict parser 相关导出（见下节）

## strict parser（v1，最小）

源码落点：`src/services/promptDecomposeV1/parser.ts`

提供的解析函数：
- `parseDecomposeTriageResult(rawText)`
- `parseAgentProfileDecomposeOutput(rawText)`
- `parsePromptTemplateDecomposeOutput(rawText)`
- `parseForgeRuleDecomposeOutput(rawText)`

解析能力（最小但严格）：
- 支持 **纯 JSON**（直接 `JSON.parse`）
- 支持 **code fence JSON**（如 ```json ... ``` 或 ``` ... ```）
- 支持 **前后带说明文字** 时提取首个完整 JSON 对象（括号计数法，忽略字符串内部花括号与转义引号）
- 解析成功后做基础字段校验（类型/枚举/关键字段存在性）

失败行为：
- 不会 silent fallback
- 会抛出 `PromptDecomposeParseError`，错误信息包含 parser 名称、失败阶段、关键字段名（如适用）

## 本轮明确没做什么（边界）

本轮**没有**实现：
- OpenClaw 接入
- 自动搜集 / 自动入库
- 复杂 UI
- 数据库迁移
- 完整前后端联动
- 多协议调度引擎
- 平台拆解协议 / 工作流拆解协议 / 示例归纳协议

本轮也**没有**实现：
- raw_llm_output 的归档链路（parser 只做解析与校验，不负责保存 raw）
- draft/candidate 的本地存储与管理面板（只提供 prompt+types 资产）
- `merged_rule_groups` 的结构化分组表达（当前在 v1 中仅作为占位字段，后续如需要再升级为结构化对象）

## 后续如何扩展（建议方向）

当需要扩展时，建议按同一风格追加：
- `platform_rule_protocol`：平台差异与平台约束拆解
- `workflow_protocol`：多阶段、多身份、多步骤的工作流拆解
- `example_induction_protocol`：示例归纳（从大量案例中归纳模式/规则）

并在后续接入：
- strict parser（失败不落库，保留 raw）
- 候选草案对象（localStorage repo）与最小人工确认流

