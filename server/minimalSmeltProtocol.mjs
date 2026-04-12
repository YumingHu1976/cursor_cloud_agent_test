import { dashScopeChatCompletion, getDashScopeLlmConfig } from './llmDashScope.mjs'

/** 本阶段单次送入模型的合并正文上限（字符） */
export const SMELT_MAX_COMBINED_CHARS_FOR_LLM = 120000

function applyUserPromptTemplate(template, { jobId, combinedContent }) {
  return String(template || '')
    .replaceAll('{{JOB_ID}}', String(jobId || ''))
    .replaceAll('{{COMBINED_CONTENT}}', String(combinedContent ?? ''))
}

/**
 * @param {object} profile SmeltPromptProfile（含 systemPrompt / userPromptTemplate / analysisLayer 等）
 */
function buildContentDimensionSchemaContextBlock(schema) {
  if (!schema || typeof schema !== 'object') return ''
  const name = String(schema.name || '').trim() || schema.key || ''
  const key = String(schema.key || '').trim()
  const ver = Number(schema.version)
  const verLabel = Number.isFinite(ver) ? ver : 1
  const rawItems = Array.isArray(schema.items) ? schema.items : []
  const items = [...rawItems].sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))
  let s = `\n\n【本次内容维度 Schema（内容分析坐标系）】\n已选用：${name}（key=${key}，v${verLabel}）\n`
  s +=
    '阅读合并原矿时，请按以下维度组织你的内部推理，并在 smeltMarkdown、commonPatterns、promptGapHints、nextMiningQuestions 及（若产出）dimensionCoverageGaps / miningPromptMutations 中体现这些角度（※ 为必关注维度；不要逐条机械打勾罗列）。若输出 dimensionCoverageGaps，须点名下方维度标签或 key，说明本轮仍看不清或证据不足的是什么，禁止空泛套话（如「还可以再深入」「数据不够」）。\n'
  for (const it of items) {
    const label = String(it.label || '').trim() || it.key
    const dimKey = String(it.key || '').trim()
    const desc = String(it.description || '').trim()
    const req = it.isRequired === true ? '※必关注 ' : ''
    s += `\n${req}【${label}】（${dimKey}）\n`
    if (desc) s += `${desc}\n`
    const gq = Array.isArray(it.guidingQuestions) ? it.guidingQuestions.map((x) => String(x).trim()).filter(Boolean) : []
    if (gq.length) {
      s += '引导问题：\n'
      for (const q of gq) s += `- ${q}\n`
    }
  }
  s += '\n以上维度仅约束「看材料的角度」与输出组织，仍须严格遵守本配方的聚焦/严禁与 JSON 输出键名。'
  return s
}

function buildEffectiveSystemPrompt(profile, contentDimensionSchema) {
  const layer = String(profile?.analysisLayer || '').trim() || 'content_only'
  let s = String(profile?.systemPrompt || '').trim()
  s = `【本次分析层级（analysisLayer）】${layer}\n\n${s}`
  const foc = Array.isArray(profile?.focusInstructions) ? profile.focusInstructions.map((x) => String(x).trim()).filter(Boolean) : []
  const forb = Array.isArray(profile?.forbiddenInstructions)
    ? profile.forbiddenInstructions.map((x) => String(x).trim()).filter(Boolean)
    : []
  if (foc.length) s += '\n\n【聚焦指令】\n' + foc.map((x) => `- ${x}`).join('\n')
  if (forb.length) s += '\n\n【严禁】\n' + forb.map((x) => `- ${x}`).join('\n')
  s +=
    '\n\n【输出约束】仅输出一个 JSON 对象；不要使用 markdown 代码围栏。\n' +
    '必须包含键：smeltMarkdown（非空 string）、commonPatterns、promptGapHints、nextMiningQuestions（均为 string[]）。'
  if (contentDimensionSchema) {
    s +=
      '\n可选键 dimensionCoverageGaps：string[]，3～6 条为宜，每条一句；须结合下方「内容维度 Schema」中的维度名称说明「本轮哪里还看不清」，避免泛泛而谈。\n' +
      '可选键 miningPromptMutations：对象，字段须齐全——dimensionsToAdd、anglesToStrengthen、questionsToRemove、retrievalHints（均为 string[]，仅内容向）；' +
      'candidatePromptMarkdown（string，给人看的下一轮「内容向」挖矿 prompt 草案，用 Markdown 段落即可，不要写成接口 JSON）。' +
      'retrievalHints 只写资料类型或讨论形态（如长评、盘点文、角色分析、情绪讨论、传播切片讨论、平台评论区高赞讨论），禁止技术搜集方法、接口来源、埋点字段等。\n' +
      '若对可选键无把握，可省略 dimensionCoverageGaps / miningPromptMutations，或给出空数组 / 各数组为空且 candidatePromptMarkdown 为空串。'
    s += buildContentDimensionSchemaContextBlock(contentDimensionSchema)
  }
  return s
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

/**
 * @param {unknown} raw
 * @returns {{ dimensionsToAdd: string[], anglesToStrengthen: string[], questionsToRemove: string[], retrievalHints: string[], candidatePromptMarkdown: string }}
 */
function normalizeMiningPromptMutations(raw) {
  const empty = {
    dimensionsToAdd: [],
    anglesToStrengthen: [],
    questionsToRemove: [],
    retrievalHints: [],
    candidatePromptMarkdown: '',
  }
  if (raw === undefined || raw === null) return empty
  if (typeof raw !== 'object' || Array.isArray(raw)) return empty
  const o = /** @type {Record<string, unknown>} */ (raw)
  return {
    dimensionsToAdd: normalizeStringArray(o.dimensionsToAdd),
    anglesToStrengthen: normalizeStringArray(o.anglesToStrengthen),
    questionsToRemove: normalizeStringArray(o.questionsToRemove),
    retrievalHints: normalizeStringArray(o.retrievalHints),
    candidatePromptMarkdown: typeof o.candidatePromptMarkdown === 'string' ? o.candidatePromptMarkdown.trim() : '',
  }
}

function miningPromptMutationsIsEffectivelyEmpty(m) {
  if (!m) return true
  return (
    m.dimensionsToAdd.length === 0 &&
    m.anglesToStrengthen.length === 0 &&
    m.questionsToRemove.length === 0 &&
    m.retrievalHints.length === 0 &&
    !String(m.candidatePromptMarkdown || '').trim()
  )
}

function extractLikelyJsonObject(s) {
  const t = String(s || '').trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return t
  return t.slice(start, end + 1)
}

function stripMarkdownFence(s) {
  let t = String(s || '').trim()
  const re = /^```(?:json)?\s*([\s\S]*?)```$/im
  const m = t.match(re)
  if (m) t = m[1].trim()
  return t
}

/**
 * 解析模型输出为最小熔炼草案字段。
 * @returns {{ ok: true, data: object } | { ok: false, code: string, message: string }}
 */
export function parseMinimalSmeltModelJson(rawText) {
  let sliced = stripMarkdownFence(rawText)
  let obj
  try {
    obj = JSON.parse(sliced)
  } catch {
    try {
      obj = JSON.parse(extractLikelyJsonObject(sliced))
    } catch (e2) {
      const hint = e2 instanceof Error ? e2.message : String(e2)
      return {
        ok: false,
        code: 'research_smelt_json_parse_failed',
        message: `熔炼结果解析失败：模型输出不是合法 JSON（${hint}）。`,
      }
    }
  }

  if (!obj || typeof obj !== 'object') {
    return {
      ok: false,
      code: 'research_smelt_json_shape_failed',
      message: '熔炼结果解析失败：根节点须为 JSON 对象。',
    }
  }

  const smeltMarkdown = typeof obj.smeltMarkdown === 'string' ? obj.smeltMarkdown.trim() : ''
  const commonPatterns = normalizeStringArray(obj.commonPatterns)
  const promptGapHints = normalizeStringArray(obj.promptGapHints)
  const nextMiningQuestions = normalizeStringArray(obj.nextMiningQuestions)
  const dimensionCoverageGaps = normalizeStringArray(obj.dimensionCoverageGaps)
  const miningNorm = normalizeMiningPromptMutations(obj.miningPromptMutations)
  const miningPromptMutations = miningPromptMutationsIsEffectivelyEmpty(miningNorm) ? undefined : miningNorm

  if (!smeltMarkdown) {
    return {
      ok: false,
      code: 'research_smelt_json_incomplete',
      message: '熔炼结果解析失败：缺少非空字段 smeltMarkdown。',
    }
  }

  return {
    ok: true,
    data: {
      smeltMarkdown,
      commonPatterns,
      promptGapHints,
      nextMiningQuestions,
      dimensionCoverageGaps,
      ...(miningPromptMutations ? { miningPromptMutations } : {}),
    },
  }
}

/**
 * Phase 6/7：熔炼协议（单次 LLM + JSON 解析），system/user 来自 SmeltPromptProfile。
 *
 * @param {{ jobId: string, combinedContent: string, promptProfile: object, contentDimensionSchema?: object }} input
 */
export async function runMinimalSmeltProtocol(input) {
  const { jobId, combinedContent, promptProfile, contentDimensionSchema } = input
  if (!promptProfile || typeof promptProfile.systemPrompt !== 'string' || typeof promptProfile.userPromptTemplate !== 'string') {
    return {
      ok: false,
      status: 500,
      code: 'missing_smelt_prompt_profile',
      message: '缺少熔炼 Prompt 配方（promptProfile）。',
      details: { step: 'smelt_prompt_profile' },
    }
  }
  const body = String(combinedContent ?? '')
  if (body.length > SMELT_MAX_COMBINED_CHARS_FOR_LLM) {
    return {
      ok: false,
      status: 400,
      code: 'research_smelt_combined_too_large_for_llm',
      message: `合并正文超过 ${SMELT_MAX_COMBINED_CHARS_FOR_LLM} 字符，本阶段无法送入模型。`,
      details: { step: 'size_guard', combinedLength: body.length, limit: SMELT_MAX_COMBINED_CHARS_FOR_LLM },
    }
  }

  const cfg = getDashScopeLlmConfig()
  if (!cfg.ok) {
    return {
      ok: false,
      status: 400,
      code: cfg.code,
      message: cfg.message,
      details: { step: 'llm_config' },
    }
  }

  const userContent = applyUserPromptTemplate(promptProfile.userPromptTemplate, { jobId, combinedContent: body })
  const systemContent = buildEffectiveSystemPrompt(promptProfile, contentDimensionSchema)

  let llmOut
  try {
    llmOut = await dashScopeChatCompletion(
      { apiKey: cfg.apiKey, baseURL: cfg.baseURL, model: cfg.model },
      {
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: userContent },
        ],
        temperature: 0.2,
        max_tokens: 8192,
      },
    )
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      status: 502,
      code: 'research_smelt_llm_upstream_failed',
      message: `模型调用失败：${msg}`,
      details: { step: 'llm_upstream' },
    }
  }

  const modelText = typeof llmOut.text === 'string' ? llmOut.text : ''
  if (!modelText.trim()) {
    return {
      ok: false,
      status: 502,
      code: 'research_smelt_llm_empty',
      message: '模型调用失败：未返回有效文本。',
      details: { step: 'llm_empty' },
    }
  }

  const parsed = parseMinimalSmeltModelJson(modelText)
  if (!parsed.ok) {
    return {
      ok: false,
      status: 422,
      code: parsed.code,
      message: parsed.message,
      details: { step: 'smelt_json_parse', modelTextPreview: modelText.slice(0, 500) },
    }
  }

  return { ok: true, data: parsed.data }
}
