import type { AssetType } from './assetIdentity'

export type EvaluationBenchmarkSetStatus = 'draft' | 'published'

export type BenchmarkSample = {
  id: string
  label: string
  smeltExecutionJson: string
  notes?: string
  expectedFocus?: string[]
}

export type EvaluationBenchmarkSet = {
  id: string
  assetType?: AssetType
  key: string
  name: string
  description?: string
  status: EvaluationBenchmarkSetStatus
  version: number
  samples: BenchmarkSample[]
  evaluationPrompt: string
  createdAt: string
  updatedAt: string
  origin: 'builtin' | 'user'
}
