import type { PromptArchiveDecomposition } from '../../domain/models'

function nowIso() {
  return new Date().toISOString()
}

const BUCKETS: Array<{
  field: keyof Omit<PromptArchiveDecomposition, 'archive_id' | 'updated_at'>
  patterns: RegExp[]
}> = [
  {
    field: 'role_part',
    patterns: [/角色|人设|你是|你是一位|身份|role\b|persona/i],
  },
  {
    field: 'skill_part',
    patterns: [/技能|能力|擅长|工具|方法论|workflow|skills?/i],
  },
  {
    field: 'style_part',
    patterns: [/风格|语气|口吻|文风|tone|style/i],
  },
  {
    field: 'constraints_part',
    patterns: [/禁止|不要|不能|约束|边界|限制|constraint|must not|禁止事项/i],
  },
  {
    field: 'output_part',
    patterns: [/输出|格式|markdown|json|结构|模板|示例输出|output|schema/i],
  },
  {
    field: 'retrieval_part',
    patterns: [/检索|知识库|RAG|引用|资料|上下文|retrieval|context/i],
  },
  {
    field: 'example_part',
    patterns: [/示例|样例|例如|e\.g\.|example/i],
  },
]

/** 启发式分段：按段落关键词归入各槽位；未命中段落留在 notes 提示中 */
export function heuristicDecomposeArchive(
  archive_id: string,
  raw_text: string,
): PromptArchiveDecomposition {
  const empty: PromptArchiveDecomposition = {
    archive_id,
    role_part: '',
    skill_part: '',
    style_part: '',
    constraints_part: '',
    output_part: '',
    retrieval_part: '',
    example_part: '',
    decomposition_notes: '',
    updated_at: nowIso(),
  }

  const text = raw_text.trim()
  if (!text) {
    empty.decomposition_notes = '原文为空，无法启发式拆解。'
    return empty
  }

  const chunks = text.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean)
  if (chunks.length === 0) {
    empty.output_part = text
    empty.decomposition_notes =
      '整段无空行分段，已暂存到「输出」字段；可手工调整或尝试 AI 辅助拆解。'
    empty.updated_at = nowIso()
    return empty
  }

  const unmatched: string[] = []

  for (const chunk of chunks) {
    let hit: (typeof BUCKETS)[number]['field'] | null = null
    for (const b of BUCKETS) {
      if (b.patterns.some((re) => re.test(chunk))) {
        hit = b.field
        break
      }
    }
    if (hit) {
      const cur = String(empty[hit] ?? '').trim()
      empty[hit] = cur ? `${cur}\n\n${chunk}` : chunk
    } else {
      unmatched.push(chunk)
    }
  }

  if (unmatched.length) {
    const note = `未自动归类的段落（${unmatched.length} 段）已附在下方，请手工归入各字段。\n\n${unmatched.join(
      '\n\n---\n\n',
    )}`
    empty.decomposition_notes = empty.decomposition_notes
      ? `${empty.decomposition_notes}\n\n${note}`
      : note
  } else {
    empty.decomposition_notes = '启发式拆解完成：请核对各字段，必要时手工微调。'
  }

  empty.updated_at = nowIso()
  return empty
}
