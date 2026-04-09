import type { LlmProviderConfig } from './types'

export function defaultBailianConfig(): LlmProviderConfig {
  return {
    provider: 'bailian_openai_compatible',
    model: '',
    temperature: 0.7,
    max_tokens: 1024,
  }
}

