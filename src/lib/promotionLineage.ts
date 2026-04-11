import type { ForgeRule, PromptTemplate } from '../domain/models'
import { parseRawMineArchiveEnvelope, parseResearchManualEnvelope } from './researchCandidateDedupe'
import { forgeRuleRepo, promptTemplateRepo } from '../storage/repos'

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

export function readForgeRulesFromStorage(): ForgeRule[] {
  return forgeRuleRepo.normalizeList(readJsonArray(forgeRuleRepo.storageKey))
}

export function readPromptTemplatesFromStorage(): PromptTemplate[] {
  return promptTemplateRepo.normalizeList(readJsonArray(promptTemplateRepo.storageKey))
}

/** 从候选 raw_extraction_output 解析 research_manual 或原矿 envelope 的追溯字段（若有）。 */
export function extractResearchSourceFromCandidateRaw(raw: string): {
  jobId?: string
  runId?: string
  rawMineArchiveId?: string
} {
  const env = parseResearchManualEnvelope(raw)
  if (env) return { jobId: env.jobId, runId: env.runId }
  const mine = parseRawMineArchiveEnvelope(raw)
  if (mine) {
    return {
      jobId: mine.jobId,
      runId: mine.runId,
      rawMineArchiveId: mine.archiveId,
    }
  }
  return {}
}

export function findForgeRulePromotedFromCandidate(
  rules: ForgeRule[],
  candidateDraftId: string,
): ForgeRule | undefined {
  const id = String(candidateDraftId || '').trim()
  if (!id) return undefined
  return rules.find(
    (r) =>
      r.promoted_from_candidate_draft_id === id &&
      r.promoted_from_candidate_type === 'rule_candidate_draft',
  )
}

export function findPromptTemplatePromotedFromCandidate(
  templates: PromptTemplate[],
  candidateDraftId: string,
): PromptTemplate | undefined {
  const id = String(candidateDraftId || '').trim()
  if (!id) return undefined
  return templates.find(
    (t) =>
      t.promoted_from_candidate_draft_id === id &&
      t.promoted_from_candidate_type === 'template_candidate_draft',
  )
}
