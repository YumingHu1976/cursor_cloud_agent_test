import type { PromotedFromCandidateType } from '../domain/models'

type Props = {
  promoted_from_candidate_draft_id?: string
  promoted_from_candidate_type?: PromotedFromCandidateType
  promoted_at?: string
  source_research_job_id?: string
  source_research_run_id?: string
}

const TYPE_LABEL: Record<PromotedFromCandidateType, string> = {
  rule_candidate_draft: 'RuleCandidateDraft',
  template_candidate_draft: 'TemplateCandidateDraft',
}

/** 正式规则 / 正式模板编辑区附近的只读升格谱系条 */
export function FormalPromotionLineageBanner(props: Props) {
  if (!props.promoted_from_candidate_draft_id) return null
  const typeLabel = props.promoted_from_candidate_type
    ? TYPE_LABEL[props.promoted_from_candidate_type]
    : '（类型未记录）'
  const hasResearch = Boolean(props.source_research_job_id || props.source_research_run_id)

  return (
    <div className="rounded-lg border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-50/95">
      <div className="font-semibold text-amber-100">升格来源（只读）</div>
      <div className="mt-2 space-y-1 font-mono text-[11px] leading-relaxed text-amber-50/85">
        <div>候选类型: {typeLabel}</div>
        <div>promoted_from_candidate_draft_id: {props.promoted_from_candidate_draft_id}</div>
        {props.promoted_at && <div>promoted_at: {props.promoted_at}</div>}
        {hasResearch ? (
          <>
            <div className="pt-1 text-amber-100/90">Research 链（若有）</div>
            <div>source_research_job_id: {props.source_research_job_id || '—'}</div>
            <div>source_research_run_id: {props.source_research_run_id || '—'}</div>
          </>
        ) : (
          <div className="pt-1 text-amber-50/60">非 research_manual 信封或未写入 job/run 字段</div>
        )}
      </div>
    </div>
  )
}
