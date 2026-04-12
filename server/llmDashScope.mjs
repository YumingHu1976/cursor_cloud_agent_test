import OpenAI from 'openai'

const DEFAULT_DASHSCOPE_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1'

export function resolveDashScopeBaseURL() {
  const raw = String(
    process.env.DASHSCOPE_BASE_URL || process.env.BAILIAN_BASE_URL || '',
  ).trim()
  if (!raw) return DEFAULT_DASHSCOPE_BASE_URL
  let u = raw.replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(u)) u = `https://${u.replace(/^\/+/, '')}`
  return u
}

export function resolveDashScopeModel(explicitModel) {
  const m = String(explicitModel || '').trim()
  if (m) return m
  return (
    String(process.env.DASHSCOPE_MODEL || '').trim() ||
    String(process.env.BAILIAN_MODEL || '').trim() ||
    'qwen-plus'
  )
}

/**
 * @returns {{ ok: true, apiKey: string, baseURL: string, model: string } | { ok: false, code: string, message: string }}
 */
export function getDashScopeLlmConfig() {
  const apiKey = String(
    process.env.DASHSCOPE_API_KEY || process.env.BAILIAN_API_KEY || '',
  ).trim()
  if (!apiKey) {
    return {
      ok: false,
      code: 'missing_api_key',
      message:
        '未配置 DASHSCOPE_API_KEY（或 BAILIAN_API_KEY），无法执行熔炼草案。请在服务端 .env.local 中配置。',
    }
  }
  return {
    ok: true,
    apiKey,
    baseURL: resolveDashScopeBaseURL(),
    model: resolveDashScopeModel(),
  }
}

/**
 * @param {{ apiKey: string, baseURL: string, model: string }} cfg
 * @param {{ messages: { role: string, content: string }[], temperature?: number, max_tokens?: number }} opts
 */
export async function dashScopeChatCompletion(cfg, opts) {
  const client = new OpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL })
  const upstream = await client.chat.completions.create({
    model: cfg.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.max_tokens ?? 8192,
  })
  const text = upstream?.choices?.[0]?.message?.content ?? ''
  return { ok: true, text, raw: upstream }
}
