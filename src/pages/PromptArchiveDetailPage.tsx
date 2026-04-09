import { useEffect, useMemo, useState } from 'react'
import type { PromptArchive, PromptArchiveDecomposition } from '../domain/models'
import {
  promptArchiveDecompositionRepo,
  promptArchiveRepo,
  refinementDraftRepo,
  type RefinementDraftV1,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { heuristicDecomposeArchive } from '../services/promptArchive/heuristicDecompose'
import {
  buildDecompositionMessages,
  parseDecompositionPayload,
} from '../services/promptArchive/decompositionLlm'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'

function upsertDec(
  list: PromptArchiveDecomposition[],
  next: PromptArchiveDecomposition,
): PromptArchiveDecomposition[] {
  const i = list.findIndex((x) => x.archive_id === next.archive_id)
  if (i < 0) return [next, ...list]
  const copy = [...list]
  copy[i] = next
  return copy
}

export function PromptArchiveDetailPage(props: {
  archiveId: string
  onBack: () => void
  onBackToForge: () => void
  onOpenRefinement: () => void
}) {
  const [archives] = useLocalStorageJsonState<PromptArchive[]>(
    promptArchiveRepo.storageKey,
    [],
  )
  const [decompositions, setDecompositions] = useLocalStorageJsonState<
    PromptArchiveDecomposition[]
  >(promptArchiveDecompositionRepo.storageKey, [])
  const [, setRefinementDraft] = useLocalStorageJsonState<RefinementDraftV1>(
    refinementDraftRepo.storageKey,
    { selectedArchiveIds: [] },
  )

  const archive = useMemo(
    () => archives.find((a) => a.id === props.archiveId) ?? null,
    [archives, props.archiveId],
  )

  const [localDec, setLocalDec] = useState<PromptArchiveDecomposition | null>(null)

  const storeDec = useMemo(
    () => decompositions.find((d) => d.archive_id === props.archiveId),
    [decompositions, props.archiveId],
  )

  useEffect(() => {
    setLocalDec(
      storeDec
        ? { ...storeDec }
        : promptArchiveDecompositionRepo.createEmpty(props.archiveId),
    )
  }, [props.archiveId, storeDec])

  const [aiBusy, setAiBusy] = useState(false)
  const [aiErr, setAiErr] = useState<string | null>(null)

  const saveDecomposition = () => {
    if (!localDec) return
    const next: PromptArchiveDecomposition = {
      ...localDec,
      updated_at: new Date().toISOString(),
    }
    setDecompositions((prev) => upsertDec(prev, next))
    setLocalDec(next)
  }

  const runHeuristic = () => {
    if (!archive) return
    const next = heuristicDecomposeArchive(archive.id, archive.raw_text)
    setLocalDec(next)
    setDecompositions((prev) => upsertDec(prev, next))
  }

  const runAiDecompose = async () => {
    if (!archive?.raw_text.trim()) {
      setAiErr('原文为空，无法调用模型。')
      return
    }
    setAiErr(null)
    setAiBusy(true)
    try {
      const cfg = defaultBailianConfig()
      const messages = buildDecompositionMessages(archive.raw_text)
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: 0.3,
        max_tokens: 4096,
        messages,
      })
      if (!r.ok) {
        setAiErr(r.error.message || 'LLM 调用失败')
        return
      }
      const parsed = parseDecompositionPayload(r.data.text)
      if (!parsed.ok) {
        const base = promptArchiveDecompositionRepo.createEmpty(archive.id)
        base.decomposition_notes = `AI 返回非 JSON：${parsed.message}\n\n---\n${parsed.raw}`
        setLocalDec(base)
        return
      }
      const d = parsed.data
      const next: PromptArchiveDecomposition = {
        archive_id: archive.id,
        role_part: d.role_part,
        skill_part: d.skill_part,
        style_part: d.style_part,
        constraints_part: d.constraints_part,
        output_part: d.output_part,
        retrieval_part: d.retrieval_part,
        example_part: d.example_part,
        decomposition_notes: d.decomposition_notes || 'AI 辅助拆解',
        updated_at: new Date().toISOString(),
      }
      setLocalDec(next)
      setDecompositions((prev) => upsertDec(prev, next))
    } finally {
      setAiBusy(false)
    }
  }

  const addToRefinementAndGo = () => {
    setRefinementDraft((prev) => ({
      selectedArchiveIds: Array.from(new Set([...prev.selectedArchiveIds, props.archiveId])),
    }))
    props.onOpenRefinement()
  }

  if (!archive) {
    return (
      <div className="space-y-4">
        <header className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={props.onBack}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回列表
          </button>
        </header>
        <div className="rounded-xl border border-white/10 bg-white/5 p-6 text-sm text-white/70">
          未找到该档案（可能已被删除）。
        </div>
      </div>
    )
  }

  const dec =
    localDec ?? promptArchiveDecompositionRepo.createEmpty(archive.id)

  const patchDec = (patch: Partial<PromptArchiveDecomposition>) => {
    setLocalDec((prev) => {
      const base = prev ?? promptArchiveDecompositionRepo.createEmpty(archive.id)
      return {
        ...base,
        ...patch,
        archive_id: archive.id,
        updated_at: new Date().toISOString(),
      }
    })
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Prompt 档案详情</div>
          <div className="mt-1 truncate text-sm text-white/60">
            {archive.title || '(无标题)'} · {archive.updated_at.slice(0, 19).replace('T', ' ')}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={props.onBack}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回列表
          </button>
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={addToRefinementAndGo}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15"
          >
            加入提炼并打开单维提炼台
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">原始 Prompt</div>
        <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/90">
          {archive.raw_text || '（空）'}
        </pre>
        <div className="mt-2 text-xs text-white/50">
          来源：{archive.source || '—'} · 类别：{archive.category || '—'} · 标签：
          {(archive.tags || []).join(', ') || '—'}
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">结构拆解</div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={runHeuristic}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-white/85 hover:bg-white/10"
            >
              启发式拆解
            </button>
            <button
              type="button"
              onClick={runAiDecompose}
              disabled={aiBusy}
              className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-white/85 hover:bg-white/10 disabled:opacity-40"
            >
              {aiBusy ? 'AI 拆解中…' : 'AI 辅助拆解（百炼）'}
            </button>
            <button
              type="button"
              onClick={saveDecomposition}
              className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1.5 text-white hover:bg-white/15"
            >
              保存拆解
            </button>
          </div>
        </div>
        {aiErr && <div className="mt-2 text-xs text-red-300">{aiErr}</div>}
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {(
            [
              ['role_part', '角色（role）'],
              ['skill_part', '技能（skills）'],
              ['style_part', '风格（style）'],
              ['constraints_part', '约束（constraints）'],
              ['output_part', '输出（output）'],
              ['retrieval_part', '检索（retrieval）'],
              ['example_part', '示例（example）'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block space-y-1 lg:col-span-1">
              <span className="text-xs text-white/60">{label}</span>
              <textarea
                value={dec[key]}
                onChange={(e) => patchDec({ [key]: e.target.value })}
                rows={4}
                className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              />
            </label>
          ))}
          <label className="block space-y-1 lg:col-span-2">
            <span className="text-xs text-white/60">拆解备注（decomposition_notes）</span>
            <textarea
              value={dec.decomposition_notes}
              onChange={(e) => patchDec({ decomposition_notes: e.target.value })}
              rows={3}
              className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            />
          </label>
        </div>
        <div className="mt-2 text-xs text-white/45">updated_at: {dec.updated_at}</div>
      </section>
    </div>
  )
}
