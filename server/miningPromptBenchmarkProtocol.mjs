import { randomUUID } from 'node:crypto'
import { dashScopeChatCompletion, getDashScopeLlmConfig } from './llmDashScope.mjs'

const MAX_SMELT_JSON_CHARS = 200000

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

function parseSampleVerdictJson(rawText) {
  let sliced = stripMarkdownFence(rawText)
  let obj
  try {
    obj = JSON.parse(sliced)
  } catch {
    try {
      obj = JSON.parse(extractLikelyJsonObject(sliced))
    } catch {
      return {
        ok: false,
        verdict: 'mixed',
        notes: `模型输出无法解析为 JSON，原文摘要：${String(rawText).slice(0, 200)}`,
        score: undefined,
      }
    }
  }
  if (!obj || typeof obj !== 'object') {
    return { ok: false, verdict: 'mixed', notes: '根节点非对象', score: undefined }
  }
  const v = String(obj.verdict || '').trim().toLowerCase()
  const verdict = v === 'weak' || v === 'strong' || v === 'mixed' ? v : 'mixed'
  const notes = typeof obj.notes === 'string' ? obj.notes.trim() : String(obj.notes || '').trim() || '（无说明）'
  let score
  if (obj.score !== undefined && obj.score !== null) {
    const n = Number(obj.score)
    if (Number.isFinite(n)) {
      const r = Math.round(n)
      if (r >= 1 && r <= 5) score = r
    }
  }
  return { ok: true, verdict, notes, score }
}

function buildSystemPrompt() {
  return [
    '你是「内容向挖矿 Prompt」评测助手。',
    '只评判候选 Prompt 是否更聚焦内容层、更少空泛话术、更能覆盖样本中的关键内容维度。',
    '禁止输出技术/产品/工程/接口/架构/部署类建议；禁止将「会写 PRD」等泛能力当成更好的内容挖矿 prompt。',
    '用户消息中会附带评测说明、单条 smelt 样本 JSON、候选挖矿 Prompt；请严格按说明仅输出一个 JSON 对象。',
  ].join('\n')
}

function buildUserContent({ evaluationPrompt, smeltExecutionJson, candidateMarkdown }) {
  return [
    '【评测说明】',
    String(evaluationPrompt || '').trim(),
    '',
    '【单条 smelt 样本 JSON】',
    String(smeltExecutionJson || '').trim(),
    '',
    '【候选挖矿 Prompt Markdown】',
    String(candidateMarkdown || '').trim(),
    '',
    '请仅输出 JSON：{"verdict":"weak|mixed|strong","notes":"string","score":1到5的整数}',
  ].join('\n')
}

function aggregateRecommendation(sampleResults) {
  const n = sampleResults.length
  if (!n) return { recommendation: 'hold', averageScore: undefined }
  let strong = 0
  let weak = 0
  const scores = []
  for (const r of sampleResults) {
    if (r.verdict === 'strong') strong++
    else if (r.verdict === 'weak') weak++
    if (typeof r.score === 'number' && r.score >= 1 && r.score <= 5) scores.push(r.score)
  }
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined
  let recommendation = 'review'
  if (strong / n >= 0.67) recommendation = 'publishable'
  else if (weak / n > 0.5 || strong === 0) recommendation = 'hold'
  return { recommendation, averageScore: avg }
}

function buildSummaryMarkdown({ benchmarkSetName, sampleResults, recommendation, averageScore }) {
  const lines = [
    `## Benchmark 汇总`,
    `- 基准集：${benchmarkSetName || '（未命名）'}`,
    `- 推荐结论：${recommendation}`,
  ]
  if (averageScore !== undefined) lines.push(`- 均分（1–5）：${averageScore.toFixed(2)}`)
  lines.push('', '### 分样本', '')
  for (const s of sampleResults) {
    lines.push(`- **${s.label}**（${s.verdict}${typeof s.score === 'number' ? `，${s.score}/5` : ''}）：${s.notes}`)
  }
  return lines.join('\n')
}

/**
 * @param {{ candidate: object, benchmarkSet: object }} input
 * @returns {Promise<{ ok: true, run: object } | { ok: false, status: number, code: string, message: string, details?: object }>}
 */
export async function executeMiningPromptBenchmark(input) {
  const { candidate, benchmarkSet } = input
  if (!candidate || !benchmarkSet) {
    return { ok: false, status: 400, code: 'invalid_input', message: '缺少 candidate 或 benchmarkSet。' }
  }
  const samples = Array.isArray(benchmarkSet.samples) ? benchmarkSet.samples : []
  if (!samples.length) {
    return { ok: false, status: 400, code: 'empty_benchmark', message: '基准集无样本。' }
  }

  const cfg = getDashScopeLlmConfig()
  if (!cfg.ok) {
    return { ok: false, status: 400, code: cfg.code, message: cfg.message, details: { step: 'llm_config' } }
  }

  const candidateMarkdown = String(candidate.candidateMiningPromptMarkdown || '').trim()
  if (!candidateMarkdown) {
    return { ok: false, status: 400, code: 'empty_candidate_prompt', message: '候选 Prompt 为空。' }
  }

  const evaluationPrompt = String(benchmarkSet.evaluationPrompt || '').trim()
  if (!evaluationPrompt) {
    return { ok: false, status: 400, code: 'empty_evaluation_prompt', message: '基准集 evaluationPrompt 为空。' }
  }

  const sampleResults = []

  for (const sample of samples) {
    const smeltJson = String(sample.smeltExecutionJson || '').trim()
    if (smeltJson.length > MAX_SMELT_JSON_CHARS) {
      sampleResults.push({
        sampleId: String(sample.id || ''),
        label: String(sample.label || sample.id || ''),
        verdict: 'weak',
        notes: `样本 JSON 超过 ${MAX_SMELT_JSON_CHARS} 字符，已跳过模型调用。`,
        score: undefined,
      })
      continue
    }

    let llmOut
    try {
      llmOut = await dashScopeChatCompletion(
        { apiKey: cfg.apiKey, baseURL: cfg.baseURL, model: cfg.model },
        {
          messages: [
            { role: 'system', content: buildSystemPrompt() },
            {
              role: 'user',
              content: buildUserContent({
                evaluationPrompt,
                smeltExecutionJson: smeltJson,
                candidateMarkdown,
              }),
            },
          ],
          temperature: 0.15,
          max_tokens: 2048,
        },
      )
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      sampleResults.push({
        sampleId: String(sample.id || ''),
        label: String(sample.label || sample.id || ''),
        verdict: 'mixed',
        notes: `模型调用失败：${msg}`,
        score: undefined,
      })
      continue
    }

    const modelText = typeof llmOut.text === 'string' ? llmOut.text : ''
    const parsed = parseSampleVerdictJson(modelText)
    sampleResults.push({
      sampleId: String(sample.id || ''),
      label: String(sample.label || sample.id || ''),
      verdict: parsed.verdict,
      notes: parsed.notes,
      score: parsed.score,
    })
  }

  const { recommendation, averageScore } = aggregateRecommendation(sampleResults)
  const passedSampleCount = sampleResults.filter((r) => r.verdict === 'strong' || r.verdict === 'mixed').length
  const summaryMarkdown = buildSummaryMarkdown({
    benchmarkSetName: benchmarkSet.name,
    sampleResults,
    recommendation,
    averageScore,
  })

  const runId = `mbr_${randomUUID().replace(/-/g, '')}`
  const run = {
    id: runId,
    runType: 'benchmark_run',
    runId,
    candidateKey: String(candidate.key || '').trim(),
    benchmarkSetKey: String(benchmarkSet.key || '').trim(),
    summaryMarkdown,
    recommendation,
    ...(averageScore !== undefined ? { averageScore } : {}),
    sampleResults,
    createdAt: new Date().toISOString(),
  }

  return { ok: true, run, passedSampleCount, sampleCount: sampleResults.length }
}
