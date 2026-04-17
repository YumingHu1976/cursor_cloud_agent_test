import { useEffect, useMemo, useState } from 'react'
import type { PromptDimensionRecord, PromptDimensionRelation, PromptDimensionTerm, TextToImagePromptDimension } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  promptDimensionRecordRepo,
  promptDimensionRelationRepo,
  promptDimensionTermRepo,
  promptTermKey,
  normalizePromptTermName,
  promptTermScore,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'
import { TEXT_TO_IMAGE_DIMENSIONS, textToImageDimensionLabel } from '../services/textToImage/dimensions'
import { composeFromSingleValueMap, splitDimensionTextToTerms } from '../services/textToImage/textToImageCompose'
import {
  buildTextToImageAutoGenerateMessages,
  parseTextToImageAutoGeneratePayload,
  type TextToImageAutoGenerateFields,
} from '../services/textToImage/textToImageAutoGenerateLlm'

export function TextToImageAutoGeneratePage(props: { onBackToForge: () => void }) {
  const [terms, setTerms] = useLocalStorageJsonState<PromptDimensionTerm[]>(
    promptDimensionTermRepo.storageKey,
    [],
  )
  const normalizedTerms = useMemo(() => promptDimensionTermRepo.normalizeList(terms), [terms])
  useEffect(() => {
    try {
      const same =
        Array.isArray(terms) &&
        terms.length === normalizedTerms.length &&
        terms.every((x: any, i: number) => x?.id === normalizedTerms[i]?.id && x?.updated_at === normalizedTerms[i]?.updated_at)
      if (!same) setTerms(normalizedTerms)
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedTerms])

  const [records, setRecords] = useLocalStorageJsonState<PromptDimensionRecord[]>(
    promptDimensionRecordRepo.storageKey,
    [],
  )
  const normalizedRecords = useMemo(() => promptDimensionRecordRepo.normalizeList(records), [records])
  useEffect(() => {
    try {
      const same =
        Array.isArray(records) &&
        records.length === normalizedRecords.length &&
        records.every((x: any, i: number) => x?.id === normalizedRecords[i]?.id && x?.updated_at === normalizedRecords[i]?.updated_at)
      if (!same) setRecords(normalizedRecords)
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedRecords])

  const [subject, setSubject] = useState('')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [rawOutput, setRawOutput] = useState<string | null>(null)
  const [result, setResult] = useState<TextToImageAutoGenerateFields | null>(null)

  const [, setRelations] = useLocalStorageJsonState<PromptDimensionRelation[]>(
    promptDimensionRelationRepo.storageKey,
    [],
  )

  const [candidateTopN, setCandidateTopN] = useState(12)

  const candidateTerms = useMemo(() => {
    const n = Math.max(3, Math.min(40, Math.floor(Number(candidateTopN) || 12)))
    const picked: PromptDimensionTerm[] = []
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      const top = normalizedTerms
        .filter((t) => t.active && t.dimension === d && t.name.trim())
        .sort(
          (a, b) =>
            (promptTermScore(b.weight, b.usage_count) - promptTermScore(a.weight, a.usage_count)) ||
            a.name.localeCompare(b.name),
        )
        .slice(0, n)
      picked.push(...top)
    }
    return picked
  }, [candidateTopN, normalizedTerms])

  const preview = useMemo(() => {
    if (!result) return ''
    return composeFromSingleValueMap({
      style: result.style,
      perspective: result.perspective,
      subject: result.subject,
      background: result.background,
      details: result.details,
      lighting: result.lighting,
      quality: result.quality,
    })
  }, [result])

  const upsertTermsFromGenerated = (fields: TextToImageAutoGenerateFields) => {
    const existingByKey = new Map<string, PromptDimensionTerm>()
    for (const t of normalizedTerms) {
      if (!t.name.trim()) continue
      existingByKey.set(promptTermKey(t.dimension, t.name), t)
    }

    const now = new Date().toISOString()
    const next: PromptDimensionTerm[] = [...normalizedTerms]
    const touchedTermIds: string[] = []

    const addTerm = (dimension: TextToImagePromptDimension, name: string, source: 'ai_generate') => {
      const nm = normalizePromptTermName(name)
      if (!nm) return
      const k = promptTermKey(dimension, nm)
      const existed = existingByKey.get(k)
      if (existed) {
        const patched: PromptDimensionTerm = {
          ...existed,
          usage_count: existed.usage_count + 1,
          updated_at: now,
        }
        existingByKey.set(k, patched)
        for (let i = 0; i < next.length; i++) {
          if (next[i].id === existed.id) next[i] = patched
        }
        touchedTermIds.push(existed.id)
        return
      }
      const created = promptDimensionTermRepo.createEmpty(dimension)
      const term: PromptDimensionTerm = {
        ...created,
        name: nm,
        source,
        usage_count: 1,
        active: true,
        updated_at: now,
      }
      existingByKey.set(k, term)
      next.unshift(term)
      touchedTermIds.push(term.id)
    }

    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      const text = String((fields as any)[d] || '')
      for (const name of splitDimensionTextToTerms(text)) addTerm(d, name, 'ai_generate')
    }

    setTerms(next)
    setRelations((prev) => promptDimensionRelationRepo.learnCooccurrence(prev, touchedTermIds))
  }

  const writeRecord = (subj: string, fields: TextToImageAutoGenerateFields) => {
    const now = new Date().toISOString()
    const rec = promptDimensionRecordRepo.createEmpty(subj)
    const next: PromptDimensionRecord = {
      ...rec,
      original_prompt: subj,
      style_text: String(fields.style || '').trim(),
      perspective_text: String(fields.perspective || '').trim(),
      subject_text: String(fields.subject || '').trim(),
      background_text: String(fields.background || '').trim(),
      details_text: String(fields.details || '').trim(),
      lighting_text: String(fields.lighting || '').trim(),
      quality_text: String(fields.quality || '').trim(),
      created_at: now,
      updated_at: now,
    }
    setRecords((prev) => [next, ...prev])
  }

  const runAuto = async () => {
    const s = subject.trim()
    if (!s) return
    setLoading(true)
    setErr(null)
    setRawOutput(null)
    setResult(null)
    try {
      const cfg = defaultBailianConfig()
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: Math.min(0.7, cfg.temperature),
        max_tokens: Math.max(cfg.max_tokens, 2048),
        messages: buildTextToImageAutoGenerateMessages({ subject: s, candidateTerms }),
      })
      if (!r.ok) {
        setErr(`LLM 调用失败：${r.error.code} · ${r.error.message}`)
        return
      }
      setRawOutput(r.data.text)
      const parsed = parseTextToImageAutoGeneratePayload(r.data.text)
      if (!parsed.ok) {
        setErr(parsed.message)
        return
      }

      writeRecord(s, parsed.data)
      upsertTermsFromGenerated(parsed.data)
      setResult(parsed.data)
    } finally {
      setLoading(false)
    }
  }

  const copy = async () => {
    const text = preview.trim()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="自动生成 Prompt（text_to_image）"
        storageKey={promptDimensionTermRepo.storageKey}
        totalCount={normalizedTerms.length}
        modeDescription="当前模式：只输入 subject → LLM 补齐 7 维 → 入库"
        hint="优先命中词库；未命中则生成新词并入库（source=ai_generate）。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">自动扩散生成（重点）</div>
          <div className="mt-1 text-sm text-white/60">
            只输入主体（subject），自动生成 7 维 JSON，并拼接为完整 prompt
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
          <button
            type="button"
            onClick={runAuto}
            disabled={loading || !subject.trim()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
          >
            {loading ? '生成中…' : '自动生成 Prompt'}
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block space-y-2 md:col-span-2">
            <div className="text-xs text-white/70">主体（subject）</div>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
              placeholder="例如：a warrior / a cyberpunk detective / a floating city"
            />
          </label>
          <label className="block space-y-2">
            <div className="text-xs text-white/70">候选 TopN（每维）</div>
            <input
              value={String(candidateTopN)}
              onChange={(e) => setCandidateTopN(Number(e.target.value))}
              className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              inputMode="numeric"
            />
          </label>
        </div>
      </section>

      {err && (
        <section className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-100">
          <div className="font-semibold">生成失败</div>
          <div className="mt-1 whitespace-pre-wrap">{err}</div>
        </section>
      )}

      {result && (
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="text-sm font-semibold">生成结果（7 维）</div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              {TEXT_TO_IMAGE_DIMENSIONS.map((d) => (
                <DimField
                  key={d}
                  label={textToImageDimensionLabel(d)}
                  value={String((result as any)[d] ?? '')}
                />
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold">完整 Prompt（Preview）</div>
              <button
                type="button"
                onClick={copy}
                disabled={!preview.trim()}
                className="rounded-md border border-white/10 bg-white/10 px-3 py-1.5 text-xs text-white disabled:opacity-40"
              >
                复制
              </button>
            </div>
            <pre className="mt-3 min-h-[220px] whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-4 text-sm text-white/85">
{preview || '（空）'}
            </pre>
          </div>
        </section>
      )}

      {rawOutput && (
        <details className="rounded-xl border border-white/10 bg-white/5 p-4">
          <summary className="cursor-pointer text-xs text-white/70">查看 raw LLM 输出（调试用）</summary>
          <pre className="mt-2 max-h-[320px] overflow-auto whitespace-pre-wrap text-xs text-white/80">
{rawOutput}
          </pre>
        </details>
      )}

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">拆解/生成记录（最近 5 条）</div>
          <div className="text-xs text-white/60">总计：{normalizedRecords.length}</div>
        </div>
        <div className="mt-3 space-y-2">
          {normalizedRecords.slice(0, 5).map((r) => (
            <div key={r.id} className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs text-white/60">created_at: {r.created_at}</div>
              <div className="mt-2 text-sm font-semibold">original_prompt</div>
              <pre className="mt-1 whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/80">
{r.original_prompt || '(空)'}
              </pre>
            </div>
          ))}
          {normalizedRecords.length === 0 && (
            <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
              还没有记录。上方输入 subject 并点击“自动生成 Prompt”。
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function DimField(props: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
      <div className="text-xs font-semibold text-white/80">{props.label}</div>
      <div className="mt-2 text-xs text-white/60">
        {props.value ? props.value : '（空）'}
      </div>
    </div>
  )
}

