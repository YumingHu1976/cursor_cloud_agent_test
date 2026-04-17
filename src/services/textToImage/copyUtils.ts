export async function copyText(text: string) {
  const t = String(text || '').trim()
  if (!t) return
  try {
    await navigator.clipboard.writeText(t)
  } catch {
    // ignore
  }
}

export function formatCopyAll(args: {
  prompt: string
  config: Record<string, unknown>
  engineParams: Record<string, unknown>
}) {
  return [
    '【Prompt】',
    String(args.prompt || '').trim(),
    '',
    '【RenderConfig】',
    JSON.stringify(args.config ?? {}, null, 2),
    '',
    '【即梦参数】',
    JSON.stringify(args.engineParams ?? {}, null, 2),
  ].join('\n')
}

export function formatBatchPrompts(items: { prompt: string }[]) {
  const list = Array.isArray(items) ? items : []
  return list
    .map((x, i) => {
      const p = String(x?.prompt || '').trim()
      return [`--- 记录 ${i + 1} ---`, p].join('\n')
    })
    .join('\n\n')
}

export function formatBatchAll(
  items: {
    prompt: string
    config: Record<string, unknown>
    engineParams: Record<string, unknown>
    tags?: string[]
    note?: string
  }[],
) {
  const list = Array.isArray(items) ? items : []
  return list
    .map((x, i) => {
      const tags = Array.isArray(x?.tags) ? x.tags : []
      const note = String(x?.note || '')
      return [
        `--- 记录 ${i + 1} ---`,
        formatCopyAll({ prompt: x?.prompt || '', config: x?.config || {}, engineParams: x?.engineParams || {} }),
        '',
        '【标签】',
        tags.length ? tags.join(', ') : '',
        '',
        '【备注】',
        note,
      ].join('\n')
    })
    .join('\n\n')
}

