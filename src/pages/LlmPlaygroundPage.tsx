import { useMemo, useState } from 'react'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { LLM_PLAYGROUND_DRAFT_KEY } from '../lib/assetRegistry'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'
import type { LlmChatResponse, LlmMessage, LlmProviderConfig } from '../services/llm/types'
import {
  PromptDecomposeParseError,
  agentProfileDecomposePromptV1,
  decomposeTriagePromptV1,
  forgeRuleDecomposePromptV1,
  parseAgentProfileDecomposeOutput,
  parseDecomposeTriageResult,
  parseForgeRuleDecomposeOutput,
  parsePromptTemplateDecomposeOutput,
  promptTemplateDecomposePromptV1,
} from '../services/promptDecomposeV1'

const DRAFT_KEY = LLM_PLAYGROUND_DRAFT_KEY
const LATEST_ASSEMBLED_PROMPT_KEY = 'storyforge.latestAssembledPrompt.v1'

type PlaygroundDraft = {
  config: LlmProviderConfig
  systemPrompt: string
  userInput: string
}

export function LlmPlaygroundPage(props: { onBackToForge: () => void }) {
  const [draft, setDraft] = useLocalStorageJsonState<PlaygroundDraft>(DRAFT_KEY, {
    config: defaultBailianConfig(),
    systemPrompt: '',
    userInput: '',
  })

  const [loading, setLoading] = useState(false)
  const [resp, setResp] = useState<LlmChatResponse | null>(null)

  type DecomposeProtocolId = 'triage' | 'agent_profile' | 'prompt_template' | 'forge_rule'
  const [decomposeProtocol, setDecomposeProtocol] = useState<DecomposeProtocolId>('triage')
  const [decomposeInput, setDecomposeInput] = useState('')
  const [decomposeLoading, setDecomposeLoading] = useState(false)
  const [decomposeRaw, setDecomposeRaw] = useState<string | null>(null)
  const [decomposeParsed, setDecomposeParsed] = useState<unknown | null>(null)
  const [decomposeErr, setDecomposeErr] = useState<string | null>(null)
  const [decomposeUsedSystem, setDecomposeUsedSystem] = useState<string | null>(null)
  const [decomposeUsedUser, setDecomposeUsedUser] = useState<string | null>(null)

  const autoSystemPrompt = useMemo(() => {
    if (draft.systemPrompt.trim()) return draft.systemPrompt
    try {
      return localStorage.getItem(LATEST_ASSEMBLED_PROMPT_KEY) || ''
    } catch {
      return ''
    }
  }, [draft.systemPrompt])

  const send = async () => {
    const system = autoSystemPrompt.trim()
    const user = draft.userInput.trim()
    const cfg = draft.config

    const messages: LlmMessage[] = []
    if (system) messages.push({ role: 'system', content: system })
    if (user) messages.push({ role: 'user', content: user })

    setLoading(true)
    setResp(null)
    try {
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: cfg.temperature,
        max_tokens: cfg.max_tokens,
        messages,
      })
      setResp(r)
    } finally {
      setLoading(false)
    }
  }

  const runDecompose = async () => {
    const cfg = draft.config
    const input = decomposeInput.trim()
    if (!input) return

    const system =
      decomposeProtocol === 'triage'
        ? decomposeTriagePromptV1()
        : decomposeProtocol === 'agent_profile'
          ? agentProfileDecomposePromptV1()
          : decomposeProtocol === 'prompt_template'
            ? promptTemplateDecomposePromptV1()
            : forgeRuleDecomposePromptV1()

    const user = input
    const messages: LlmMessage[] = [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ]

    setDecomposeLoading(true)
    setDecomposeErr(null)
    setDecomposeRaw(null)
    setDecomposeParsed(null)
    setDecomposeUsedSystem(system)
    setDecomposeUsedUser(user)
    try {
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: cfg.temperature,
        max_tokens: cfg.max_tokens,
        messages,
      })
      if (!r.ok) {
        setDecomposeErr(`LLM 调用失败：${r.error.code} · ${r.error.message}`)
        return
      }

      setDecomposeRaw(r.data.text || '')
      try {
        const parsed =
          decomposeProtocol === 'triage'
            ? parseDecomposeTriageResult(r.data.text || '')
            : decomposeProtocol === 'agent_profile'
              ? parseAgentProfileDecomposeOutput(r.data.text || '')
              : decomposeProtocol === 'prompt_template'
                ? parsePromptTemplateDecomposeOutput(r.data.text || '')
                : parseForgeRuleDecomposeOutput(r.data.text || '')
        setDecomposeParsed(parsed)
      } catch (e) {
        if (e instanceof PromptDecomposeParseError) {
          setDecomposeErr([e.message, e.details ? `\n\n${e.details}` : null].filter(Boolean).join(''))
          return
        }
        setDecomposeErr(e instanceof Error ? e.message : String(e))
      }
    } finally {
      setDecomposeLoading(false)
    }
  }

  const playgroundModeDescription = useMemo(
    () =>
      '当前模式：联通测试 + 拆解师调试（下方「拆解师 v1」解析结果为页面内存，不写入规则/模板/草案库）',
    [],
  )

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="LLM 测试台（PlaygroundDraft + 临时拆解）"
        storageKey={DRAFT_KEY}
        inventoryLine="PlaygroundDraft：保存模型配置与输入；拆解师运行结果不入库。"
        modeDescription={playgroundModeDescription}
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">LLM 测试台（百炼接入骨架）</div>
          <div className="mt-1 text-sm text-white/60">
            前端 → 本地代理 <code>/api/llm/chat</code> → 百炼 OpenAI-compatible Chat Completions
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">基础配置</div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <FieldText
            label="provider（固定百炼兼容接口）"
            value="bailian_openai_compatible"
            readOnly
          />
          <FieldText
            label="model name（可选，留空则走服务端 DASHSCOPE_MODEL 默认）"
            value={draft.config.model}
            onChange={(v) =>
              setDraft((prev) => ({ ...prev, config: { ...prev.config, model: v } }))
            }
            placeholder="例如：qwen-plus（占位，本轮不验证真实可用）"
          />
          <FieldNumber
            label="temperature"
            value={draft.config.temperature}
            onChange={(v) =>
              setDraft((prev) => ({ ...prev, config: { ...prev.config, temperature: v } }))
            }
          />
          <FieldNumber
            label="max_tokens"
            value={draft.config.max_tokens}
            onChange={(v) =>
              setDraft((prev) => ({ ...prev, config: { ...prev.config, max_tokens: v } }))
            }
          />
        </div>
        <div className="mt-3 text-xs text-white/50">
          注意：API Key 不会出现在前端；由本地代理层通过环境变量读取。
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">拆解师 v1 调试入口（promptDecomposeV1）</div>
            <div className="mt-1 text-xs text-white/60">
              输入原始 Prompt 文本 → 选择协议 → 运行 → 查看 raw 与 parser 结果（不入库、不保存）
            </div>
          </div>
          <button
            type="button"
            onClick={runDecompose}
            disabled={decomposeLoading || !decomposeInput.trim()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
          >
            {decomposeLoading ? '运行中…' : '运行'}
          </button>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div className="space-y-3">
            <label className="block space-y-2">
              <div className="text-xs text-white/70">协议</div>
              <select
                value={decomposeProtocol}
                onChange={(e) => setDecomposeProtocol(e.target.value as any)}
                className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              >
                <option value="triage">triage（总控拆解师）</option>
                <option value="agent_profile">agent_profile（AgentProfile 拆解）</option>
                <option value="prompt_template">prompt_template（PromptTemplate 拆解）</option>
                <option value="forge_rule">forge_rule（ForgeRule 拆解）</option>
              </select>
            </label>

            <label className="block space-y-2">
              <div className="text-xs text-white/70">原始 Prompt 文本</div>
              <textarea
                value={decomposeInput}
                onChange={(e) => setDecomposeInput(e.target.value)}
                rows={10}
                className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
                placeholder="粘贴原始 Prompt 全文（仅原文）"
              />
            </label>

            <details className="rounded-md border border-white/10 bg-black/20 p-3">
              <summary className="cursor-pointer text-xs text-white/70">查看本次使用的 system/user prompt</summary>
              <div className="mt-3 space-y-3">
                <div>
                  <div className="text-[11px] font-semibold text-white/80">system</div>
                  <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{decomposeUsedSystem || '(空)'}
                  </pre>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-white/80">user</div>
                  <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{decomposeUsedUser || '(空)'}
                  </pre>
                </div>
              </div>
            </details>
          </div>

          <div className="space-y-3">
            <div className="rounded-md border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/85">当前协议</div>
              <div className="mt-1 text-sm text-white/80">{decomposeProtocol}</div>
            </div>

            <div className="rounded-md border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/85">raw output</div>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{decomposeRaw ?? '(空)'}
              </pre>
            </div>

            <div className="rounded-md border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/85">parsed result</div>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{decomposeParsed ? JSON.stringify(decomposeParsed, null, 2) : '(空)'}
              </pre>
            </div>

            {decomposeErr && (
              <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
                <div className="font-semibold">parse error</div>
                <div className="mt-1 whitespace-pre-wrap">{decomposeErr}</div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold">Prompt</div>
            <button
              type="button"
              onClick={() => {
                try {
                  const latest = localStorage.getItem(LATEST_ASSEMBLED_PROMPT_KEY) || ''
                  setDraft((prev) => ({ ...prev, systemPrompt: latest }))
                } catch {
                  // ignore
                }
              }}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/80 hover:bg-white/10"
              title="从锻造台最新 Prompt 带入 System Prompt"
            >
              从锻造台带入
            </button>
          </div>

          <label className="mt-3 block space-y-2">
            <div className="text-xs text-white/70">System Prompt</div>
            <textarea
              value={autoSystemPrompt}
              onChange={(e) => setDraft((prev) => ({ ...prev, systemPrompt: e.target.value }))}
              rows={10}
              className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
              placeholder="可从 Prompt 锻造台一键带入"
            />
          </label>

          <label className="mt-3 block space-y-2">
            <div className="text-xs text-white/70">User Input</div>
            <textarea
              value={draft.userInput}
              onChange={(e) => setDraft((prev) => ({ ...prev, userInput: e.target.value }))}
              rows={6}
              className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              placeholder="输入你的问题或任务指令"
            />
          </label>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={send}
              disabled={loading || !draft.userInput.trim()}
              className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
            >
              {loading ? '发送中…' : '发送'}
            </button>
            <div className="text-xs text-white/50">
              未配置 key 时应返回明确错误（结构联通测试要求）
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">输出</div>
          <div className="mt-3 space-y-3">
            {!resp && !loading && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                还没有输出。填写 model、User Input 后点击发送。
              </div>
            )}

            {loading && (
              <div className="rounded-md border border-white/10 bg-black/20 p-4 text-sm text-white/70">
                请求中，请稍候…
              </div>
            )}

            {resp && resp.ok && (
              <pre className="max-h-[520px] overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-sm text-white/85">
{resp.data.text || '(空)'}
              </pre>
            )}

            {resp && !resp.ok && (
              <div className="rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-100">
                <div className="font-semibold">错误：{resp.error.code}</div>
                <div className="mt-1">{resp.error.message}</div>
                {resp.error.upstream_status != null && (
                  <div className="mt-2 text-xs opacity-80">
                    upstream_status: {resp.error.upstream_status}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

function FieldText(props: {
  label: string
  value: string
  onChange?: (v: string) => void
  placeholder?: string
  readOnly?: boolean
}) {
  return (
    <label className="block space-y-2">
      <div className="text-xs text-white/70">{props.label}</div>
      <input
        value={props.value}
        readOnly={props.readOnly}
        onChange={(e) => props.onChange?.(e.target.value)}
        placeholder={props.placeholder}
        className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
      />
    </label>
  )
}

function FieldNumber(props: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block space-y-2">
      <div className="text-xs text-white/70">{props.label}</div>
      <input
        type="number"
        value={String(props.value)}
        onChange={(e) => props.onChange(Number(e.target.value))}
        className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
      />
    </label>
  )
}

