import { useEffect, useState } from 'react'
import type { RawMineArchive, ResearchTopicCandidateDraft, RuleCandidateDraft, TemplateCandidateDraft } from '../domain/models'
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
import { useLocalStorageJsonState } from '../storage/useLocalStorageJsonState'
import {
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  templateCandidateDraftRepo,
} from '../storage/repos'

export function RawMineArchiveCandidateActions(props: {
  archive: RawMineArchive | null
  onOpenResearchTopicCandidates?: () => void
  onOpenDimensionRefinement?: () => void
  /** 切换档案时由父组件传入以清空提示 */
  archiveKey?: string
}) {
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

  const canIngest = Boolean(props.archive && String(props.archive.rawMarkdown || '').trim().length > 0)

  useEffect(() => {
    setIngestErr('')
    setIngestNote('')
    setIngestFollowUp(null)
  }, [props.archiveKey, props.archive?.id])

  function ingestTopic() {
    const detail = props.archive
    if (!detail || !canIngest) return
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

  function ingestRule() {
    const detail = props.archive
    if (!detail || !canIngest) return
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

  function ingestTemplate() {
    const detail = props.archive
    if (!detail || !canIngest) return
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

  if (!props.archive) return null

  return (
    <div className="space-y-3">
      {(ingestErr || ingestNote || (!ingestErr && ingestFollowUp)) && (
        <div className="rounded-lg border border-white/10 bg-black/30 p-3 text-sm">
          {ingestErr && <div className="text-red-300">{ingestErr}</div>}
          {ingestNote && <div className="text-emerald-200">{ingestNote}</div>}
          {!ingestErr && ingestFollowUp && (
            <div className="mt-2 flex flex-wrap gap-2 border-t border-white/10 pt-2">
              {ingestFollowUp === 'topic' && props.onOpenResearchTopicCandidates && (
                <button
                  type="button"
                  onClick={() => props.onOpenResearchTopicCandidates?.()}
                  className="rounded-md border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往研究选题候选
                </button>
              )}
              {(ingestFollowUp === 'rule' || ingestFollowUp === 'template') && props.onOpenDimensionRefinement && (
                <button
                  type="button"
                  onClick={() => props.onOpenDimensionRefinement?.()}
                  className="rounded-md border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  前往单维提炼台
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="rounded-lg border border-white/10 bg-black/25 p-3">
        <div className="text-xs font-semibold text-white/85">从原矿生成候选</div>
        <p className="mt-1 text-[11px] leading-relaxed text-white/50">
          以 <code className="text-white/65">rawMarkdown</code> 为主；<code className="text-white/65">derivedJson</code>{' '}
          仅作摘要辅助。同一档案同类候选不重复创建。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canIngest}
            onClick={() => ingestTopic()}
            className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            生成选题候选
          </button>
          <button
            type="button"
            disabled={!canIngest}
            onClick={() => ingestRule()}
            className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            生成规则候选
          </button>
          <button
            type="button"
            disabled={!canIngest}
            onClick={() => ingestTemplate()}
            className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            生成模板候选
          </button>
        </div>
      </div>
    </div>
  )
}
