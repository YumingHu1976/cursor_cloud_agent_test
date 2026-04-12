import { dashScopeChatCompletion, getDashScopeLlmConfig } from './llmDashScope.mjs'

/** 本阶段单次送入模型的合并正文上限（字符） */
export const SMELT_MAX_COMBINED_CHARS_FOR_LLM = 120000

const SYSTEM_PROMPT = `你是「原矿熔炼」助手。用户会提供多篇研究报告正文的合并文本（Markdown，可能含 <!-- smelt-file:... --> 标记）。

你的任务（务必基于原文，勿编造事实）：
1. 提炼多篇文本中重复出现的主题、用语、结构或结论共性；
2. 指出若用单一挖矿 prompt 去覆盖这类题时，可能遗漏的角度（仅作缺口提示，不要做正式 Prompt 改写）；
3. 列出下一轮值得向数据源继续追问的具体问题。

你必须只输出一个 JSON 对象，不要输出任何 JSON 之外的文字（不要 markdown 代码围栏）。JSON 键名与类型必须完全一致：
{"smeltMarkdown":"string","commonPatterns":["string"],"promptGapHints":["string"],"nextMiningQuestions":["string"]}

要求：
- smeltMarkdown：一段给人看的 Markdown 摘要（可用 ## 小标题），简要总结本次熔炼；
- 三个数组各 3～8 条为宜，每条一句、简短；
- 不确定的内容放进 promptGapHints，不要写进 smeltMarkdown 当作确定事实。`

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
 * Phase 6：固定最小熔炼协议（单次 LLM + JSON 解析）。
 *
 * @param {{ jobId: string, combinedContent: string }} input
 */
export async function runMinimalSmeltProtocol(input) {
  const { jobId, combinedContent } = input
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

  const userContent = `jobId: ${jobId}

以下是合并后的原矿正文（含文件标记）。请严格按系统说明只输出 JSON：

---
${body}
---`

  let llmOut
  try {
    llmOut = await dashScopeChatCompletion(
      { apiKey: cfg.apiKey, baseURL: cfg.baseURL, model: cfg.model },
      {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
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
