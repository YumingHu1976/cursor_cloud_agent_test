export type LlmProvider = 'bailian_openai_compatible'

export type LlmMessageRole = 'system' | 'user' | 'assistant'

export type LlmMessage = {
  role: LlmMessageRole
  content: string
}

export type LlmProviderConfig = {
  provider: LlmProvider
  model: string
  temperature: number
  max_tokens: number
}

export type LlmChatRequest = {
  provider: LlmProvider
  model?: string
  temperature?: number
  max_tokens?: number
  messages: LlmMessage[]
}

export type LlmChatSuccess = {
  ok: true
  data: {
    text: string
  }
}

export type LlmChatError = {
  ok: false
  error: {
    code: string
    message: string
    upstream_status?: number
    upstream_body?: unknown
  }
}

export type LlmChatResponse = LlmChatSuccess | LlmChatError

