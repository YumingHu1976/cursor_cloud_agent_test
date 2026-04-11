/**
 * 将研究 run 写入候选时落在 raw_extraction_output 的内容，以可读块追加到升格表单的追溯区（与结构化谱系并存）。
 */
export function appendResearchEvidenceBlock(
  raw_extraction_output: string,
  maxChars = 6000,
): string {
  const raw = String(raw_extraction_output || '').trim()
  if (!raw) return ''
  let head = ''
  try {
    if (raw.startsWith('{')) {
      const j = JSON.parse(raw) as {
        source?: string
        job?: { id?: string; name?: string }
        run?: { runId?: string; startedAt?: string; finishedAt?: string }
      }
      if (j?.source === 'research_manual') {
        head = [
          '',
          '[Research manual — envelope]',
          `job.id: ${j.job?.id ?? '—'}`,
          `job.name: ${j.job?.name ?? '—'}`,
          `run.runId: ${j.run?.runId ?? '—'}`,
          `run.startedAt: ${j.run?.startedAt ?? '—'}`,
          `run.finishedAt: ${j.run?.finishedAt ?? '—'}`,
          '',
        ].join('\n')
      }
    }
  } catch {
    // ignore parse errors; still append raw below
  }
  const body = raw.length > maxChars ? `${raw.slice(0, maxChars)}…` : raw
  return ['', head, '[raw_extraction_output]', body, ''].filter(Boolean).join('\n')
}
