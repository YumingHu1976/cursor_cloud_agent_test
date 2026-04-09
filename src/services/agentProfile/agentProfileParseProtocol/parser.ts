function stripFence(raw: string): string {
  const t = raw.trim()
  const m = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  return (m ? m[1] : t).trim()
}

function tail(s: string, n: number): string {
  if (s.length <= n) return s
  return s.slice(-n)
}

/**
 * 提取文本中第一个“完整的 JSON 对象片段”。
 * - 只在能找到配平的大括号时返回
 * - 不做“修补/拼接”，避免 silent fallback
 */
function extractFirstJsonObject(text: string): { ok: true; json: string } | { ok: false; reason: string } {
  const s = text.trim()
  const start = s.indexOf('{')
  if (start < 0) return { ok: false, reason: '未找到 `{` 起始' }

  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < s.length; i++) {
    const ch = s[i]

    if (inStr) {
      if (esc) {
        esc = false
        continue
      }
      if (ch === '\\') {
        esc = true
        continue
      }
      if (ch === '"') {
        inStr = false
        continue
      }
      continue
    }

    if (ch === '"') {
      inStr = true
      continue
    }
    if (ch === '{') {
      depth++
      continue
    }
    if (ch === '}') {
      depth--
      if (depth === 0) {
        const json = s.slice(start, i + 1)
        return { ok: true, json }
      }
      continue
    }
  }

  return { ok: false, reason: '检测到 `{` 但未找到配平的 `}`（JSON 可能被截断）' }
}

function mustObj(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error(`协议解析失败：${path} 必须是 object`)
  }
  return v as Record<string, unknown>
}

function mustStr(v: unknown, path: string): string {
  if (typeof v !== 'string') throw new Error(`协议解析失败：${path} 必须是 string`)
  return v
}

function mustStrArr(v: unknown, path: string): string[] {
  if (Array.isArray(v)) {
    const out: string[] = []
    for (let i = 0; i < v.length; i++) {
      const it = v[i]
      if (typeof it !== 'string') throw new Error(`协议解析失败：${path}[${i}] 必须是 string`)
      const s = it.trim()
      if (s) out.push(s)
    }
    return out
  }
  if (typeof v === 'string') {
    // 最小容错：LLM 偶发给出多行字符串，这里按行切分为数组（仍然要求字段存在）
    return v
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
  }
  throw new Error(`协议解析失败：${path} 必须是 string[] 或 string`)
}

export type AgentProfileParseOutput = {
  name: string
  category: string
  description: string
  role_definition: string
  authority_source: string
  core_skills: string[]
  style_features: string[]
  boundaries: string[]
  forbidden_items: string[]
  output_requirements: string
}

export type AgentProfileProtocolParseSuccess = { ok: true; data: AgentProfileParseOutput }
export type AgentProfileProtocolParseFailure = { ok: false; error: { message: string; raw: string } }

export function parseAgentProfileParseOutput(
  raw: string,
): AgentProfileProtocolParseSuccess | AgentProfileProtocolParseFailure {
  const rawTrim = String(raw ?? '').trim()
  const fenced = stripFence(rawTrim)

  const tryJsonParse = (text: string): { ok: true; obj: unknown } | { ok: false; error: Error } => {
    try {
      return { ok: true, obj: JSON.parse(text) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e : new Error(String(e)) }
    }
  }

  try {
    if (!rawTrim) {
      throw new Error('协议解析失败：模型返回为空（raw 为空字符串）')
    }

    // 解析优先级：整段 → 去 fence → 提取首个完整 JSON 对象
    const attempts: Array<{ label: string; text: string }> = []
    attempts.push({ label: 'raw', text: rawTrim })
    if (fenced !== rawTrim) attempts.push({ label: 'stripFence(raw)', text: fenced })

    const extracted = extractFirstJsonObject(fenced)
    if (extracted.ok) attempts.push({ label: 'extractFirstJsonObject(stripFence(raw))', text: extracted.json })

    let parsedObj: unknown | null = null
    let lastErr: Error | null = null
    for (const a of attempts) {
      if (!a.text.trim()) {
        lastErr = new Error(`协议解析失败：${a.label} 为空字符串`)
        continue
      }
      const r = tryJsonParse(a.text)
      if (r.ok) {
        parsedObj = r.obj
        lastErr = null
        break
      }
      lastErr = r.error
    }

    if (parsedObj == null) {
      const hint =
        extracted.ok === false && extracted.reason.includes('截断')
          ? '提示：检测到 JSON 可能被截断（常见原因：max_tokens 太小导致模型输出半截 JSON）。'
          : lastErr?.message.includes('Unexpected end of JSON input')
            ? '提示：模型返回的 JSON 可能不完整（常见原因：输出被截断）。'
            : ''
      const diag = [
        `协议解析失败：无法解析为完整 JSON 对象。`,
        hint ? hint : null,
        `raw_len=${rawTrim.length} · raw_tail=${JSON.stringify(tail(rawTrim, 200))}`,
        `stripFence_len=${fenced.length} · stripFence_tail=${JSON.stringify(tail(fenced, 200))}`,
        extracted.ok ? `extracted_len=${extracted.json.length}` : `extract_reason=${extracted.reason}`,
        lastErr ? `last_error=${lastErr.message}` : null,
      ]
        .filter(Boolean)
        .join('\n')
      throw new Error(diag)
    }

    const obj = mustObj(parsedObj, 'root')
    const out: AgentProfileParseOutput = {
      name: mustStr(obj.name, 'name'),
      category: mustStr(obj.category, 'category'),
      description: mustStr(obj.description, 'description'),
      role_definition: mustStr(obj.role_definition, 'role_definition'),
      authority_source: mustStr(obj.authority_source, 'authority_source'),
      core_skills: mustStrArr(obj.core_skills, 'core_skills'),
      style_features: mustStrArr(obj.style_features, 'style_features'),
      boundaries: mustStrArr(obj.boundaries, 'boundaries'),
      forbidden_items: mustStrArr(obj.forbidden_items, 'forbidden_items'),
      output_requirements: mustStr(obj.output_requirements, 'output_requirements'),
    }
    return { ok: true, data: out }
  } catch (e) {
    return {
      ok: false,
      error: {
        message: e instanceof Error ? e.message : String(e),
        raw,
      },
    }
  }
}

