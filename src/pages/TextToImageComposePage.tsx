import { useEffect, useMemo, useState } from 'react'
import type { PromptDimensionRelation, PromptDimensionTerm, RenderSnapshot, TextToImagePromptDimension } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import {
  promptDimensionRelationRepo,
  promptDimensionTermRepo,
  promptTermKey,
  normalizePromptTermName,
  promptTermScore,
  renderSnapshotRepo,
  textToImageComposeRestoreRepo,
  textToImageHistoryFilterRepo,
  textToImageTemplateRepo,
  textToImageSettingsRepo,
} from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import { TEXT_TO_IMAGE_DIMENSIONS, textToImageDimensionLabel } from '../services/textToImage/dimensions'
import { composeTextToImagePrompt, splitDimensionTextToTerms } from '../services/textToImage/textToImageCompose'
import { chat } from '../services/llm/client'
import { defaultBailianConfig } from '../services/llm/providers'
import {
  buildEnhanceMessages,
  filterEnhanceByEmptyInput,
  parseEnhancePayload,
  type TextToImageEnhanceMap,
} from '../services/textToImage/textToImageEnhanceLlm'
import { findStylePreset, STYLE_PRESETS } from '../services/textToImage/stylePresets'
import { applyStyleLock, applyStyleLockToEnhancePartial, type StylePreset, type StyleLockChanges } from '../services/textToImage/styleLock'
import { recommendTerms } from '../services/textToImage/recommendTerms'
import { generateRenderOutput, type RenderOutput } from '../services/textToImage/renderEngine'
import { copyText, formatCopyAll } from '../services/textToImage/copyUtils'
import { normalizeRenderConfig } from '../services/textToImage/renderEngine'
import { mapToJimengParams } from '../services/textToImage/engineAdapters/jimengAdapter'
import { recommendTemplates } from '../services/textToImage/recommendTemplates'
import type { TextToImageSettings } from '../domain/models'

type SelectionState = Partial<Record<TextToImagePromptDimension, string[]>>

function sceneLabel(s: string) {
  switch (s) {
    case 'portrait':
      return '人像'
    case 'landscape':
      return '风景'
    case 'product':
      return '商品'
    default:
      return '通用'
  }
}

function excerpt30(text: string) {
  const s = String(text || '').trim()
  if (s.length <= 30) return s || '（空 Prompt）'
  return `${s.slice(0, 30)}…`
}

function tsLabel(iso: string) {
  const s = String(iso || '').trim()
  if (!s) return ''
  return s.replace('T', ' ').slice(0, 16)
}

function getTopTags(snapshots: RenderSnapshot[], limit = 10) {
  const freq = new Map<string, number>()
  for (const s of snapshots) {
    const tags = Array.isArray(s.tags) ? s.tags : []
    for (const t of tags) {
      const k = String(t || '').trim()
      if (!k) continue
      freq.set(k, (freq.get(k) || 0) + 1)
    }
  }
  return Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag]) => tag)
}

export function TextToImageComposePage(props: { onBackToForge: () => void; onOpenHistory: () => void }) {
  const [terms, setTerms] = useLocalStorageJsonState<PromptDimensionTerm[]>(
    promptDimensionTermRepo.storageKey,
    [],
  )
  const normalizedTerms = useMemo(() => promptDimensionTermRepo.normalizeList(terms), [terms])
  const [, setRelations] = useLocalStorageJsonState<PromptDimensionRelation[]>(
    promptDimensionRelationRepo.storageKey,
    [],
  )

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

  const [q, setQ] = useState('')
  const [useWeightSyntax, setUseWeightSyntax] = useState(false)
  const [sel, setSel] = useState<SelectionState>({})
  const [enhanceLoading, setEnhanceLoading] = useState(false)
  const [enhanceErr, setEnhanceErr] = useState<string | null>(null)
  const [settings] = useState<TextToImageSettings>(() => textToImageSettingsRepo.read())
  const [styleLockPresetId, setStyleLockPresetId] = useState<string>('')
  const [styleChanges, setStyleChanges] = useState<StyleLockChanges | null>(null)
  const [renderOutput, setRenderOutput] = useState<RenderOutput | null>(null)
  const [renderErr, setRenderErr] = useState<string | null>(null)
  const [templateApplied, setTemplateApplied] = useState<{ prompt: string; config: any } | null>(null)

  const consumeRestorePayload = () => {
    const payload = textToImageComposeRestoreRepo.read()
    if (!payload) return
    try {
      if (payload.style_preset_id) setStyleLockPresetId(payload.style_preset_id)
      const ids = new Set(payload.selected_term_ids || [])
      const grouped: Partial<Record<TextToImagePromptDimension, string[]>> = {}
      for (const t of normalizedTerms) {
        if (!ids.has(t.id)) continue
        const d = t.dimension
        grouped[d] = Array.isArray(grouped[d]) ? [...grouped[d]!, t.id] : [t.id]
      }
      setSel(grouped as any)
      setRenderOutput(null)
      setRenderErr(null)
    } finally {
      textToImageComposeRestoreRepo.clear()
    }
  }

  const consumeTemplatePayload = () => {
    const payload = textToImageTemplateRepo.read()
    if (!payload) return
    try {
      const cfg = normalizeRenderConfig(payload.config)
      const engineParams = mapToJimengParams(cfg)
      setTemplateApplied({ prompt: String(payload.prompt || ''), config: cfg })
      setRenderOutput({ prompt: String(payload.prompt || '').trim(), config: cfg, engineParams })
      setRenderErr(null)
    } finally {
      textToImageTemplateRepo.clear()
    }
  }

  // 初始化：若存在 restore payload，则恢复 sel + styleLockPresetId，并清空 payload
  useEffect(() => {
    consumeRestorePayload()
    consumeTemplatePayload()
    // 默认 Style Lock：仅在空白初始化且未被 restore/template 覆盖时生效
    if (!styleLockPresetId && settings.defaultStylePresetId) setStyleLockPresetId(settings.defaultStylePresetId)
    // 只在首次 mount 消费；normalizedTerms 变化不应反复覆盖用户选择
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [snapItems] = useLocalStorageJsonState<RenderSnapshot[]>(
    renderSnapshotRepo.storageKey,
    [],
  )
  const snapshots = useMemo(() => renderSnapshotRepo.normalizeList(snapItems), [snapItems])
  const quickTopTags = useMemo(() => getTopTags(snapshots, 10), [snapshots])
  const quickTemplates = useMemo(() => {
    const list = snapshots.filter((s) => s.is_template)
    const safeT = (v: any) => (typeof v === 'string' && v.trim() ? v : '')
    list.sort((a, b) => {
      const fa = Boolean(a.is_favorite)
      const fb = Boolean(b.is_favorite)
      if (fa !== fb) return fb ? 1 : -1
      const ea = safeT(a.last_edited_at)
      const eb = safeT(b.last_edited_at)
      if (ea && !eb) return -1
      if (!ea && eb) return 1
      if (ea && eb && ea !== eb) return eb.localeCompare(ea)
      return safeT(b.created_at).localeCompare(safeT(a.created_at))
    })
    return list.slice(0, 6)
  }, [snapshots])

  const templates = useMemo(() => snapshots.filter((s) => s.is_template), [snapshots])
  const favoriteTemplates = useMemo(() => templates.filter((s) => s.is_favorite).slice(0, 6), [templates])

  const continueItems = useMemo(() => {
    const safeT = (v: any) => (typeof v === 'string' && v.trim() ? v : '')
    const list = [...snapshots].sort((a, b) => {
      const ea = safeT(a.last_edited_at)
      const eb = safeT(b.last_edited_at)
      if (ea && eb && ea !== eb) return eb.localeCompare(ea)
      if (ea && !eb) return -1
      if (!ea && eb) return 1
      return safeT(b.created_at).localeCompare(safeT(a.created_at))
    })
    return list.slice(0, 2)
  }, [snapshots])

  const commonStarts = useMemo(() => {
    // 常用起点：轻量按「最近编辑/创建」取模板即可
    return quickTemplates.slice(0, 4)
  }, [quickTemplates])

  // 注意：推荐依赖 selectedTermIds/preview，声明必须在其后（避免 TS “used before declaration”）

  const quickReuse = (s: RenderSnapshot) => {
    textToImageComposeRestoreRepo.write({
      selected_term_ids: Array.isArray(s.selected_term_ids) ? s.selected_term_ids : [],
      style_preset_id: s.style_preset_id ?? null,
    })
    consumeRestorePayload()
  }

  const applyTemplate = (s: RenderSnapshot) => {
    textToImageComposeRestoreRepo.write({
      selected_term_ids: Array.isArray(s.selected_term_ids) ? s.selected_term_ids : [],
      style_preset_id: s.style_preset_id ?? null,
    })
    textToImageTemplateRepo.write({
      prompt: s.prompt || '',
      config: s.config,
    })
    consumeRestorePayload()
    consumeTemplatePayload()
  }

  const stylePreset = useMemo<StylePreset | null>(
    () => findStylePreset(styleLockPresetId),
    [styleLockPresetId],
  )

  const existingMapFromSelection = useMemo((): TextToImageEnhanceMap => {
    const m: TextToImageEnhanceMap = {}
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      const ids = Array.isArray(sel[d]) ? sel[d] : []
      const names = ids
        .map((id) => normalizedTerms.find((t) => t.id === id)?.name || '')
        .map((x) => String(x || '').trim())
        .filter(Boolean)
      m[d] = names.join('，')
    }
    return m
  }, [sel, normalizedTerms])

  const hasEmptyDimension = useMemo(
    () => TEXT_TO_IMAGE_DIMENSIONS.some((d) => !String(existingMapFromSelection[d] ?? '').trim()),
    [existingMapFromSelection],
  )

  const lockedPreview = useMemo(() => {
    const parts: Partial<Record<TextToImagePromptDimension, string[]>> = {}
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      const ids = Array.isArray(sel[d]) ? sel[d] : []
      const names = ids
        .map((id) => {
          const t = normalizedTerms.find((x) => x.id === id)
          if (!t) return ''
          if (!useWeightSyntax) return t.name
          const w = Number(t.weight)
          if (!Number.isFinite(w) || w === 1) return t.name
          const weightText = String(Math.round(w * 10) / 10)
          return `(${t.name}:${weightText})`
        })
        .filter(Boolean)
      if (names.length) parts[d] = names
    }
    return applyStyleLock(parts, stylePreset)
  }, [sel, normalizedTerms, useWeightSyntax, stylePreset])

  useEffect(() => {
    setStyleChanges(lockedPreview.changes)
  }, [lockedPreview.changes, styleLockPresetId])

  const preview = useMemo(() => {
    return composeTextToImagePrompt(lockedPreview.parts)
  }, [lockedPreview.parts])

  const runRender = () => {
    setRenderErr(null)
    const p = preview.trim()
    if (!p) {
      setRenderErr('当前 Prompt 为空，请先选择一些提示词。')
      return
    }
    try {
      const out = generateRenderOutput({
        prompt: p,
        selectedTerms,
        stylePreset,
        defaultConfigPreference: settings.defaultRenderConfig,
      })
      setRenderOutput(out)

      // 保存快照（Snapshot）
      const now = new Date().toISOString()
      renderSnapshotRepo.upsert({
        id: `snap_${Date.now()}_${Math.random().toString(16).slice(2)}`,
        created_at: now,
        updated_at: now,
        prompt: out.prompt,
        config: out.config,
        engine_params: out.engineParams,
        selected_term_ids: [...selectedTermIds],
        style_preset_id: styleLockPresetId || null,
        scene_type: out.config.scenario,
        note: '',
        is_favorite: false,
        tags: [],
      })
    } catch (e) {
      setRenderErr(e instanceof Error ? e.message : String(e))
    }
  }

  const toggle = (d: TextToImagePromptDimension, id: string) => {
    setSel((prev) => {
      const cur = Array.isArray(prev[d]) ? prev[d]! : []
      if (d === 'subject' && !cur.includes(id) && cur.length >= 2) {
        alert('主体建议保持简洁（1-2个）')
        return prev
      }
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
      return { ...prev, [d]: next }
    })
  }

  const clearDim = (d: TextToImagePromptDimension) => {
    setSel((prev) => ({ ...prev, [d]: [] }))
  }

  const copy = async () => {
    const text = preview.trim()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      const picked = new Set<string>()
      for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
        for (const id of Array.isArray(sel[d]) ? sel[d]! : []) picked.add(id)
      }
      const now = new Date().toISOString()
      setTerms((prev) =>
        promptDimensionTermRepo.normalizeList(prev).map((t) =>
          picked.has(t.id)
            ? { ...t, usage_count: t.usage_count + 1, updated_at: now }
            : t,
        ),
      )
    } catch {
      // ignore
    }
  }

  const activeTermsByDim = useMemo(() => {
    const qq = q.trim().toLowerCase()
    const map = new Map<TextToImagePromptDimension, PromptDimensionTerm[]>()
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      const list = normalizedTerms
        .filter((t) => t.active && t.dimension === d && t.name.trim())
        .filter((t) => (qq ? t.name.toLowerCase().includes(qq) : true))
        .sort(
          (a, b) =>
            (promptTermScore(b.weight, b.usage_count) - promptTermScore(a.weight, a.usage_count)) ||
            a.name.localeCompare(b.name),
        )
      map.set(d, list)
    }
    return map
  }, [normalizedTerms, q])

  const styleLockedNameSet = useMemo(() => {
    const set = new Set<string>()
    if (!styleChanges) return set
    for (const x of styleChanges.added) set.add(String(x.term || '').trim().toLowerCase())
    return set
  }, [styleChanges])

  const selectedTermIds = useMemo(() => {
    const ids: string[] = []
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      for (const id of Array.isArray(sel[d]) ? sel[d]! : []) ids.push(id)
    }
    return Array.from(new Set(ids))
  }, [sel])

  const recommendedTemplates = useMemo(() => {
    return recommendTemplates({
      templates,
      selectedTermIds,
      stylePresetId: styleLockPresetId,
      currentPrompt: preview,
      scenario: renderOutput?.config?.scenario,
      // 当前上下文 tags：先不强推导，保持轻量（后续可从用户输入/标签入口扩展）
      currentTags: [],
      limit: settings.templateRecommendTopN,
    })
  }, [templates, selectedTermIds, styleLockPresetId, preview, renderOutput?.config?.scenario, settings.templateRecommendTopN])

  const selectedTerms = useMemo(() => {
    const picked = new Set(selectedTermIds)
    return normalizedTerms.filter((t) => picked.has(t.id))
  }, [normalizedTerms, selectedTermIds])

  const recommendedList = useMemo(() => {
    const termById = new Map(normalizedTerms.map((t) => [t.id, t] as const))
    return recommendTerms(selectedTermIds, stylePreset, 30)
      .map((x) => termById.get(x.termId)?.name || '')
      .map((s) => String(s || '').trim())
      .filter(Boolean)
  }, [normalizedTerms, selectedTermIds, stylePreset])

  const runEnhance = async () => {
    setEnhanceErr(null)
    if (!hasEmptyDimension) {
      setEnhanceErr('各维度均已选择内容，没有空维可补全。')
      return
    }
    setEnhanceLoading(true)
    try {
      const cfg = defaultBailianConfig()
      const r = await chat({
        provider: cfg.provider,
        model: cfg.model.trim() ? cfg.model : undefined,
        temperature: Math.min(0.5, cfg.temperature),
        max_tokens: Math.max(cfg.max_tokens, 2048),
        messages: buildEnhanceMessages(existingMapFromSelection, stylePreset, recommendedList),
      })
      if (!r.ok) {
        setEnhanceErr(`LLM 调用失败：${r.error.code} · ${r.error.message}`)
        return
      }
      const parsed = parseEnhancePayload(r.data.text)
      if (!parsed.ok) {
        setEnhanceErr(parsed.message)
        return
      }
      const filtered = filterEnhanceByEmptyInput(existingMapFromSelection, parsed.data)
      const { partial, changes } = applyStyleLockToEnhancePartial({
        existingMap: existingMapFromSelection,
        partial: filtered,
        preset: stylePreset,
      })
      setStyleChanges(changes)
      const keys = TEXT_TO_IMAGE_DIMENSIONS.filter((d) => String(partial[d] ?? '').trim())
      if (!keys.length) {
        setEnhanceErr('模型未返回可合并的补全字段（可能全部已填）。')
        return
      }

      const now = new Date().toISOString()
      let nextTerms = promptDimensionTermRepo.normalizeList(normalizedTerms)
      const byKey = new Map<string, PromptDimensionTerm>()
      for (const t of nextTerms) {
        if (!t.name.trim()) continue
        byKey.set(promptTermKey(t.dimension, t.name), t)
      }

      const newIdsByDim: Partial<Record<TextToImagePromptDimension, string[]>> = {}
      const touchedIds: string[] = [...selectedTermIds]

      for (const d of keys) {
        const raw = String(partial[d] ?? '').trim()
        const pieces = splitDimensionTextToTerms(raw)
        const added: string[] = []
        for (const piece of pieces) {
          const nm = normalizePromptTermName(piece)
          if (!nm) continue
          const k = promptTermKey(d, nm)
          const existed = byKey.get(k)
          if (existed) {
            const patched: PromptDimensionTerm = {
              ...existed,
              usage_count: existed.usage_count + 1,
              updated_at: now,
            }
            byKey.set(k, patched)
            nextTerms = nextTerms.map((x) => (x.id === existed.id ? patched : x))
            added.push(existed.id)
          } else {
            const shell = promptDimensionTermRepo.createEmpty(d)
            const term: PromptDimensionTerm = {
              ...shell,
              name: nm,
              dimension: d,
              source: 'ai_enhance',
              is_ai_generated: true,
              usage_count: 1,
              active: true,
              updated_at: now,
            }
            byKey.set(k, term)
            nextTerms = [term, ...nextTerms]
            added.push(term.id)
          }
        }
        if (added.length) newIdsByDim[d] = added
        touchedIds.push(...added)
      }

      setTerms(nextTerms)
      setSel((prev) => {
        const out: SelectionState = { ...prev }
        for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
          const add = newIdsByDim[d]
          if (!add?.length) continue
          const cur = Array.isArray(out[d]) ? [...out[d]!] : []
          for (const id of add) {
            if (!cur.includes(id)) cur.push(id)
          }
          out[d] = cur
        }
        return out
      })
      setRelations((relPrev) =>
        promptDimensionRelationRepo.learnCooccurrence(relPrev, Array.from(new Set(touchedIds))),
      )
    } finally {
      setEnhanceLoading(false)
    }
  }

  const recommendedByDim = useMemo(() => {
    const picked = new Set(selectedTermIds)
    const termById = new Map(normalizedTerms.map((t) => [t.id, t] as const))

    // 取较大 topN，便于按维度再切分
    const recTop = Math.max(20, Math.floor(settings.recommendTopN * 10))
    const rec = recommendTerms(selectedTermIds, stylePreset, recTop)
    const map = new Map<TextToImagePromptDimension, Array<{ id: string; score: number; term: PromptDimensionTerm }>>()
    for (const d of TEXT_TO_IMAGE_DIMENSIONS) map.set(d, [])

    for (const r of rec) {
      if (picked.has(r.termId)) continue
      const t = termById.get(r.termId)
      if (!t || !t.active || !t.name.trim()) continue
      const list = map.get(t.dimension)
      if (!list) continue
      list.push({ id: t.id, score: r.score, term: t })
    }

    for (const d of TEXT_TO_IMAGE_DIMENSIONS) {
      const list = map.get(d) || []
      list.sort(
        (a, b) =>
          (b.score - a.score) ||
          (promptTermScore(b.term.weight, b.term.usage_count) - promptTermScore(a.term.weight, a.term.usage_count)) ||
          a.term.name.localeCompare(b.term.name),
      )
      map.set(d, list.slice(0, 5))
    }

    return map
  }, [normalizedTerms, selectedTermIds, stylePreset, settings.recommendTopN])

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="Prompt 拼接（text_to_image）"
        storageKey={promptDimensionTermRepo.storageKey}
        totalCount={normalizedTerms.length}
        modeDescription="当前模式：7 维多选 → 实时预览"
        hint="默认顺序：style → perspective → subject → background → details → lighting → quality；英文逗号分隔、去空、去重。"
      />

      {templateApplied ? (
        <section className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-cyan-100">🧩 已从模板套用，可直接修改后生成</div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setTemplateApplied(null)
                }}
                className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white/90 hover:bg-white/15"
              >
                清空模板提示
              </button>
              <button
                type="button"
                onClick={props.onOpenHistory}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
              >
                去出图记录选模板
              </button>
            </div>
          </div>
          <div className="mt-2 text-xs text-white/70">
            已填入模板的 Prompt 与参数（不会改变你的拼接逻辑）；你可以继续选择/补全后再一键成图。
          </div>
        </section>
      ) : null}

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">🧠 创作建议</div>
          <div className="text-xs text-white/55">优先给你“下一步该点什么”</div>
        </div>

        {snapshots.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-white/10 bg-black/10 p-4 text-sm text-white/60">
            暂无创作建议。你可以先在下方选择提示词后点击“🚀 一键成图”生成第一条记录。
          </div>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">继续上次</div>
              <div className="mt-2 grid gap-2">
                {continueItems.map((s) => {
                  const preset = s.style_preset_id ? findStylePreset(s.style_preset_id) : null
                  const scene = sceneLabel(s.scene_type || 'general')
                  const edited = s.last_edited_at ? `⏱ 最近编辑：${tsLabel(s.last_edited_at)}` : '最近使用'
                  const badge = s.is_template ? '🧩' : ''
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => (s.is_template ? applyTemplate(s) : quickReuse(s))}
                      className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10"
                      title={s.is_template ? '套用模板' : '继续使用（复用结构）'}
                    >
                      <div className="truncate">
                        {badge} {excerpt30(s.prompt)}
                      </div>
                      <div className="mt-1 text-[11px] text-white/50">
                        {preset ? preset.name : '无风格'} · {scene} · {edited}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">为你推荐</div>
              <div className="mt-2 grid gap-2">
                {recommendedTemplates.length ? (
                  recommendedTemplates.slice(0, 5).map((r) => {
                    const s = r.snapshot
                    const preset = s.style_preset_id ? findStylePreset(s.style_preset_id) : null
                    const scene = sceneLabel(s.scene_type || 'general')
                    const reasonText = (r.reasons || []).slice(0, 2).join(' · ')
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => applyTemplate(s)}
                        className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10"
                        title="🧠 套用推荐模板"
                      >
                        <div className="truncate">🧠 🧩 {excerpt30(s.prompt)}</div>
                        <div className="mt-1 text-[11px] text-white/50">
                          {preset ? preset.name : '无风格'} · {scene}
                          {reasonText ? ` · ${reasonText}` : ''}
                        </div>
                      </button>
                    )
                  })
                ) : (
                  <div className="text-xs text-white/45">暂无匹配模板</div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              {favoriteTemplates.length ? (
                <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                  <div className="text-xs font-semibold text-white/80">收藏模板</div>
                  <div className="mt-2 grid gap-2">
                    {favoriteTemplates.slice(0, 6).map((s) => {
                      const preset = s.style_preset_id ? findStylePreset(s.style_preset_id) : null
                      const scene = sceneLabel(s.scene_type || 'general')
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => applyTemplate(s)}
                          className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10"
                          title="⭐ 🧩 套用收藏模板"
                        >
                          <div className="truncate">⭐ 🧩 {excerpt30(s.prompt)}</div>
                          <div className="mt-1 text-[11px] text-white/50">
                            {preset ? preset.name : '无风格'} · {scene}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}

              {commonStarts.length ? (
                <div className="rounded-lg border border-white/10 bg-black/20 p-3">
                  <div className="text-xs font-semibold text-white/80">常用起点</div>
                  <div className="mt-2 grid gap-2">
                    {commonStarts.map((s) => {
                      const preset = s.style_preset_id ? findStylePreset(s.style_preset_id) : null
                      const scene = sceneLabel(s.scene_type || 'general')
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => applyTemplate(s)}
                          className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-left text-xs text-white/80 hover:bg-white/10"
                          title="🧩 套用常用起点"
                        >
                          <div className="truncate">🧩 {excerpt30(s.prompt)}</div>
                          <div className="mt-1 text-[11px] text-white/50">
                            {preset ? preset.name : '无风格'} · {scene}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-white/45">提示：模板用于“起点”，复用用于“继续结构”。</div>
          {quickTopTags.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-white/55">常用标签：</span>
              {quickTopTags.slice(0, 8).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    textToImageHistoryFilterRepo.write({ tag: t })
                    props.onOpenHistory()
                  }}
                  className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/75 hover:bg-white/10"
                  title="跳转到出图记录并按标签筛选"
                >
                  {t}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">Prompt 拼接器（核心）</div>
          <div className="mt-1 text-sm text-white/60">
            左侧选择 7 维提示词（可多选），右侧实时生成 Prompt 预览
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-md border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/80">
            <span className="text-white/70">风格锁定</span>
            <select
              value={styleLockPresetId}
              onChange={(e) => setStyleLockPresetId(e.target.value)}
              className="rounded-md border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none"
              title="锁定风格：影响一键补全与拼接前过滤/注入"
            >
              <option value="">不锁定</option>
              {STYLE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={runEnhance}
            disabled={enhanceLoading || !hasEmptyDimension}
            className="rounded-md border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-sm text-amber-100 hover:bg-amber-500/25 disabled:opacity-40"
            title={hasEmptyDimension ? '仅补全当前未选中的维度，不覆盖已有选择' : '请先至少留空一个维度'}
          >
            {enhanceLoading ? '补全中…' : '✨ 补全剩余（基于当前选择）'}
          </button>
          <button
            type="button"
            onClick={runRender}
            disabled={!preview.trim()}
            className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-3 py-2 text-sm text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-40"
            title="生成最终 Prompt + 出图参数（纯前端）"
          >
            🚀 一键成图
          </button>
          <button
            type="button"
            onClick={copy}
            disabled={!preview.trim()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
          >
            一键复制
          </button>
        </div>
      </header>

      {enhanceErr && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
          {enhanceErr}
        </div>
      )}

      {renderErr && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
          {renderErr}
        </div>
      )}

      {renderOutput && (
        <section className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-cyan-100">🚀 一键成图输出</div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => copyText(renderOutput.prompt)}
                className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white/90 hover:bg-white/15"
              >
                复制 Prompt
              </button>
              <button
                type="button"
                onClick={() => copyText(JSON.stringify(renderOutput.config, null, 2))}
                className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white/90 hover:bg-white/15"
              >
                复制参数 JSON
              </button>
              <button
                type="button"
                onClick={() => copyText(JSON.stringify(renderOutput.engineParams, null, 2))}
                className="rounded-md border border-white/10 bg-white/10 px-2.5 py-1 text-white/90 hover:bg-white/15"
              >
                复制即梦参数
              </button>
              <button
                type="button"
                onClick={() => copyText(formatCopyAll({ prompt: renderOutput.prompt, config: renderOutput.config, engineParams: renderOutput.engineParams }))}
                className="rounded-md border border-white/10 bg-white/15 px-2.5 py-1 text-white hover:bg-white/20"
                title="复制 Prompt + 参数 + 即梦参数"
              >
                复制全部（Prompt + 参数）
              </button>
              <button
                type="button"
                onClick={() => setRenderOutput(null)}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-white/80 hover:bg-white/10"
              >
                关闭
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">最终 Prompt（增强后）</div>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/85">
{renderOutput.prompt}
              </pre>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">出图参数（RenderConfig）</div>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/85">
{JSON.stringify(renderOutput.config, null, 2)}
              </pre>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">即梦参数（中文）</div>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/85">
{JSON.stringify(renderOutput.engineParams, null, 2)}
              </pre>
            </div>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold">🔒 风格锁定：{stylePreset?.name || '未选择'}</div>
            <div className="mt-1 text-xs text-white/60">
              说明：会按 preset 自动注入/剔除词条，并对空维做随机池补全（不修改你的手动选择）。
            </div>
          </div>
          <div className="text-xs text-white/55">
            {styleChanges
              ? `added ${styleChanges.added.length} · removed ${styleChanges.removed.length}`
              : '—'}
          </div>
        </div>

        {styleChanges && (styleChanges.added.length || styleChanges.removed.length) ? (
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">👉 已自动添加</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {styleChanges.added.length ? (
                  styleChanges.added.slice(0, 24).map((x, i) => (
                    <span
                      key={`${x.dimension}-${x.term}-${i}`}
                      className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/80"
                      title={textToImageDimensionLabel(x.dimension)}
                    >
                      {x.term} <span className="text-white/60">🔒</span>
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-white/50">（无）</span>
                )}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <div className="text-xs font-semibold text-white/80">👉 已移除冲突</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {styleChanges.removed.length ? (
                  styleChanges.removed.slice(0, 24).map((x, i) => (
                    <span
                      key={`${x.dimension}-${x.term}-${i}`}
                      className="rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] text-white/70"
                      title={textToImageDimensionLabel(x.dimension)}
                    >
                      {x.term}
                    </span>
                  ))
                ) : (
                  <span className="text-[11px] text-white/50">（无）</span>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3 text-xs text-white/55">当前没有新增/移除项。</div>
        )}
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索提示词（跨维度）…"
            className="min-w-[240px] flex-1 rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
          />
          <label className="flex items-center gap-2 rounded-md border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/80">
            <input
              type="checkbox"
              checked={useWeightSyntax}
              onChange={(e) => setUseWeightSyntax(e.target.checked)}
              className="h-4 w-4"
            />
            权重语法（(term:weight)）
          </label>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          {TEXT_TO_IMAGE_DIMENSIONS.map((d) => {
            const list = activeTermsByDim.get(d) || []
            const picked = new Set(Array.isArray(sel[d]) ? sel[d] : [])
            const rec = recommendedByDim.get(d) || []
            return (
              <div key={d} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold">{textToImageDimensionLabel(d)}</div>
                  <div className="flex items-center gap-2 text-xs text-white/60">
                    <div>已选：{picked.size}</div>
                    <button
                      type="button"
                      onClick={() => clearDim(d)}
                      className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-white/80 hover:bg-white/10"
                    >
                      清空
                    </button>
                  </div>
                </div>
                {d === 'subject' ? (
                  <div className="mt-2 text-[11px] text-white/60">主体：只填写“是谁/是什么”（不要写外观细节）</div>
                ) : null}
                {d === 'details' ? (
                  <div className="mt-2 text-[11px] text-white/60">细节：外观 / 表情 / 身材 / 穿搭 / 气质</div>
                ) : null}

                <div className="mt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-white/75">推荐（共现）</div>
                    <div className="text-[11px] text-white/45">Top 5</div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {rec.length ? (
                      rec.map((x) => (
                        <button
                          key={x.id}
                          type="button"
                          onClick={() => toggle(d, x.id)}
                          className="rounded-full border border-white/10 bg-black/25 px-3 py-1 text-xs text-white/80 hover:bg-white/10"
                          title={`score ${x.score}`}
                        >
                          {x.term.name}
                        </button>
                      ))
                    ) : (
                      <div className="text-[11px] text-white/45">（暂无推荐）</div>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {list.slice(0, 60).map((t) => {
                    const on = picked.has(t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggle(d, t.id)}
                        className={[
                          'rounded-full border px-3 py-1 text-xs transition',
                          on
                            ? 'border-white/25 bg-white/15 text-white'
                            : 'border-white/10 bg-black/20 text-white/80 hover:bg-white/10',
                        ].join(' ')}
                        title={`weight ${t.weight} · usage ${t.usage_count} · ${t.source}${t.is_ai_generated ? ' · AI补全' : ''}`}
                      >
                        {t.name}
                        {styleLockedNameSet.has(String(t.name || '').trim().toLowerCase()) ? (
                          <span className="ml-1 text-white/70">🔒</span>
                        ) : null}
                        {t.is_ai_generated ? <span className="ml-0.5 text-amber-200/90">✨</span> : null}
                      </button>
                    )
                  })}
                  {list.length === 0 && (
                    <div className="text-xs text-white/55">
                      没有可选项（请先到“提示词库管理”或“Prompt 拆解/自动生成”入库）。
                    </div>
                  )}
                </div>
                {list.length > 60 && (
                  <div className="mt-2 text-[11px] text-white/45">
                    仅展示前 60 条（按 weight/usage 排序）。请用搜索缩小范围。
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold">实时 Preview</div>
            <div className="text-xs text-white/60">
              {preview ? `${preview.length} chars` : '（空）'}
            </div>
          </div>
          <pre className="mt-3 min-h-[220px] whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-4 text-sm text-white/85">
{preview || '（尚未选择任何提示词）'}
          </pre>
          <div className="mt-3 text-xs text-white/55">
            拼接规则：英文逗号分隔、自动去空、自动去重、固定顺序输出。
          </div>
        </div>
      </section>
    </div>
  )
}

