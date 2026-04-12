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
function buildEffectiveSystemPrompt(profile) {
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
    '\n\n【输出约束】仅输出一个 JSON 对象；键名严格为 smeltMarkdown、commonPatterns、promptGapHints、nextMiningQuestions；不要使用 markdown 代码围栏。'
  return s
}

function normalizeStringArray(v) {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x).trim()).filter(Boolean)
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
    },
  }
}

/**
 * Phase 6/7：熔炼协议（单次 LLM + JSON 解析），system/user 来自 SmeltPromptProfile。
 *
 * @param {{ jobId: string, combinedContent: string, promptProfile: object }} input
 */
export async function runMinimalSmeltProtocol(input) {
  const { jobId, combinedContent, promptProfile } = input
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
  const systemContent = buildEffectiveSystemPrompt(promptProfile)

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
