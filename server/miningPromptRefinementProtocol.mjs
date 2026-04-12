import { dashScopeChatCompletion, getDashScopeLlmConfig } from './llmDashScope.mjs'

/** 单次送入模型的 smelt 结果 JSON 上限（字符） */
export const REFINEMENT_MAX_SMELT_JSON_CHARS = 200000
/** 旧版挖矿 prompt 注入上限（字符），超出则截断并标注 */
export const REFINEMENT_MAX_OLD_PROMPT_CHARS = 120000

function applyUserPromptTemplate(template, { jobId, smeltExecutionJson }) {
  return String(template || '')
    .replaceAll('{{JOB_ID}}', String(jobId || ''))
    .replaceAll('{{SMELT_EXECUTION_JSON}}', String(smeltExecutionJson ?? ''))
}

function buildEffectiveSystemPrompt(profile) {
  const base = String(profile?.systemPrompt || '').trim()
  return (
    `${base}\n\n【输出约束（协议补充）】仅输出一个 JSON 对象；不要使用 markdown 代码围栏。键名严格为 refinementMarkdown、candidateMiningPromptMarkdown、dimensionsToAdd、anglesToStrengthen、questionsToRemove、retrievalHints；后四者为 string[]，缺失时可用空数组。可选顶层键 promptDeltaSummary：对象，字段为 addedDimensions、strengthenedAngles、removedQuestions、keptCoreQuestions（均为 string[]）与 whyThisMutation（string）；若无法可靠给出可整键省略，不得因此输出非法 JSON。`
  )
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
}

/**
 * @param {unknown} raw
 * @returns {object | undefined}
 */
function normalizePromptDeltaSummary(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = /** @type {Record<string, unknown>} */ (raw)
  const addedDimensions = normalizeStringArray(o.addedDimensions)
  const strengthenedAngles = normalizeStringArray(o.strengthenedAngles)
  const removedQuestions = normalizeStringArray(o.removedQuestions)
  const keptCoreQuestions = normalizeStringArray(o.keptCoreQuestions)
  const whyThisMutation = typeof o.whyThisMutation === 'string' ? o.whyThisMutation.trim() : ''
  if (
    addedDimensions.length === 0 &&
    strengthenedAngles.length === 0 &&
    removedQuestions.length === 0 &&
    keptCoreQuestions.length === 0 &&
    !whyThisMutation
  ) {
    return undefined
  }
  return {
    addedDimensions,
    strengthenedAngles,
    removedQuestions,
    keptCoreQuestions,
    whyThisMutation,
  }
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
 * @returns {{ ok: true, data: object } | { ok: false, code: string, message: string }}
 */
export function parseMiningPromptRefinementModelJson(rawText) {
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
        code: 'research_refinement_json_parse_failed',
        message: `反推结果解析失败：模型输出不是合法 JSON（${hint}）。`,
      }
    }
  }

  if (!obj || typeof obj !== 'object') {
    return {
      ok: false,
      code: 'research_refinement_json_shape_failed',
      message: '反推结果解析失败：根节点须为 JSON 对象。',
    }
  }

  const refinementMarkdown = typeof obj.refinementMarkdown === 'string' ? obj.refinementMarkdown.trim() : ''
  const candidateMiningPromptMarkdown =
    typeof obj.candidateMiningPromptMarkdown === 'string' ? obj.candidateMiningPromptMarkdown.trim() : ''

  if (!refinementMarkdown) {
    return {
      ok: false,
      code: 'research_refinement_json_incomplete',
      message: '反推结果解析失败：缺少非空字段 refinementMarkdown。',
    }
  }
  if (!candidateMiningPromptMarkdown) {
    return {
      ok: false,
      code: 'research_refinement_json_incomplete',
      message: '反推结果解析失败：缺少非空字段 candidateMiningPromptMarkdown。',
    }
  }

  const promptDeltaSummary = normalizePromptDeltaSummary(obj.promptDeltaSummary)

  return {
    ok: true,
    data: {
      refinementMarkdown,
      candidateMiningPromptMarkdown,
      dimensionsToAdd: normalizeStringArray(obj.dimensionsToAdd),
      anglesToStrengthen: normalizeStringArray(obj.anglesToStrengthen),
      questionsToRemove: normalizeStringArray(obj.questionsToRemove),
      retrievalHints: normalizeStringArray(obj.retrievalHints),
      ...(promptDeltaSummary ? { promptDeltaSummary } : {}),
    },
  }
}

/**
 * @param {{
 *   profile: object
 *   smeltExecution: object
 *   jobId?: string
 *   currentMiningPresetKey: string
 *   currentMiningPromptMarkdown: string
 *   contentDimensionSchemaJson: string
 * }} input
 */
export async function runMiningPromptRefinementProtocol(input) {
  const {
    profile,
    smeltExecution,
    jobId,
    currentMiningPresetKey,
    currentMiningPromptMarkdown,
    contentDimensionSchemaJson,
  } = input
  if (!profile || typeof profile.systemPrompt !== 'string' || typeof profile.userPromptTemplate !== 'string') {
    return {
      ok: false,
      status: 500,
      code: 'missing_refinement_profile',
      message: '缺少反推工艺（profile）。',
      details: { step: 'refinement_profile' },
    }
  }

  const presetKey = String(currentMiningPresetKey || '').trim()
  if (!presetKey) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_body',
      message: 'currentMiningPresetKey 不能为空（反推须绑定一条 MiningPreset 作为旧版基线）。',
      details: { step: 'baseline_preset' },
    }
  }
  let oldPrompt = String(currentMiningPromptMarkdown || '').trim()
  if (!oldPrompt) {
    return {
      ok: false,
      status: 400,
      code: 'empty_baseline_prompt',
      message: '当前 MiningPreset 的 prompt 为空，无法作为反推基线；请先在挖矿模板库补全 prompt。',
      details: { step: 'baseline_prompt', currentMiningPresetKey: presetKey },
    }
  }
  let oldPromptTruncated = false
  if (oldPrompt.length > REFINEMENT_MAX_OLD_PROMPT_CHARS) {
    oldPrompt = oldPrompt.slice(0, REFINEMENT_MAX_OLD_PROMPT_CHARS)
    oldPromptTruncated = true
  }

  let smeltJson = ''
  try {
    smeltJson = JSON.stringify(smeltExecution ?? {}, null, 0)
  } catch {
    smeltJson = '{}'
  }
  if (smeltJson.length > REFINEMENT_MAX_SMELT_JSON_CHARS) {
    return {
      ok: false,
      status: 400,
      code: 'research_refinement_smelt_json_too_large',
      message: `smelt 结果 JSON 超过 ${REFINEMENT_MAX_SMELT_JSON_CHARS} 字符，本阶段无法送入模型。`,
      details: { step: 'size_guard', length: smeltJson.length },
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

  let schemaBlock = String(contentDimensionSchemaJson || '').trim()
  if (!schemaBlock) schemaBlock = '{}'
  if (schemaBlock.length > 120000) {
    schemaBlock = `${schemaBlock.slice(0, 119997)}...`
  }

  const templated = applyUserPromptTemplate(profile.userPromptTemplate, {
    jobId: jobId || '',
    smeltExecutionJson: smeltJson,
  })

  const userContent = [
    '【反推基线 · 系统注入（所有工艺均会收到；须在旧版上受控进化，禁止无视旧版凭空重写一套无关挖矿指令）】',
    `currentMiningPresetKey: ${presetKey}`,
    oldPromptTruncated
      ? `（旧版 prompt 已按 ${REFINEMENT_MAX_OLD_PROMPT_CHARS} 字符上限截断）`
      : '',
    '',
    '--- 当前旧版挖矿 Prompt（Markdown）---',
    oldPrompt,
    '',
    '--- 当前内容维度 schema（JSON；与本次 smelt 一致）---',
    schemaBlock,
    '',
    '--- 以下为工艺 userPromptTemplate 展开（含本次 smelt 执行结果 JSON）---',
    templated,
  ]
    .filter(Boolean)
    .join('\n')

  const systemContent = buildEffectiveSystemPrompt(profile)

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
      code: 'research_refinement_llm_upstream_failed',
      message: `模型调用失败：${msg}`,
      details: { step: 'llm_upstream' },
    }
  }

  const modelText = typeof llmOut.text === 'string' ? llmOut.text : ''
  if (!modelText.trim()) {
    return {
      ok: false,
      status: 502,
      code: 'research_refinement_llm_empty',
      message: '模型调用失败：未返回有效文本。',
      details: { step: 'llm_empty' },
    }
  }

  const parsed = parseMiningPromptRefinementModelJson(modelText)
  if (!parsed.ok) {
    return {
      ok: false,
      status: 422,
      code: parsed.code,
      message: parsed.message,
      details: { step: 'refinement_json_parse', modelTextPreview: modelText.slice(0, 500) },
    }
  }

  return { ok: true, data: parsed.data }
}
