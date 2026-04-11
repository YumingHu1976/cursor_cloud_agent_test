import type { ResearchTopicCandidateDraft, RuleCandidateDraft, TemplateCandidateDraft } from '../domain/models'
import {
  researchTopicCandidateDraftRepo,
  ruleCandidateDraftRepo,
  templateCandidateDraftRepo,
} from '../storage/repos'

/** 与 researchCandidateIngest 写入的 envelope 一致 */
export function parseResearchManualEnvelope(
  raw: string,
): { jobId: string; runId: string } | null {
  if (!raw || !raw.trim().startsWith('{')) return null
  try {
    const j = JSON.parse(raw) as {
      source?: string
      job?: { id?: string }
      run?: { runId?: string }
    }
    if (j?.source !== 'research_manual') return null
    const jobId = String(j.job?.id || '').trim()
    const runId = String(j.run?.runId || '').trim()
    if (!jobId || !runId) return null
    return { jobId, runId }
  } catch {
    return null
  }
}

export function findDuplicateResearchRuleDraft(
  list: RuleCandidateDraft[],
  jobId: string,
  runId: string,
): RuleCandidateDraft | undefined {
  const norm = ruleCandidateDraftRepo.normalizeList(list)
  return norm.find((d) => {
    const env = parseResearchManualEnvelope(d.raw_extraction_output)
    return env && env.jobId === jobId && env.runId === runId
  })
}

export function findDuplicateResearchTemplateDraft(
  list: TemplateCandidateDraft[],
  jobId: string,
  runId: string,
): TemplateCandidateDraft | undefined {
  const norm = templateCandidateDraftRepo.normalizeList(list)
  return norm.find((d) => {
    const env = parseResearchManualEnvelope(d.raw_extraction_output)
    return env && env.jobId === jobId && env.runId === runId
  })
}

export function findDuplicateResearchTopicDraft(
  list: ResearchTopicCandidateDraft[],
  jobId: string,
  runId: string,
): ResearchTopicCandidateDraft | undefined {
  const j = String(jobId || '').trim()
  const r = String(runId || '').trim()
  if (!j || !r) return undefined
  const norm = researchTopicCandidateDraftRepo.normalizeList(list)
  return norm.find((t) => t.source_job_id === j && t.source_run_id === r)
}

function readJsonArray(key: string): unknown[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const j = JSON.parse(raw)
    return Array.isArray(j) ? j : []
  } catch {
    return []
  }
}

export function readRuleCandidateDraftsFromStorage(): RuleCandidateDraft[] {
  return ruleCandidateDraftRepo.normalizeList(
    readJsonArray(ruleCandidateDraftRepo.storageKey),
  )
}

export function readTemplateCandidateDraftsFromStorage(): TemplateCandidateDraft[] {
  return templateCandidateDraftRepo.normalizeList(
    readJsonArray(templateCandidateDraftRepo.storageKey),
  )
}

export function readResearchTopicCandidateDraftsFromStorage(): ResearchTopicCandidateDraft[] {
  return researchTopicCandidateDraftRepo.normalizeList(
    readJsonArray(researchTopicCandidateDraftRepo.storageKey),
  )
}
