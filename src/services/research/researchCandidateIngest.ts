import type { ResearchJob, ResearchRunItem } from './client'
import type {
  RawMineArchive,
  ResearchTopicCandidateDraft,
  RuleCandidateDraft,
  TemplateCandidateDraft,
} from '../../domain/models'
import { RESEARCH_MANUAL_SOURCE_REFINEMENT_ID } from '../../lib/researchManualConstants'
import {
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  templateCandidateDraftRepo,
} from '../../storage/repos'

const EXCERPT_MAX = 2000

export function excerptResearchText(text: string, max = EXCERPT_MAX): string {
  const t = String(text || '').trim()
  if (!t) return ''
  return t.length <= max ? t : `${t.slice(0, max)}…`
}

function deriveTitleFromRun(job: ResearchJob, run: ResearchRunItem): string {
  const sum = String(run.summary || '').trim()
  if (sum) {
    const first = sum.split(/\r?\n/).find((l) => l.trim())?.trim() || ''
    if (first) return first.slice(0, 120)
  }
  const at = run.startedAt || run.finishedAt || job.lastRunAt || ''
  const atShort = at ? String(at).slice(0, 19).replace('T', ' ') : '无时间戳'
  return `${job.name || 'Research'} · ${atShort}`
}

function conservativeKeywords(run: ResearchRunItem): string[] | undefined {
  const line = String(run.summary || '').split(/\r?\n/)[0] || ''
  const parts = line
    .split(/[,，、\s]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!parts.length) return undefined
  return parts.slice(0, 8)
}

export function buildResearchEnvelope(job: ResearchJob, run: ResearchRunItem) {
  return {
    source: 'research_manual' as const,
    job: { id: job.id, name: job.name, openclawJobId: job.openclawJobId },
    run: {
      runId: run.runId,
      status: run.status,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
    },
    ingested_at: new Date().toISOString(),
  }
}

export function buildRawMineArchiveEnvelope(archive: RawMineArchive) {
  return {
    source: 'raw_mine_archive' as const,
    archive: {
      id: archive.id,
      presetKey: archive.presetKey,
      jobId: archive.jobId,
      runId: archive.runId,
    },
    ingested_at: new Date().toISOString(),
  }
}

function conservativeKeywordsFromText(text: string): string[] | undefined {
  const line = String(text || '').split(/\r?\n/)[0] || ''
  const parts = line
    .split(/[,，、\s]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!parts.length) return undefined
  return parts.slice(0, 8)
}

function deriveTitleFromRawMineArchive(archive: RawMineArchive): string {
  const t1 = String(archive.title || '').trim()
  if (t1) return t1.slice(0, 120)
  const dj = archive.derivedJson?.title
  if (typeof dj === 'string' && dj.trim()) return dj.trim().slice(0, 120)
  const lines = String(archive.rawMarkdown || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines[0]) return lines[0].replace(/^#\s+/, '').slice(0, 120)
  return `${archive.presetKey} · ${String(archive.runId).slice(0, 12)}`
}

/** 派生 JSON 辅助说明（不替代 rawMarkdown 正文） */
function derivedJsonAuxiliaryNotes(archive: RawMineArchive): string {
  const dj = archive.derivedJson
  if (!dj || typeof dj !== 'object') return ''
  const parts: string[] = []
  if (Array.isArray(dj.heatReasonCategories) && dj.heatReasonCategories.length) {
    parts.push(`热播分类（派生）: ${dj.heatReasonCategories.slice(0, 8).join('、')}`)
  }
  if (Array.isArray(dj.mineValues) && dj.mineValues.length) {
    parts.push(`原矿价值要点（派生）: ${dj.mineValues.slice(0, 5).join('；')}`)
  }
  if (Array.isArray(dj.works) && dj.works.length) {
    const names = dj.works
      .map((w) => (w && typeof w.name === 'string' ? w.name.trim() : ''))
      .filter(Boolean)
    if (names.length) {
      parts.push(`作品块（派生 ${dj.works.length} 条）: ${names.slice(0, 5).join('、')}`)
    }
  }
  if (typeof dj.timeRange === 'string' && dj.timeRange.trim()) {
    parts.push(`时间范围（派生）: ${dj.timeRange.trim().slice(0, 200)}`)
  }
  return parts.join('\n')
}

export function buildResearchTopicCandidateDraftFromRawMineArchive(
  archive: RawMineArchive,
): ResearchTopicCandidateDraft {
  const t = researchTopicCandidateDraftRepo.createEmpty()
  const full = String(archive.rawMarkdown || '').trim()
  const ex = excerptResearchText(full)
  const title = deriveTitleFromRawMineArchive(archive)
  const aux = derivedJsonAuxiliaryNotes(archive)
  const summaryBase = ex.slice(0, 500) || `[待补充] ${title}`
  const summary = aux ? `${summaryBase}\n\n—\n${aux}`.slice(0, 800) : summaryBase
  return {
    ...t,
    title,
    summary,
    keywords: conservativeKeywordsFromText(full),
    source_job_id: archive.jobId,
    source_job_name: `[原矿] ${String(archive.title || archive.presetKey).slice(0, 80)}`,
    source_run_id: archive.runId,
    source_run_at: null,
    source_excerpt: ex,
    raw_research_text: full,
    raw_mine_archive_id: archive.id,
    status: 'draft',
    updated_at: new Date().toISOString(),
  }
}

export function buildRuleCandidateDraftFromRawMineArchive(archive: RawMineArchive): RuleCandidateDraft {
  const base = ruleCandidateDraftRepo.createEmpty({
    source_refinement_id: RESEARCH_MANUAL_SOURCE_REFINEMENT_ID,
    dimension: 'constraints',
    evidence_archive_ids: [],
  })
  const full = String(archive.rawMarkdown || '').trim()
  const ex = excerptResearchText(full)
  const envelope = buildRawMineArchiveEnvelope(archive)
  const aux = derivedJsonAuxiliaryNotes(archive)
  const title = deriveTitleFromRawMineArchive(archive)
  return {
    ...base,
    title: `[原矿→候选] ${title.slice(0, 100)}`,
    rule_text: [
      '[待精炼] 以下为原矿档案 rawMarkdown 摘录（真源为 Markdown；派生 JSON 仅作辅助）。',
      aux ? ['', '[派生 JSON 摘要]', aux, ''].join('\n') : '',
      '',
      ex || '（rawMarkdown 为空）',
    ]
      .filter((x) => x !== '')
      .join('\n'),
    rationale_text: `来源：原矿档案 RawMineArchive。archiveId=${archive.id}，job=${archive.jobId}，run=${archive.runId}，preset=${archive.presetKey}。`,
    raw_extraction_output: JSON.stringify(envelope),
    status: 'draft',
    updated_at: new Date().toISOString(),
  }
}

export function buildTemplateCandidateDraftFromRawMineArchive(archive: RawMineArchive): TemplateCandidateDraft {
  const base = templateCandidateDraftRepo.createEmpty({
    source_refinement_id: RESEARCH_MANUAL_SOURCE_REFINEMENT_ID,
    dimension: 'output',
    evidence_archive_ids: [],
  })
  const full = String(archive.rawMarkdown || '').trim()
  const ex = excerptResearchText(full)
  const envelope = buildRawMineArchiveEnvelope(archive)
  const aux = derivedJsonAuxiliaryNotes(archive)
  const title = deriveTitleFromRawMineArchive(archive)
  return {
    ...base,
    title: `[原矿→候选] ${title.slice(0, 100)}`,
    template_text: [
      '[待完善] 以下为原矿档案 rawMarkdown，可整理为 PromptTemplate 结构块草案（派生 JSON 仅作辅助）。',
      aux ? ['', '[派生 JSON 摘要]', aux, ''].join('\n') : '',
      '',
      ex || '（rawMarkdown 为空）',
    ]
      .filter((x) => x !== '')
      .join('\n'),
    suggested_blocks_text: '（待人工：按 role/skills/style/constraints/output/retrieval 拆分）',
    raw_extraction_output: JSON.stringify(envelope),
    status: 'draft',
    updated_at: new Date().toISOString(),
  }
}

export function buildResearchTopicCandidateDraft(
  job: ResearchJob,
  run: ResearchRunItem,
): ResearchTopicCandidateDraft {
  const t = researchTopicCandidateDraftRepo.createEmpty()
  const full = String(run.summary || '').trim()
  const ex = excerptResearchText(full)
  return {
    ...t,
    title: deriveTitleFromRun(job, run),
    summary: ex.slice(0, 500) || `[待补充] ${job.name} run ${run.runId}`,
    keywords: conservativeKeywords(run),
    source_job_id: job.id,
    source_job_name: job.name || '',
    source_run_id: run.runId,
    source_run_at: run.startedAt || run.finishedAt || null,
    source_excerpt: ex,
    raw_research_text: full,
    status: 'draft',
    updated_at: new Date().toISOString(),
  }
}

export function buildRuleCandidateDraftFromResearch(
  job: ResearchJob,
  run: ResearchRunItem,
): RuleCandidateDraft {
  const base = ruleCandidateDraftRepo.createEmpty({
    source_refinement_id: RESEARCH_MANUAL_SOURCE_REFINEMENT_ID,
    dimension: 'constraints',
    evidence_archive_ids: [],
  })
  const full = String(run.summary || '').trim()
  const ex = excerptResearchText(full)
  const envelope = buildResearchEnvelope(job, run)
  return {
    ...base,
    title: `[研究→候选] ${deriveTitleFromRun(job, run).slice(0, 100)}`,
    rule_text: [
      '[待精炼] 以下为 OpenClaw 研究 run 摘录，请改写为可执行规则（远端仍为真源）。',
      '',
      ex || '（run.summary 为空）',
    ].join('\n'),
    rationale_text: `来源：定时研究 run 手动写入候选层。job=${job.id}，run=${run.runId}。`,
    raw_extraction_output: JSON.stringify(envelope),
    status: 'draft',
    updated_at: new Date().toISOString(),
  }
}

export function buildTemplateCandidateDraftFromResearch(
  job: ResearchJob,
  run: ResearchRunItem,
): TemplateCandidateDraft {
  const base = templateCandidateDraftRepo.createEmpty({
    source_refinement_id: RESEARCH_MANUAL_SOURCE_REFINEMENT_ID,
    dimension: 'output',
    evidence_archive_ids: [],
  })
  const full = String(run.summary || '').trim()
  const ex = excerptResearchText(full)
  const envelope = buildResearchEnvelope(job, run)
  return {
    ...base,
    title: `[研究→候选] ${deriveTitleFromRun(job, run).slice(0, 100)}`,
    template_text: [
      '[待完善] 以下为研究 run 文本，可整理为 PromptTemplate 结构块草案。',
      '',
      ex || '（run.summary 为空）',
    ].join('\n'),
    suggested_blocks_text: '（待人工：按 role/skills/style/constraints/output/retrieval 拆分）',
    raw_extraction_output: JSON.stringify(envelope),
    status: 'draft',
    updated_at: new Date().toISOString(),
  }
}
