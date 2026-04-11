import { useCallback, useEffect, useMemo, useState } from 'react'
import { ResearchRunContentPanel, type RunBodyView } from '../components/ResearchRunContentPanel'
import type {
  RawMineArchive,
  RawMineArchiveListItem,
  RawMineArchiveStatus,
  ResearchTopicCandidateDraft,
  RuleCandidateDraft,
  TemplateCandidateDraft,
} from '../domain/models'
import {
  findDuplicateResearchRuleDraftFromRawMine,
  findDuplicateResearchTemplateDraftFromRawMine,
  findDuplicateResearchTopicDraftFromRawMine,
  readResearchTopicCandidateDraftsFromStorage,
  readRuleCandidateDraftsFromStorage,
  readTemplateCandidateDraftsFromStorage,
} from '../lib/researchCandidateDedupe'
import {
  buildResearchTopicCandidateDraftFromRawMineArchive,
  buildRuleCandidateDraftFromRawMineArchive,
  buildTemplateCandidateDraftFromRawMineArchive,
} from '../services/research/researchCandidateIngest'
import { getRawMineArchive, listRawMineArchives, updateRawMineArchive } from '../services/research/client'
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import {
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  templateCandidateDraftRepo,
} from '../storage/repos'

const STATUSES: RawMineArchiveStatus[] = ['raw', 'reviewed', 'used']

function statusLabel(s: string) {
  if (s === 'raw') return '原始'
  if (s === 'reviewed') return '已浏览'
  if (s === 'used') return '已使用'
  return s
}

export function RawMineArchivesPage(props: {
  onBackToForge: () => void
  onOpenResearchTopicCandidates?: () => void
  onOpenDimensionRefinement?: () => void
}) {
  const [items, setItems] = useState<RawMineArchiveListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [selectedId, setSelectedId] = useState<string>('')
  const [detail, setDetail] = useState<RawMineArchive | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailErr, setDetailErr] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editStatus, setEditStatus] = useState<RawMineArchiveStatus>('raw')
  const [saving, setSaving] = useState(false)
  const [bodyTab, setBodyTab] = useState<'markdown' | 'json'>('markdown')
  const [mdView, setMdView] = useState<RunBodyView>('render')
  const [ingestErr, setIngestErr] = useState('')
  const [ingestNote, setIngestNote] = useState('')
  const [ingestFollowUp, setIngestFollowUp] = useState<null | 'topic' | 'rule' | 'template'>(null)

  const [, setTopicDrafts] = useLocalStorageJsonState<ResearchTopicCandidateDraft[]>(
    researchTopicCandidateDraftRepo.storageKey,
    [],
  )
  const [, setRuleDrafts] = useLocalStorageJsonState<RuleCandidateDraft[]>(
    ruleCandidateDraftRepo.storageKey,
    [],
  )
  const [, setTemplateDrafts] = useLocalStorageJsonState<TemplateCandidateDraft[]>(
    templateCandidateDraftRepo.storageKey,
    [],
  )

  const canIngestCandidates = Boolean(detail && String(detail.rawMarkdown || '').trim().length > 0)

  const refreshList = useCallback(async () => {
    setLoading(true)
    setErr('')
    const r = await listRawMineArchives()
    setLoading(false)
    if (!r.ok) {
      setErr(`${r.error.code}: ${r.error.message}`)
      setItems([])
      return
    }
    const list = r.data.items || []
    setItems(list)
    setErr('')
  }, [])

  useEffect(() => {
    void refreshList()
  }, [refreshList])

  useEffect(() => {
    if (!items.length) {
      setSelectedId('')
      return
    }
    if (!selectedId || !items.some((x) => x.id === selectedId)) {
      setSelectedId(items[0].id)
    }
  }, [items, selectedId])

  useEffect(() => {
    setIngestErr('')
    setIngestNote('')
    setIngestFollowUp(null)
  }, [selectedId])

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setDetail(null)
      return
    }
    setDetailLoading(true)
    setDetailErr('')
    const r = await getRawMineArchive(id)
    setDetailLoading(false)
    if (!r.ok) {
      setDetail(null)
      setDetailErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    const a = r.data.archive
    setDetail(a)
    setEditTitle(a.title)
    setEditStatus(a.status)
    setBodyTab('markdown')
    setMdView('render')
  }, [])

  useEffect(() => {
    void loadDetail(selectedId)
  }, [selectedId, loadDetail])

  async function onSaveMeta() {
    if (!detail) return
    setSaving(true)
    setDetailErr('')
    const r = await updateRawMineArchive(detail.id, {
      title: editTitle.trim() || detail.title,
      status: editStatus,
    })
    setSaving(false)
    if (!r.ok) {
      setDetailErr(`${r.error.code}: ${r.error.message}`)
      return
    }
    setDetail(r.data.archive)
    await refreshList()
  }

  const jsonPretty = useMemo(() => {
    if (!detail) return ''
    try {
      return JSON.stringify(detail.derivedJson ?? {}, null, 2)
    } catch {
      return '{}'
    }
  }, [detail])

  function ingestTopicFromArchive() {
    if (!detail || !canIngestCandidates) return
    setIngestErr('')
    setIngestFollowUp(null)
    const dup = findDuplicateResearchTopicDraftFromRawMine(
      readResearchTopicCandidateDraftsFromStorage(),
      detail.id,
    )
    if (dup) {
      setIngestNote('该原矿档案的选题候选已存在。')
      return
    }
    const row = buildResearchTopicCandidateDraftFromRawMineArchive(detail)
    setTopicDrafts((prev) => [row, ...researchTopicCandidateDraftRepo.normalizeList(prev)])
    setIngestNote(`已写入本地选题候选（id=${row.id}）。证据：rawMarkdown + raw_mine_archive_id。`)
    setIngestFollowUp('topic')
  }

  function ingestRuleFromArchive() {
    if (!detail || !canIngestCandidates) return
    setIngestErr('')
    setIngestFollowUp(null)
    const dup = findDuplicateResearchRuleDraftFromRawMine(readRuleCandidateDraftsFromStorage(), detail.id)
    if (dup) {
      setIngestNote('该原矿档案的规则候选已存在。')
      return
    }
    const row = buildRuleCandidateDraftFromRawMineArchive(detail)
    setRuleDrafts((prev) => [row, ...ruleCandidateDraftRepo.normalizeList(prev)])
    setIngestNote(`已写入本地规则候选（id=${row.id}）。envelope: source=raw_mine_archive。`)
    setIngestFollowUp('rule')
  }

  function ingestTemplateFromArchive() {
    if (!detail || !canIngestCandidates) return
    setIngestErr('')
    setIngestFollowUp(null)
    const dup = findDuplicateResearchTemplateDraftFromRawMine(
      readTemplateCandidateDraftsFromStorage(),
      detail.id,
    )
    if (dup) {
      setIngestNote('该原矿档案的模板候选已存在。')
      return
    }
    const row = buildTemplateCandidateDraftFromRawMineArchive(detail)
    setTemplateDrafts((prev) => [row, ...templateCandidateDraftRepo.normalizeList(prev)])
    setIngestNote(`已写入本地模板候选（id=${row.id}）。envelope: source=raw_mine_archive。`)
    setIngestFollowUp('template')
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-lg font-semibold">原矿档案库</div>
          <div className="mt-1 text-sm text-white/60">
            RawMineArchive：完整 run Markdown 本地真源 + 派生 JSON（非 MiningPreset / 非候选）。
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void refreshList()}
            disabled={loading}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10 disabled:opacity-50"
          >
            刷新
          </button>
          <button
            type="button"
            onClick={() => props.onBackToForge()}
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
        </div>
      </div>

      {err && <div className="rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{err}</div>}

      {(ingestErr || ingestNote || (!ingestErr && ingestFollowUp)) && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm">
          {ingestErr && <div className="text-red-300">{ingestErr}</div>}
          {ingestNote && <div className="text-emerald-200">{ingestNote}</div>}
          {!ingestErr && ingestFollowUp && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
              {ingestFollowUp === 'topic' && props.onOpenResearchTopicCandidates && (
                <button
                  type="button"
                  onClick={() => props.onOpenResearchTopicCandidates?.()}
                  className="rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往研究选题候选
                </button>
              )}
              {(ingestFollowUp === 'rule' || ingestFollowUp === 'template') && props.onOpenDimensionRefinement && (
                <button
                  type="button"
                  onClick={() => props.onOpenDimensionRefinement?.()}
                  className="rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往单维提炼台（规则/模板草案）
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-[minmax(0,34%)_minmax(0,66%)]">
        <div className="rounded-xl border border-white/10 bg-white/5 p-4">
          <div className="text-sm font-semibold text-white/90">档案列表</div>
          <div className="mt-1 text-xs text-white/45">{loading ? '加载中…' : `${items.length} 条`}</div>
          <div className="mt-3 max-h-[min(72vh,780px)] space-y-2 overflow-y-auto">
            {!loading && items.length === 0 && (
              <div className="rounded-lg border border-dashed border-white/15 bg-black/20 p-4 text-sm text-white/55">
                暂无归档。请在「定时研究」页对某次 run 点击「归档为原矿」。
              </div>
            )}
            {items.map((it) => {
              const active = it.id === selectedId
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setSelectedId(it.id)}
                  className={[
                    'w-full rounded-lg border p-3 text-left transition',
                    active ? 'border-cyan-400/35 bg-cyan-500/10' : 'border-white/10 bg-black/25 hover:bg-black/35',
                  ].join(' ')}
                >
                  <div className="text-sm font-semibold text-white/90 line-clamp-2">{it.title}</div>
                  <div className="mt-1 text-[11px] text-white/45">
                    {it.presetKey} · {it.status}
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-white/50">
                    job {it.jobId.slice(0, 10)}… / run {it.runId.slice(0, 12)}…
                  </div>
                  <div className="mt-1 text-[10px] text-white/40">
                    {it.createdAt} → {it.updatedAt}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <div className="min-h-0 rounded-xl border border-white/10 bg-white/5 p-4">
          {!selectedId && <div className="text-sm text-white/55">请选择左侧一条档案。</div>}
          {selectedId && detailLoading && <div className="text-sm text-white/60">加载详情…</div>}
          {detailErr && <div className="text-sm text-red-300">{detailErr}</div>}
          {detail && !detailLoading && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">详情</div>
                  <div className="mt-1 break-all font-mono text-[11px] text-white/50">{detail.id}</div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-xs text-white/55">标题</span>
                  <input
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/25"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-white/55">状态</span>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as RawMineArchiveStatus)}
                    className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/25"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusLabel(s)}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void onSaveMeta()}
                    className="rounded-lg bg-white/10 px-4 py-2 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-50"
                  >
                    {saving ? '保存中…' : '保存标题与状态'}
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-xs text-white/65">
                <div>
                  <span className="text-white/40">presetKey</span> {detail.presetKey}
                </div>
                <div className="mt-1 font-mono">
                  <span className="text-white/40">jobId</span> {detail.jobId}
                </div>
                <div className="mt-1 font-mono">
                  <span className="text-white/40">runId</span> {detail.runId}
                </div>
                {detail.sessionKey ? (
                  <div className="mt-1 font-mono">
                    <span className="text-white/40">sessionKey</span> {detail.sessionKey}
                  </div>
                ) : null}
              </div>

              <div className="rounded-lg border border-white/10 bg-black/25 p-3">
                <div className="text-xs font-semibold text-white/85">从原矿生成候选</div>
                <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                  以 <code className="text-white/65">rawMarkdown</code> 为主文本；
                  <code className="text-white/65">derivedJson</code> 仅作摘要辅助写入 summary / rule_text / template_text。
                  选题候选额外写入 <code className="text-white/65">raw_mine_archive_id</code>；规则/模板写入 envelope{' '}
                  <code className="text-white/65">source=raw_mine_archive</code>。同一档案同类候选不重复创建。
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!canIngestCandidates}
                    onClick={() => ingestTopicFromArchive()}
                    className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    生成选题候选
                  </button>
                  <button
                    type="button"
                    disabled={!canIngestCandidates}
                    onClick={() => ingestRuleFromArchive()}
                    className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    生成规则候选
                  </button>
                  <button
                    type="button"
                    disabled={!canIngestCandidates}
                    onClick={() => ingestTemplateFromArchive()}
                    className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    生成模板候选
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-b border-white/10 pb-2">
                <button
                  type="button"
                  onClick={() => setBodyTab('markdown')}
                  className={[
                    'rounded-md px-3 py-1.5 text-xs font-semibold',
                    bodyTab === 'markdown' ? 'bg-cyan-500/25 text-cyan-100' : 'bg-white/5 text-white/70 hover:bg-white/10',
                  ].join(' ')}
                >
                  Markdown 原文
                </button>
                <button
                  type="button"
                  onClick={() => setBodyTab('json')}
                  className={[
                    'rounded-md px-3 py-1.5 text-xs font-semibold',
                    bodyTab === 'json' ? 'bg-cyan-500/25 text-cyan-100' : 'bg-white/5 text-white/70 hover:bg-white/10',
                  ].join(' ')}
                >
                  派生 JSON
                </button>
              </div>

              {bodyTab === 'markdown' && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setMdView('render')}
                      className={[
                        'rounded-md px-2.5 py-1 text-xs',
                        mdView === 'render' ? 'bg-cyan-500/20 text-cyan-100' : 'border border-white/10 text-white/65',
                      ].join(' ')}
                    >
                      渲染
                    </button>
                    <button
                      type="button"
                      onClick={() => setMdView('raw')}
                      className={[
                        'rounded-md px-2.5 py-1 text-xs',
                        mdView === 'raw' ? 'bg-cyan-500/20 text-cyan-100' : 'border border-white/10 text-white/65',
                      ].join(' ')}
                    >
                      Raw
                    </button>
                  </div>
                  <ResearchRunContentPanel view={mdView} markdown={detail.rawMarkdown || ''} />
                </div>
              )}

              {bodyTab === 'json' && (
                <pre className="max-h-[min(70vh,720px)] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-4 font-mono text-[11px] leading-relaxed text-emerald-100/90">
                  {jsonPretty}
                </pre>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
