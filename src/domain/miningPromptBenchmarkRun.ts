export type BenchmarkVerdict = 'weak' | 'mixed' | 'strong'

export type BenchmarkSampleResult = {
  sampleId: string
  label: string
  score?: number
  verdict: BenchmarkVerdict
  notes: string
}

import type { RunType } from './assetIdentity'

export type BenchmarkRecommendation = 'hold' | 'review' | 'publishable'

/** 一次 candidate × benchmark set 的评测运行记录 */
export type MiningPromptBenchmarkRun = {
  id: string
  runType?: RunType
  /** 与 id 一致时可省略；旧数据由读取层补全 */
  runId?: string
  candidateKey: string
  benchmarkSetKey: string
  summaryMarkdown: string
  recommendation: BenchmarkRecommendation
  averageScore?: number
  sampleResults: BenchmarkSampleResult[]
  createdAt: string
}
