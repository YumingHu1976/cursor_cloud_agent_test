export type MiningPromptCandidateStatus = 'draft' | 'candidate' | 'published' | 'archived'

export type MiningPromptCandidateBenchmarkSummary = {
  benchmarkSetKey?: string
  sampleCount: number
  passedSampleCount: number
  averageScore?: number
  recommendation?: 'hold' | 'review' | 'publishable'
}

/** 由反推结果保存的候选挖矿 Prompt 资产（不自动替换 MiningPreset） */
export type MiningPromptCandidate = {
  id: string
  key: string
  name: string
  description?: string
  status: MiningPromptCandidateStatus
  version: number
  candidateMiningPromptMarkdown: string
  refinementMarkdown?: string
  dimensionsToAdd: string[]
  anglesToStrengthen: string[]
  questionsToRemove: string[]
  retrievalHints: string[]
  sourceRefinementProfileKey?: string
  sourceRefinementProfileVersion?: number
  sourceSmeltPromptProfileKey?: string
  sourceSmeltPromptProfileVersion?: number
  sourceContentDimensionSchemaKey?: string
  sourceContentDimensionSchemaVersion?: number
  latestBenchmarkRunId?: string
  latestBenchmarkSummary?: MiningPromptCandidateBenchmarkSummary
  createdAt: string
  updatedAt: string
  origin: 'user'
}
