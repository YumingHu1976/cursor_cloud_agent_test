import type { DraftStatus } from '../domain/models'

/** 选题候选等无正式升格目标时，不在 UI 中提供「已升格」手选（仍兼容读入 promoted）。 */
export const DRAFT_STATUSES_TOPIC: DraftStatus[] = ['draft', 'curated', 'rejected']

/** 规则/模板候选：含升格终态。 */
export const DRAFT_STATUSES_CANDIDATE_FULL: DraftStatus[] = [
  'draft',
  'curated',
  'rejected',
  'promoted',
]

export function draftStatusLabelZh(s: DraftStatus): string {
  switch (s) {
    case 'draft':
      return '待处理'
    case 'curated':
      return '已采纳'
    case 'rejected':
      return '已废弃'
    case 'promoted':
      return '已升格'
  }
}

export function draftStatusSelectLabel(s: DraftStatus): string {
  return `${s} · ${draftStatusLabelZh(s)}`
}
