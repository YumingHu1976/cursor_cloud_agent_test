import type { ResearchJob, ResearchRunItem } from './client'
import type {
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
