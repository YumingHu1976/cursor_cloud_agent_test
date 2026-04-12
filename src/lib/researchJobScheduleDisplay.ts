/**
 * 定时研究任务调度：人话摘要 + 技术原文补充（仅前端展示，不改任务数据结构）。
 * scheduleType 与后端 ResearchJob 一致：cron | every | at。
 */

export type ResearchJobScheduleInput = {
  scheduleType: string
  scheduleValue: string
  timezone: string
}

function splitCronFiveFields(raw: string): string[] | null {
  const t = String(raw || '').trim()
  if (!t) return null
  const parts = t.split(/\s+/).filter(Boolean)
  if (parts.length < 5) return null
  return parts.slice(0, 5)
}

/** 将 cron 五段尝试译为人话；无法可靠推断时返回 null */
function cronToHuman(parts: string[], timezoneLabel: string): string | null {
  const [minF, hourF, domF, monF, dowF] = parts
  const dowOk = dowF === '*' || dowF === '?'

  // 每分钟级：*/1 * * * * 或 * * * * *（后者语义依赖上游，保守标注）
  if (hourF === '*' && domF === '*' && monF === '*' && dowOk) {
    if (minF === '*/1') return '每 1 分钟执行一次'
    if (minF === '*') return 'cron 为每分钟字段全 *（语义依赖上游，请结合 Admin 核对）'
    const stepM = minF.match(/^\*\/(\d+)$/)
    if (stepM) {
      const n = Number(stepM[1])
      if (Number.isFinite(n) && n > 0) {
        if (n === 30) return '每 30 分钟执行一次'
        if (n === 60) return '每 60 分钟执行一次（约等于每小时）'
        return `每 ${n} 分钟执行一次`
      }
    }
  }

  // 每小时整点：0 * * * *
  if (/^0$/.test(minF) && hourF === '*' && domF === '*' && monF === '*' && dowOk) {
    return '每小时整点执行一次'
  }

  // 每 N 小时（整分 0）：0 */N * * *
  const stepH = hourF.match(/^\*\/(\d+)$/)
  if (/^0$/.test(minF) && stepH && domF === '*' && monF === '*' && dowOk) {
    const n = Number(stepH[1])
    if (Number.isFinite(n) && n > 0) {
      return n === 1
        ? '每 1 小时执行一次（cron 为 0 */1 * * *）'
        : `每 ${n} 小时执行一次（cron 为 0 */${n} * * *）`
    }
  }

  // 每天固定时刻：M H * * *
  if (domF === '*' && monF === '*' && dowOk && /^\d+$/.test(hourF) && /^\d+$/.test(minF)) {
    const hh = hourF.padStart(2, '0')
    const mm = minF.padStart(2, '0')
    const tz = timezoneLabel.trim() || '未填时区'
    return `每天 ${hh}:${mm}（时区 ${tz}）`
  }

  return null
}

function everyToHuman(value: string): string | null {
  const t = String(value || '').trim().toLowerCase().replace(/\s+/g, '')
  const m = t.match(/^(\d+(?:\.\d+)?)([smhd])$/)
  if (!m) return null
  const n = Number(m[1])
  const u = m[2]
  if (!Number.isFinite(n) || n <= 0) return null
  if (u === 's') return n === 1 ? '每 1 秒执行一次' : `每 ${n} 秒执行一次`
  if (u === 'm') return n === 1 ? '每 1 分钟执行一次' : `每 ${n} 分钟执行一次`
  if (u === 'h') return n === 1 ? '每 1 小时执行一次' : `每 ${n} 小时执行一次`
  if (u === 'd') return n === 1 ? '每 1 天执行一次' : `每 ${n} 天执行一次`
  return null
}

function atToHuman(value: string, timezone: string): string {
  const raw = String(value || '').trim()
  if (!raw) return '未配置 at 时间'
  const ms = Date.parse(raw)
  if (!Number.isFinite(ms)) return `定时单次（at）：${raw}`
  try {
    const tz = String(timezone || '').trim() || undefined
    const when = new Date(ms).toLocaleString('zh-CN', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    return `计划于 ${when} 执行（时区 ${tz || '本地'}）`
  } catch {
    return `计划于 ${raw} 执行`
  }
}

/**
 * @returns primary 人话主文案；secondary 含类型原文 + 时区，供小字补充
 */
export function getResearchJobScheduleDisplay(job: ResearchJobScheduleInput): {
  primary: string
  secondary: string
} {
  const st = String(job.scheduleType || '').trim().toLowerCase()
  const sv = String(job.scheduleValue || '').trim()
  const tz = String(job.timezone || '').trim() || 'Asia/Shanghai'

  let primary = ''
  if (st === 'cron') {
    const parts = splitCronFiveFields(sv)
    const human = parts ? cronToHuman(parts, tz) : null
    primary = human || `自定义 cron：${sv || '（空）'}`
  } else if (st === 'every') {
    primary = everyToHuman(sv) || `自定义周期（every）：${sv || '（空）'}`
  } else if (st === 'at') {
    primary = atToHuman(sv, tz)
  } else if (st) {
    primary = `调度类型「${st}」：${sv || '（空）'}`
  } else {
    primary = '未配置调度'
  }

  const secondary = [`${st || '—'}：${sv || '—'}`, `时区：${tz}`].join(' · ')
  return { primary, secondary }
}
