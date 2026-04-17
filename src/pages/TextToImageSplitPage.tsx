import { useEffect, useMemo, useState } from 'react'
import type { PromptDimensionRecord, PromptDimensionRelation, PromptDimensionTerm, TextToImagePromptDimension } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  promptDimensionRecordRepo,
  promptDimensionRelationRepo,
  promptDimensionTermRepo,
  promptTermKey,
  normalizePromptTermName,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'
import { TEXT_TO_IMAGE_DIMENSIONS, textToImageDimensionLabel } from '../services/textToImage/dimensions'
import { splitDimensionTextToTerms } from '../services/textToImage/textToImageCompose'
import {
  buildTextToImageSplitMessages,
  parseTextToImageSplitPayload,
  type TextToImageSplitFields,
} from '../services/textToImage/textToImageSplitLlm'

export function TextToImageSplitPage(props: { onBackToForge: () => void }) {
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

  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [rawOutput, setRawOutput] = useState<string | null>(null)
  const [result, setResult] = useState<TextToImageSplitFields | null>(null)

  const [, setRelations] = useLocalStorageJsonState<PromptDimensionRelation[]>(
    promptDimensionRelationRepo.storageKey,
    [],
  )

  const upsertTermsFromSplit = (fields: TextToImageSplitFields) => {
    const existingByKey = new Map<string, PromptDimensionTerm>()
    for (const t of normalizedTerms) {
      if (!t.name.trim()) continue
      existingByKey.set(promptTermKey(t.dimension, t.name), t)
    }

    const now = new Date().toISOString()
    const next: PromptDimensionTerm[] = [...normalizedTerms]
    const touchedTermIds: string[] = []

    const addTerm = (dimension: TextToImagePromptDimension, name: string, source: 'ai_split') => {
      const nm = normalizePromptTermName(name)
      if (!nm) return
      const k = promptTermKey(dimension, nm)
      const existed = existingByKey.get(k)
      if (existed) {
        // 拆解命中：轻量增加 usage_count（可用于后续推荐/排序）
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
      const list = splitDimensionTextToTerms(text)
      for (const name of list) addTerm(d, name, 'ai_split')
    }

    setTerms(next)
    setRelations((prev) => promptDimensionRelationRepo.learnCooccurrence(prev, touchedTermIds))
  }

  const writeRecord = (original: string, fields: TextToImageSplitFields) => {
    const rec = promptDimensionRecordRepo.createEmpty(original)
    const now = new Date().toISOString()
    const next: PromptDimensionRecord = {
      ...rec,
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

  const runSplit = async () => {
    const text = input.trim()
    if (!text) return
    setLoading(true)
    setErr(null)
    setRawOutput(null)
    setResult(null)
    try {
      const cfg = defaultBailianConfig()
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: Math.min(0.5, cfg.temperature),
        max_tokens: Math.max(cfg.max_tokens, 2048),
        messages: buildTextToImageSplitMessages(text),
      })
      if (!r.ok) {
        setErr(`LLM 调用失败：${r.error.code} · ${r.error.message}`)
        return
      }
      setRawOutput(r.data.text)
      const parsed = parseTextToImageSplitPayload(r.data.text)
      if (!parsed.ok) {
        setErr(parsed.message)
        return
      }

      // 1) 写 record
      writeRecord(text, parsed.data)
      // 2) 拆分写入 term（去重：dimension+name）
      upsertTermsFromSplit(parsed.data)

      setResult(parsed.data)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="Prompt 拆解（text_to_image）"
        storageKey={promptDimensionRecordRepo.storageKey}
        totalCount={normalizedRecords.length}
        modeDescription="当前模式：输入 prompt → 拆解 → 自动入库"
        hint="拆解成功后会写入拆解记录（record）并将 7 维短语去重入库（term）。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Prompt 自动拆解</div>
          <div className="mt-1 text-sm text-white/60">
            LLM 输出严格 7 维 JSON；写入拆解记录并入库提示词（去重/trim/规范化）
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
            onClick={runSplit}
            disabled={loading || !input.trim()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
          >
            {loading ? '拆解中…' : '拆解'}
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <label className="block space-y-2">
          <div className="text-xs text-white/70">输入完整 prompt</div>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={6}
            className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
            placeholder="例如：cinematic style, low angle shot, a warrior, ruined city background, ultra detailed armor, dramatic lighting, 8k, masterpiece"
          />
        </label>
      </section>

      {err && (
        <section className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-100">
          <div className="font-semibold">拆解失败</div>
          <div className="mt-1 whitespace-pre-wrap">{err}</div>
        </section>
      )}

      {result && (
        <section className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">拆解结果（7 维）</div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {TEXT_TO_IMAGE_DIMENSIONS.map((d) => (
              <DimField
                key={d}
                label={textToImageDimensionLabel(d)}
                value={String((result as any)[d] ?? '')}
              />
            ))}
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
          <div className="text-sm font-semibold">拆解记录（最近 10 条）</div>
          <div className="text-xs text-white/60">总计：{normalizedRecords.length}</div>
        </div>
        <div className="mt-3 space-y-2">
          {normalizedRecords.slice(0, 10).map((r) => (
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
              还没有拆解记录。上方输入 prompt 并点击“拆解”。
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

