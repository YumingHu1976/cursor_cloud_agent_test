export type BenchmarkVerdict = 'weak' | 'mixed' | 'strong'

export type BenchmarkSampleResult = {
  sampleId: string
  label: string
  score?: number
  verdict: BenchmarkVerdict
  notes: string
}

export type BenchmarkRecommendation = 'hold' | 'review' | 'publishable'

/** 一次 candidate × benchmark set 的评测运行记录 */
export type MiningPromptBenchmarkRun = {
  id: string
  candidateKey: string
  benchmarkSetKey: string
  summaryMarkdown: string
  recommendation: BenchmarkRecommendation
  averageScore?: number
  sampleResults: BenchmarkSampleResult[]
  createdAt: string
}
