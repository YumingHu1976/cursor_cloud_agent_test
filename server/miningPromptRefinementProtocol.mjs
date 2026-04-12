import { dashScopeChatCompletion, getDashScopeLlmConfig } from './llmDashScope.mjs'

/** 单次送入模型的 smelt 结果 JSON 上限（字符） */
export const REFINEMENT_MAX_SMELT_JSON_CHARS = 200000

function applyUserPromptTemplate(template, { jobId, smeltExecutionJson }) {
  return String(template || '')
    .replaceAll('{{JOB_ID}}', String(jobId || ''))
    .replaceAll('{{SMELT_EXECUTION_JSON}}', String(smeltExecutionJson ?? ''))
}

function buildEffectiveSystemPrompt(profile) {
  const base = String(profile?.systemPrompt || '').trim()
  return (
    `${base}\n\n【输出约束（协议补充）】仅输出一个 JSON 对象；不要使用 markdown 代码围栏。键名严格为 refinementMarkdown、candidateMiningPromptMarkdown、dimensionsToAdd、anglesToStrengthen、questionsToRemove、retrievalHints；后四者为 string[]，缺失时可用空数组。`
  )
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

  return {
    ok: true,
    data: {
      refinementMarkdown,
      candidateMiningPromptMarkdown,
      dimensionsToAdd: normalizeStringArray(obj.dimensionsToAdd),
      anglesToStrengthen: normalizeStringArray(obj.anglesToStrengthen),
      questionsToRemove: normalizeStringArray(obj.questionsToRemove),
      retrievalHints: normalizeStringArray(obj.retrievalHints),
    },
  }
}

/**
 * @param {{ profile: object, smeltExecution: object, jobId?: string }} input
 */
export async function runMiningPromptRefinementProtocol(input) {
  const { profile, smeltExecution, jobId } = input
  if (!profile || typeof profile.systemPrompt !== 'string' || typeof profile.userPromptTemplate !== 'string') {
    return {
      ok: false,
      status: 500,
      code: 'missing_refinement_profile',
      message: '缺少反推工艺（profile）。',
      details: { step: 'refinement_profile' },
    }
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

  const userContent = applyUserPromptTemplate(profile.userPromptTemplate, {
    jobId: jobId || '',
    smeltExecutionJson: smeltJson,
  })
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
