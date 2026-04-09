import type { LlmChatRequest, LlmChatResponse } from './types'

export async function chat(req: LlmChatRequest): Promise<LlmChatResponse> {
  const resp = await fetch('/api/llm/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
  })

  const text = await resp.text()
  try {
    return JSON.parse(text) as LlmChatResponse
  } catch {
    return {
      ok: false,
      error: {
        code: 'invalid_proxy_response',
        message: '代理层返回了非 JSON 响应。',
        upstream_status: resp.status,
        upstream_body: text,
      },
    }
  }
}

