import type { PromptDimensionTerm, RenderConfig, RenderScenario, JimengParams } from '../../domain/models'
import type { StylePreset } from './styleLock'
import { mapToJimengParams } from './engineAdapters/jimengAdapter'

export type RenderOutput = { prompt: string; config: RenderConfig; engineParams: JimengParams }

function norm(s: unknown) {
  return String(s ?? '').trim()
}

function includesAny(haystack: string, list: string[]) {
  const h = haystack.toLowerCase()
  return list.some((x) => x && h.includes(String(x).toLowerCase()))
}

function uniqueParts(parts: string[]) {
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of parts) {
    const s = norm(p)
    if (!s) continue
    const k = s.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(s)
  }
  return out
}

function classifyScenario(selectedTerms: PromptDimensionTerm[]) {
  const text = selectedTerms.map((t) => t.name).join('，')
  if (!text.trim()) return 'general' as const

  const portraitKeys = ['人像', '肖像', '头像', '半身', '特写', '模特', '人物', '女孩', '男孩', '面部', '皮肤', '发丝']
  const landscapeKeys = ['风景', '山', '海', '湖', '森林', '天空', '日落', '城市', '街景', '沙漠', '雪山', '草原']
  const productKeys = ['产品', '商品', '电商', '包装', '静物', '摆拍', '展台', '白底', '摄影棚', '材质', 'logo']

  if (includesAny(text, productKeys)) return 'product' as const
  if (includesAny(text, portraitKeys)) return 'portrait' as const
  if (includesAny(text, landscapeKeys)) return 'landscape' as const
  return 'general' as const
}

function baseConfigForScenario(s: RenderScenario): RenderConfig {
  switch (s) {
    case 'portrait':
      return {
        scenario: s,
        aspectRatio: '3:4',
        styleStrength: 55,
        detailStrength: 78,
        constraintStrength: 60,
        negative: ['畸形手', '多余手指', '低清晰度', '模糊', '噪点'],
      }
    case 'landscape':
      return {
        scenario: s,
        aspectRatio: '16:9',
        styleStrength: 55,
        detailStrength: 70,
        constraintStrength: 45,
        negative: ['低清晰度', '模糊', '过曝', '脏画面'],
      }
    case 'product':
      return {
        scenario: s,
        aspectRatio: '1:1',
        styleStrength: 40,
        detailStrength: 75,
        constraintStrength: 75,
        negative: ['文字乱码', '畸形', '低清晰度', '模糊'],
      }
    default:
      return {
        scenario: s,
        aspectRatio: '4:3',
        styleStrength: 50,
        detailStrength: 72,
        constraintStrength: 55,
      }
  }
}

function applyDefaultConfigPreference(
  base: RenderConfig,
  pref?: {
    scenario: RenderScenario
    aspectRatio: string
    styleStrength: number
    detailStrength: number
    constraintStrength: number
  } | null,
) {
  if (!pref) return base
  return {
    ...base,
    aspectRatio: String(pref.aspectRatio || '').trim() || base.aspectRatio,
    styleStrength: Number.isFinite(Number(pref.styleStrength)) ? Number(pref.styleStrength) : base.styleStrength,
    detailStrength: Number.isFinite(Number(pref.detailStrength)) ? Number(pref.detailStrength) : base.detailStrength,
    constraintStrength: Number.isFinite(Number(pref.constraintStrength)) ? Number(pref.constraintStrength) : base.constraintStrength,
  }
}

export function defaultRenderConfig(): RenderConfig {
  return baseConfigForScenario('general')
}

export function normalizeRenderConfig(input: unknown): RenderConfig {
  const obj = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const scenarioRaw = obj.scenario
  const scenario: RenderScenario =
    scenarioRaw === 'portrait' || scenarioRaw === 'landscape' || scenarioRaw === 'product' || scenarioRaw === 'general'
      ? scenarioRaw
      : 'general'
  const aspectRatio = typeof obj.aspectRatio === 'string' && obj.aspectRatio.trim() ? obj.aspectRatio.trim() : baseConfigForScenario(scenario).aspectRatio
  const styleStrength = Number.isFinite(Number(obj.styleStrength)) ? Number(obj.styleStrength) : baseConfigForScenario(scenario).styleStrength
  const detailStrength = Number.isFinite(Number(obj.detailStrength)) ? Number(obj.detailStrength) : baseConfigForScenario(scenario).detailStrength
  const constraintStrength = Number.isFinite(Number(obj.constraintStrength)) ? Number(obj.constraintStrength) : baseConfigForScenario(scenario).constraintStrength
  const negative = Array.isArray(obj.negative) ? obj.negative.filter((x) => typeof x === 'string') : baseConfigForScenario(scenario).negative
  return {
    scenario,
    aspectRatio,
    styleStrength,
    detailStrength,
    constraintStrength,
    negative,
  }
}

function applyStylePresetToConfig(cfg: RenderConfig, preset: StylePreset | null | undefined) {
  if (!preset) return cfg
  switch (preset.id) {
    case 'anime':
      return {
        ...cfg,
        styleStrength: Math.min(90, cfg.styleStrength + 20),
        detailStrength: Math.min(90, cfg.detailStrength + 5),
        constraintStrength: Math.max(35, cfg.constraintStrength - 5),
      }
    case 'realistic':
      return {
        ...cfg,
        styleStrength: Math.max(25, cfg.styleStrength - 5),
        detailStrength: Math.min(95, cfg.detailStrength + 10),
        constraintStrength: Math.min(90, cfg.constraintStrength + 5),
      }
    case 'cinematic':
    default:
      return {
        ...cfg,
        styleStrength: Math.min(85, cfg.styleStrength + 10),
        detailStrength: Math.min(90, cfg.detailStrength + 5),
      }
  }
}

function enhancePrompt(prompt: string, scenario: RenderScenario, preset: StylePreset | null | undefined) {
  const base = norm(prompt)
  const extras: string[] = []

  // 质量词（强制统一）
  if (!base.includes('超清') || !base.includes('最佳质量')) {
    extras.push('超清，最佳质量')
  }

  // 场景轻增强：不改变原意，只补可通用的细节/质感
  if (scenario === 'portrait') {
    extras.push('皮肤细腻', '发丝清晰', '焦点清晰')
  } else if (scenario === 'landscape') {
    extras.push('层次分明', '细节丰富', '空气透视')
  } else if (scenario === 'product') {
    extras.push('材质纹理清晰', '干净背景', '边缘锐利')
  } else {
    extras.push('细节丰富', '纹理清晰')
  }

  // 若 preset 提供 include_terms（多维），把 style/lighting/details/quality 里的 include 作为补强提示
  const include = preset?.include_terms
  if (include) {
    for (const d of ['style', 'lighting', 'details', 'quality'] as const) {
      const list = include[d]
      if (!Array.isArray(list)) continue
      for (const t of list) extras.push(t)
    }
  }

  const merged = uniqueParts([base, ...extras]).filter(Boolean).join('，')
  return merged
}

export function generateRenderOutput(args: {
  prompt: string
  selectedTerms: PromptDimensionTerm[]
  stylePreset: StylePreset | null
  defaultConfigPreference?: {
    scenario: RenderScenario
    aspectRatio: string
    styleStrength: number
    detailStrength: number
    constraintStrength: number
  } | null
}): RenderOutput {
  const scenario = classifyScenario(Array.isArray(args.selectedTerms) ? args.selectedTerms : [])
  const chosenScenario =
    scenario === 'general' && args.defaultConfigPreference?.scenario ? args.defaultConfigPreference.scenario : scenario
  const baseCfg = baseConfigForScenario(chosenScenario)
  const preferredCfg = applyDefaultConfigPreference(baseCfg, args.defaultConfigPreference || null)
  const cfg = applyStylePresetToConfig(preferredCfg, args.stylePreset)
  const finalPrompt = enhancePrompt(args.prompt, scenario, args.stylePreset)
  const engineParams = mapToJimengParams(cfg)

  return { prompt: finalPrompt, config: cfg, engineParams }
}

