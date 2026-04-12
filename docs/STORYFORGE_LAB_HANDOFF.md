# StoryForge Lab — 封板交接说明

面向后续接手/继续开发：短、准、与当前代码一致。

**相关文档（研究侧自进化闭环 — 系统说明与操作对账）**：`docs/story-forge-evolution-workflow.md`（与本文互补：本文偏锻造台/升格；该文偏 **CorpusSource / 熔炼 / 反推 / 候选 / benchmark / MiningPreset 草案**）。

## 1. 正式主链路（本地）

1. **Prompt 档案** → 单维提炼（`DimensionRefinement`）→ 可选生成 **规则/模板候选**（`RuleCandidateDraft` / `TemplateCandidateDraft`）。
2. 候选在 **单维提炼台** 管理状态；**已采纳（curated）** 后可填表 **显式升格** → **ForgeRule** / **PromptTemplate**。
3. **锻造台** 组装：`AgentProfile` + `PromptTemplate` + 启用的 `ForgeRule` → 预览 Prompt。

## 2. 资产类型与层次

| 层次 | 代表类型 | 存储 |
|------|----------|------|
| 正式 | `ForgeRule`, `PromptTemplate`, `AgentProfile`, `PromptArchive`, … | `storyforge.*` localStorage |
| 提炼归档 | `DimensionRefinement` | 同上 |
| 候选 | `RuleCandidateDraft`, `TemplateCandidateDraft`, `ResearchTopicCandidateDraft` | 同上 |
| 研究真源 | OpenClaw 定时任务 / runs | **远端 API**，不写入 `storyforge.*` 业务键 |

## 3. 候选状态语义（`DraftStatus`）

- **draft**：待处理  
- **curated**：已采纳（可打开升格表单）  
- **rejected**：已废弃  
- **promoted**：已升格为正式规则/模板（选题侧一般不用 `promoted`；无正式选题库）

## 4. Research 真源 vs 本地候选

- **真源**：任务与 runs 由 **OpenClaw Admin** 持有；前端仅拉取展示与控制（`researchApi` / client，封板不改协议）。
- **本地**：用户在 **定时研究** 页对**单次 run** 点「生成 * 候选」→ 写入候选 + `raw_extraction_output` 中 `research_manual` envelope（**不自动**写入、不自动升格）。

## 5. 规则 / 模板升格路径

- 入口：**单维提炼台** → 「候选管理小面板」→ 规则或模板候选卡片 → 状态选 **已采纳** → **升格为 ForgeRule / PromptTemplate（补字段）** → 确认写入。
- 写入后：正式资产带 **结构化谱系**（`promoted_from_candidate_draft_id`、`promoted_from_candidate_type`、`promoted_at`、`source_research_job_id` / `source_research_run_id` 等）；候选记 `promoted_to_formal_id` 且 `status=promoted`。
- **去重**：同一候选 id 已存在对应正式记录时，拒绝再次创建（提示中文错误）。

## 6. 用语约定（文档与 UI）

- **研究 → 本地候选**：**手动写入** / **写入候选**（非自动）。  
- **候选 → 正式规则/模板**：**显式升格**（仅已采纳 + 用户确认）。  
- 升格表单内仍会向 `rationale` / 块内容附加 **可读证据块**（与结构化字段并存，便于人工阅读）。

## 7. 明确未做项（封板外）

- 自动写入候选、自动升格、正式「选题」资产体系、复杂 lineage 引擎、旧 mining 主链路复活、OpenClaw/`researchApi` 协议改造。

---

## 附录：最小手动冒烟清单

前置：可连 OpenClaw 研究接口；至少一条研究任务、一次带 **summary** 的 run。

1. **研究 → 规则候选**  
   主导航 **「定时研究」** → 选任务 → 选中有 summary 的 run → **「生成规则候选」** → 顶部出现成功提示；可选点「前往单维提炼台」。

2. **规则候选去重**  
   同一 run 再点 **「生成规则候选」** → 应提示 **该研究 run 的规则候选已存在**，列表不重复增加。

3. **规则候选升格**  
   **「单维提炼台」** → 下方「候选管理小面板」→ **规则草案** tab → 找到该候选 → 状态改为 **已采纳（curated）** → **「升格为 ForgeRule」** → 填必填项 → **确认升格并写入**。

4. **正式规则 provenance**  
   **「规则/经验库」** → 选中刚写入的规则 → 编辑器顶部应出现 **升格来源（只读）** 信息条（含候选 id、类型、research job/run 若有）。

5. **研究 → 模板候选**  
   **「定时研究」** → 同一或另一 run → **「生成模板候选」** → 成功提示。

6. **模板候选去重**  
   同 run 再点 **「生成模板候选」** → **该研究 run 的模板候选已存在**。

7. **模板候选升格**  
   **「单维提炼台」** → **模板草案** tab → **已采纳** → **「升格为 PromptTemplate」** → 填表 → **确认升格并写入**。

8. **正式模板 provenance**  
   **「Prompt 模板库」** → 选中该模板 → 顶部 **升格来源** 条。

9. **选题候选**  
   **「定时研究」** → **「生成选题候选」** → **「研究选题候选」** 导航 → 列表/编辑 **title、summary、keywords、status**；保存后刷新仍在。

10. **资产总览谱系**  
    **「资产总览」** → 打开 **实例明细** → 分别查看 `rule_candidate_draft` / `template_candidate_draft` / `forge_rule` / `prompt_template`：应能看到 **status=promoted**、**→ 正式 id**、正式侧 **升格自候选** / **`[升格]`** label 等与谱系相关文案。
