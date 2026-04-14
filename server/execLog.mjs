function nowIso() {
  return new Date().toISOString()
}

export function newExecTraceId(prefix = 'exec') {
  const rand = Math.random().toString(36).slice(2, 8)
  return `${prefix}_${Date.now().toString(36)}_${rand}`
}

/**
 * 统一结构化日志：便于 grep/对账。
 * - 不要塞入大对象/正文；只记录关键字段与长度
 * - event 用稳定短字符串（例：research.trigger.start）
 */
export function logExecEvent(level, event, fields = {}) {
  const lv = level === 'warn' || level === 'error' ? level : 'info'
  const base = {
    ts: nowIso(),
    level: lv,
    event: String(event || '').trim() || 'unknown',
    ...fields,
  }
  try {
    const line = JSON.stringify(base)
    if (lv === 'error') console.error(line)
    else if (lv === 'warn') console.warn(line)
    else console.log(line)
  } catch {
    // fallback（极少发生）
    const msg = `[${base.level}] ${base.event}`
    if (lv === 'error') console.error(msg, fields)
    else if (lv === 'warn') console.warn(msg, fields)
    else console.log(msg, fields)
  }
}

