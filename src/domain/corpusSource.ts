/** 语料来源类型（本轮仅本地目录） */
export type CorpusSourceKind = 'local_folder'

import type { AssetType } from './assetIdentity'

/** 原矿供给来源资产：定义从哪一目录取材，不等于 prompt、不等于熔炼结果 */
export type CorpusSource = {
  id: string
  /** 资产主类型（旧数据缺省；接口层会补默认 corpus_source） */
  assetType?: AssetType
  key: string
  name: string
  description?: string
  kind: CorpusSourceKind
  /** 语料根目录（服务端路径，持久化为解析后的绝对路径） */
  rootPath: string
  includeGlobs?: string[]
  excludeGlobs?: string[]
  maxFiles?: number
  status: 'draft' | 'published'
  version: number
  createdAt: string
  updatedAt: string
  origin: 'user'
}

export type CorpusQueryItem = {
  path: string
  fileName: string
  snippet: string
  score: number
  /** 朴素排序依据（如「文件名命中」「按路径回退排序」） */
  matchReason?: string
}
