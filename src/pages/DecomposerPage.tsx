import { useEffect, useMemo, useState } from 'react'
import type { DecompositionFieldSource, DecompositionResult } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { decompositionRepo } from '../storage/repos'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'

export function DecomposerPage(props: { onBackToForge: () => void }) {
  const [draft, setDraft] = useLocalStorageJsonState<{
    storyText: string
    referencePrompt: string
  }>(decompositionRepo.draftStorageKey, { storyText: '', referencePrompt: '' })

  const [results, setResults] = useLocalStorageJsonState<DecompositionResult[]>(
    decompositionRepo.storageKey,
    [],
  )

  const [activeId, setActiveId] = useState<string | null>(null)

  const active = useMemo(() => {
    if (!activeId) return null
    return results.find((x) => x.id === activeId) ?? null
  }, [activeId, results])

  // 无「新建条目」与编辑 id 的竞争：拆解按钮在 runDecompose 内直接指定 activeId。
  useEffect(() => {
    if (results.length === 0) {
      setActiveId(null)
      return
    }
    if (activeId === null) {
      setActiveId(results[0].id)
      return
    }
    if (!results.some((x) => x.id === activeId)) setActiveId(results[0].id)
  }, [results, activeId])

  const decomposerModeDescription = useMemo(() => {
    if (results.length === 0) return '当前模式：尚无拆解结果（输入故事文本后点「拆解」生成首条）'
    if (!active) return '当前模式：正在同步结果视图…'
    return `当前模式：查看拆解结果 id=${active.id.slice(0, 8)}…`
  }, [results.length, active])

  const referencePrompt = useMemo(() => {
    if (draft.referencePrompt) return draft.referencePrompt
    try {
      return localStorage.getItem('storyforge.latestAssembledPrompt.v1') || ''
    } catch {
      return ''
    }
  }, [draft.referencePrompt])

  const runDecompose = () => {
    const storyText = draft.storyText.trim()
    const result = decomposeStoryText(storyText)
    setResults((prev) => [result, ...prev])
    setActiveId(result.id)
  }

  const remove = (id: string) => {
    setResults((prev) => prev.filter((x) => x.id !== id))
    if (activeId === id) setActiveId(null)
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="内容拆解器（DecompositionResult）"
        storageKey={`${decompositionRepo.storageKey} · 草稿 ${decompositionRepo.draftStorageKey}`}
        totalCount={results.length}
        modeDescription={decomposerModeDescription}
        hint={
          results.length > 1
            ? `提示：拆解结果与 Prompt 档案库无自动关联；全库共 ${results.length} 条结果，可在下方列表切换。`
            : undefined
        }
      />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">内容拆解器（DecompositionResult）</div>
          <div className="mt-1 text-sm text-white/60">
            目标：把“生成文本”变成可编辑结构字段，用于后续修改与经验沉淀（本段为规则/启发式最小实现）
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">输入文本</div>
          <button
            type="button"
            onClick={runDecompose}
            disabled={!draft.storyText.trim()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-40"
            title="把输入故事文本拆成结构化字段"
          >
            拆解
          </button>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <label className="block space-y-2">
            <div className="text-xs text-white/70">参考 Prompt（来自锻造台，可选）</div>
            <textarea
              value={referencePrompt}
              onChange={(e) => setDraft((prev) => ({ ...prev, referencePrompt: e.target.value }))}
              rows={8}
              className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none"
              placeholder="你可以从锻造台点击“送入拆解器（作为参考 Prompt）”自动带入。"
            />
            <div className="text-[11px] text-white/50">
              当前拆解算法不会“理解 Prompt”，这里只作为闭环演示的上下游连接点（后续可引入模型或规则驱动拆解）。
            </div>
          </label>

          <label className="block space-y-2">
            <div className="text-xs text-white/70">故事文本（需要拆解）</div>
            <textarea
              value={draft.storyText}
              onChange={(e) => setDraft((prev) => ({ ...prev, storyText: e.target.value }))}
              rows={8}
              className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              placeholder="粘贴或手工输入一段短剧故事文本。"
            />
          </label>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">拆解记录</div>
          <div className="mt-3 space-y-2">
            {results.length === 0 && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                还没有拆解结果。先在上方输入故事文本并点击“拆解”。
              </div>
            )}
            {results.map((r) => (
              <div
                key={r.id}
                className={[
                  'rounded-lg border p-3',
                  r.id === activeId ? 'border-white/20 bg-white/10' : 'border-white/10 bg-black/20',
                ].join(' ')}
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveId(r.id)}
                    className="min-w-0 text-left"
                  >
                    <div className="truncate text-sm font-semibold">
                      {r.title.value || '(未命名标题)'}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-white/60">
                      角色：{r.characters.value.length} · 场景：{r.scenes.value.length} · created_at：{r.created_at}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(r.id)}
                    className="shrink-0 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/80 hover:bg-white/10"
                  >
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold">结构化结果（可编辑）</div>
          <div className="mt-3">
            {!active && (
              <div className="rounded-md border border-dashed border-white/10 bg-black/20 p-4 text-sm text-white/60">
                请选择左侧一条拆解记录查看详情。
              </div>
            )}
            {active && (
              <DecompositionEditor
                value={active}
                onChange={(next) =>
                  setResults((prev) => prev.map((x) => (x.id === next.id ? next : x)))
                }
              />
            )}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">本段拆解说明（明确哪些是简化实现）</div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-white/70">
          <li>
            <span className="text-white">规则/启发式提取</span>：标题、结尾（按常见分隔符/关键词）、部分角色与场景（按简单模式）属于启发式结果，会标注 source 为 <code>heuristic_extracted</code>。
          </li>
          <li>
            <span className="text-white">人工填充结构</span>：你可以在右侧直接编辑任意字段，编辑后的字段会标注为 <code>manual_input</code>。
          </li>
          <li>
            <span className="text-white">mock / 简化</span>：当无法可靠提取时字段会留空并标注 <code>mock</code>，同时附带 notes 提示后续需引入更强规则/模型。
          </li>
        </ul>
      </section>
    </div>
  )
}

function DecompositionEditor(props: { value: DecompositionResult; onChange: (v: DecompositionResult) => void }) {
  const v = props.value

  const set = (patch: Partial<DecompositionResult>) => {
    props.onChange({ ...v, ...patch, updated_at: new Date().toISOString() })
  }

  const setField = <T,>(
    field: keyof Pick<
      DecompositionResult,
      | 'title'
      | 'premise'
      | 'core_conflict'
      | 'ending'
      | 'scenes'
      | 'characters'
      | 'style_features'
      | 'key_imagery'
      | 'editable_units'
    >,
    nextValue: T,
  ) => {
    const cur: any = (v as any)[field]
    const next = { ...(cur || {}), value: nextValue, source: 'manual_input' as DecompositionFieldSource }
    set({ [field]: next } as any)
  }

  return (
    <div className="space-y-4">
      <FieldText
        label="标题"
        value={v.title.value}
        meta={v.title}
        onChange={(x) => setField('title', x)}
      />
      <FieldArea
        label="premise / 核心设定"
        value={v.premise.value}
        meta={v.premise}
        onChange={(x) => setField('premise', x)}
        rows={4}
      />
      <FieldArea
        label="核心冲突"
        value={v.core_conflict.value}
        meta={v.core_conflict}
        onChange={(x) => setField('core_conflict', x)}
        rows={3}
      />

      <FieldList
        label="场景"
        value={v.scenes.value}
        meta={v.scenes}
        placeholder="一行一个场景"
        onChange={(x) => setField('scenes', x)}
      />
      <FieldList
        label="角色"
        value={v.characters.value}
        meta={v.characters}
        placeholder="一行一个角色"
        onChange={(x) => setField('characters', x)}
      />
      <FieldList
        label="风格特征"
        value={v.style_features.value}
        meta={v.style_features}
        placeholder="一行一个风格特征"
        onChange={(x) => setField('style_features', x)}
      />
      <FieldList
        label="关键意象 / 元素"
        value={v.key_imagery.value}
        meta={v.key_imagery}
        placeholder="一行一个意象/元素"
        onChange={(x) => setField('key_imagery', x)}
      />

      <FieldArea
        label="结尾 / 点题"
        value={v.ending.value}
        meta={v.ending}
        onChange={(x) => setField('ending', x)}
        rows={3}
      />

      <EditableUnitsEditor
        value={v.editable_units.value}
        meta={v.editable_units}
        onChange={(x) => setField('editable_units', x)}
      />

      <details className="rounded-md border border-white/10 bg-black/20 p-3">
        <summary className="cursor-pointer text-sm text-white/80">源文本（只读）</summary>
        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/30 p-3 text-xs text-white/70">
{v.source_text}
        </pre>
      </details>

      <div className="text-xs text-white/50">
        id: {v.id} · created_at: {v.created_at} · updated_at: {v.updated_at}
      </div>
    </div>
  )
}

function Badge(props: { source: DecompositionFieldSource; notes?: string }) {
  const label =
    props.source === 'heuristic_extracted'
      ? '启发式提取'
      : props.source === 'rule_extracted'
        ? '规则提取'
        : props.source === 'manual_input'
          ? '人工填充'
          : 'mock'
  return (
    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-white/70" title={props.notes}>
      {label}
    </span>
  )
}

function FieldText(props: {
  label: string
  value: string
  meta: { source: DecompositionFieldSource; notes?: string }
  onChange: (v: string) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-white/70">{props.label}</div>
        <Badge source={props.meta.source} notes={props.meta.notes} />
      </div>
      <input
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        className="w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
      />
    </label>
  )
}

function FieldArea(props: {
  label: string
  value: string
  meta: { source: DecompositionFieldSource; notes?: string }
  onChange: (v: string) => void
  rows: number
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-white/70">{props.label}</div>
        <Badge source={props.meta.source} notes={props.meta.notes} />
      </div>
      <textarea
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        rows={props.rows}
        className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
      />
    </label>
  )
}

function FieldList(props: {
  label: string
  value: string[]
  meta: { source: DecompositionFieldSource; notes?: string }
  placeholder: string
  onChange: (v: string[]) => void
}) {
  return (
    <label className="block space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-white/70">{props.label}</div>
        <Badge source={props.meta.source} notes={props.meta.notes} />
      </div>
      <textarea
        value={props.value.join('\n')}
        onChange={(e) =>
          props.onChange(
            e.target.value
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
          )
        }
        placeholder={props.placeholder}
        rows={3}
        className="w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30"
      />
    </label>
  )
}

function EditableUnitsEditor(props: {
  value: Array<{ label: string; text: string }>
  meta: { source: DecompositionFieldSource; notes?: string }
  onChange: (v: Array<{ label: string; text: string }>) => void
}) {
  const add = () => props.onChange([...(props.value || []), { label: '片段', text: '' }])
  const update = (idx: number, patch: Partial<{ label: string; text: string }>) => {
    const next = [...(props.value || [])]
    next[idx] = { ...next[idx], ...patch }
    props.onChange(next)
  }
  const remove = (idx: number) => {
    const next = [...(props.value || [])]
    next.splice(idx, 1)
    props.onChange(next)
  }

  return (
    <div className="rounded-lg border border-white/10 bg-black/20 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-white/70">可编辑片段</div>
        <div className="flex items-center gap-2">
          <Badge source={props.meta.source} notes={props.meta.notes} />
          <button
            type="button"
            onClick={add}
            className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/80 hover:bg-white/10"
          >
            + 添加片段
          </button>
        </div>
      </div>

      <div className="mt-3 space-y-3">
        {(props.value || []).length === 0 && (
          <div className="rounded-md border border-dashed border-white/10 bg-black/10 p-3 text-sm text-white/60">
            还没有可编辑片段。你可以手动添加，或后续引入更强拆解规则自动切分。
          </div>
        )}
        {(props.value || []).map((u, idx) => (
          <div key={idx} className="rounded-md border border-white/10 bg-black/10 p-3">
            <div className="flex items-center justify-between gap-2">
              <input
                value={u.label}
                onChange={(e) => update(idx, { label: e.target.value })}
                className="w-40 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none"
                placeholder="片段标签"
              />
              <button
                type="button"
                onClick={() => remove(idx)}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-xs text-white/80 hover:bg-white/10"
              >
                删除
              </button>
            </div>
            <textarea
              value={u.text}
              onChange={(e) => update(idx, { text: e.target.value })}
              rows={3}
              className="mt-2 w-full resize-y rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              placeholder="该片段文本（可用于后续局部重铸/改写）"
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function decomposeStoryText(text: string): DecompositionResult {
  const result = decompositionRepo.createEmpty(text)
  const trimmed = text.trim()
  if (!trimmed) return result

  const lines = trimmed.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
  const firstLine = lines[0] || ''

  // heuristic: title
  const titleFromPrefix = extractByPrefixes(trimmed, ['标题：', '标题:', 'Title:', '片名：', '片名:'])
  const title =
    titleFromPrefix ||
    (firstLine.length <= 30 && !firstLine.includes('。') && !firstLine.includes('，')
      ? firstLine
      : '')
  if (title) {
    result.title = { value: title, source: 'heuristic_extracted', notes: '基于前缀或首行短句推断' }
  }

  // heuristic: ending
  const endingFromPrefix = extractByPrefixes(trimmed, ['结尾：', '结尾:', '点题：', '点题:'])
  if (endingFromPrefix) {
    result.ending = { value: endingFromPrefix, source: 'heuristic_extracted', notes: '基于前缀提取' }
  } else {
    const last = lines[lines.length - 1] || ''
    if (last.length >= 6) {
      result.ending = { value: last, source: 'heuristic_extracted', notes: '使用最后一行作为简化结尾' }
    }
  }

  // heuristic: characters (very rough)
  const charSet = new Set<string>()
  const roleLine = extractByPrefixes(trimmed, ['角色：', '角色:', '人物：', '人物:'])
  if (roleLine) {
    for (const p of roleLine.split(/[，,、/]/).map((x) => x.trim()).filter(Boolean)) {
      charSet.add(p)
    }
  }
  // detect dialogue "张三：" or "张三:"
  const dialogueMatches = trimmed.matchAll(/(^|\n)\s*([^\s:：]{2,8})[:：]/g)
  for (const m of dialogueMatches) {
    const name = (m[2] || '').trim()
    if (name && name.length <= 8) charSet.add(name)
    if (charSet.size >= 10) break
  }
  if (charSet.size > 0) {
    result.characters = {
      value: Array.from(charSet),
      source: 'heuristic_extracted',
      notes: '基于角色行/对白格式提取（简化实现）',
    }
  }

  // heuristic: scenes
  const sceneLine = extractByPrefixes(trimmed, ['场景：', '场景:', '地点：', '地点:'])
  const scenes: string[] = []
  if (sceneLine) {
    scenes.push(
      ...sceneLine
        .split(/[，,、/]/)
        .map((x) => x.trim())
        .filter(Boolean),
    )
  } else {
    // extremely simple: find bracketed scene markers
    const bracketScenes = trimmed.matchAll(/[\[【](.{2,20}?)[\]】]/g)
    for (const m of bracketScenes) {
      const s = (m[1] || '').trim()
      if (s) scenes.push(s)
      if (scenes.length >= 8) break
    }
  }
  if (scenes.length > 0) {
    result.scenes = { value: Array.from(new Set(scenes)), source: 'heuristic_extracted', notes: '基于场景行或括号标记提取（简化实现）' }
  }

  // heuristic: premise (first paragraph excluding title line if it was used)
  const withoutTitle = title && trimmed.startsWith(firstLine) ? trimmed.slice(firstLine.length).trim() : trimmed
  const firstPara = withoutTitle.split(/\n{2,}/)[0]?.trim() || ''
  if (firstPara) {
    result.premise = {
      value: firstPara.slice(0, 220),
      source: 'heuristic_extracted',
      notes: '使用首段作为简化 premise（截断到 220 字）',
    }
  }

  // heuristic: key imagery / elements (keyword scan)
  const imagery = extractKeywords(trimmed, ['血', '雨', '井', '灯', '影子', '纸人', '门', '镜子', '铃', '骨', '火', '针'])
  if (imagery.length > 0) {
    result.key_imagery = { value: imagery, source: 'heuristic_extracted', notes: '基于关键词扫描（简化实现）' }
  }

  // heuristic: style features (keyword scan)
  const style = extractKeywords(trimmed, ['克制', '调查', '口述', '压迫', '阴森', '悬疑', '反转', '民俗', '档案'])
  if (style.length > 0) {
    result.style_features = { value: style, source: 'heuristic_extracted', notes: '基于关键词扫描（简化实现）' }
  }

  // core conflict left mock unless explicit prefix
  const conflict = extractByPrefixes(trimmed, ['冲突：', '冲突:', '核心冲突：', '核心冲突:'])
  if (conflict) {
    result.core_conflict = { value: conflict, source: 'heuristic_extracted', notes: '基于前缀提取' }
  }

  // editable units: split by blank lines or sentence groups
  const units = trimmed
    .split(/\n{2,}/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((x, i) => ({ label: `片段${i + 1}`, text: x }))
  if (units.length > 0) {
    result.editable_units = { value: units, source: 'heuristic_extracted', notes: '按段落切分为可编辑片段（简化实现）' }
  }

  result.updated_at = new Date().toISOString()
  return result
}

function extractByPrefixes(text: string, prefixes: string[]) {
  for (const p of prefixes) {
    const idx = text.indexOf(p)
    if (idx >= 0) {
      const after = text.slice(idx + p.length)
      const line = after.split(/\r?\n/)[0]?.trim() || ''
      if (line) return line
    }
  }
  return ''
}

function extractKeywords(text: string, words: string[]) {
  const found: string[] = []
  for (const w of words) {
    if (text.includes(w)) found.push(w)
  }
  return found
}

