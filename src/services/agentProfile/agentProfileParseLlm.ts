import type { LlmMessage } from '../llm/types'
import { agentProfileParseSystemPrompt } from './agentProfileParseProtocol/systemPrompt'
import { buildAgentProfileParseTaskPrompt } from './agentProfileParseProtocol/taskPromptBuilder'
import { parseAgentProfileParseOutput } from './agentProfileParseProtocol/parser'

export function buildAgentProfileParseMessages(args: { source_prompt_text: string }): LlmMessage[] {
  return [
    { role: 'system', content: agentProfileParseSystemPrompt() },
    { role: 'user', content: buildAgentProfileParseTaskPrompt(args) },
  ]
}

export { parseAgentProfileParseOutput }

