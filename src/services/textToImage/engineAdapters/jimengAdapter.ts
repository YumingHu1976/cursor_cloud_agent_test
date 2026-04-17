import type { JimengParams, RenderConfig } from '../../../domain/models'

function bucket3(v: number): '强' | '中' | '弱' {
  const n = Number(v)
  if (Number.isFinite(n) && n >= 70) return '强'
  if (Number.isFinite(n) && n >= 40) return '中'
  return '弱'
}

function bucketDetail(v: number): '高' | '中' | '低' {
  const n = Number(v)
  if (Number.isFinite(n) && n >= 75) return '高'
  if (Number.isFinite(n) && n >= 50) return '中'
  return '低'
}

function mapAspectRatio(ar: string) {
  const s = String(ar || '').trim()
  if (s === '1:1') return '方图（1:1）'
  if (s === '3:4' || s === '9:16') return `竖图（${s}）`
  if (s === '16:9' || s === '4:3') return `宽屏（${s}）`
  return s ? `自定义比例（${s}）` : '默认比例'
}

export function mapToJimengParams(config: RenderConfig): JimengParams {
  const neg = Array.isArray(config.negative) ? config.negative : []
  const negative_prompt = neg.map((x) => String(x || '').trim()).filter(Boolean).join('，')

  // quality：以 detailStrength 与 constraintStrength 组合出档位（简单启发式）
  const quality: '高清' | '标准' =
    config.detailStrength >= 70 || config.constraintStrength >= 70 ? '高清' : '标准'

  return {
    aspect_ratio: mapAspectRatio(config.aspectRatio),
    style_strength: bucket3(config.styleStrength),
    detail_level: bucketDetail(config.detailStrength),
    quality,
    negative_prompt: negative_prompt || undefined,
  }
}

export function normalizeJimengParams(input: unknown, fallbackConfig?: RenderConfig): JimengParams {
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const ar = typeof obj.aspect_ratio === 'string' ? obj.aspect_ratio : ''
  const ss = obj.style_strength
  const dl = obj.detail_level
  const q = obj.quality
  const neg = typeof obj.negative_prompt === 'string' ? obj.negative_prompt : undefined

  const ok =
    ar &&
    (ss === '强' || ss === '中' || ss === '弱') &&
    (dl === '高' || dl === '中' || dl === '低') &&
    (q === '高清' || q === '标准')

  if (ok) {
    return {
      aspect_ratio: ar,
      style_strength: ss as any,
      detail_level: dl as any,
      quality: q as any,
      negative_prompt: neg && neg.trim() ? neg.trim() : undefined,
    }
  }

  if (fallbackConfig) return mapToJimengParams(fallbackConfig)
  // 最小兜底（尽量不抛异常）
  return {
    aspect_ratio: ar || '默认比例',
    style_strength: ss === '强' || ss === '中' || ss === '弱' ? (ss as any) : '中',
    detail_level: dl === '高' || dl === '中' || dl === '低' ? (dl as any) : '中',
    quality: q === '高清' || q === '标准' ? (q as any) : '标准',
    negative_prompt: neg && neg.trim() ? neg.trim() : undefined,
  }
}

