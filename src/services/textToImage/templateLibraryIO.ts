import type { RenderConfig, RenderSnapshot } from '../../domain/models'
import { normalizeRenderConfig } from './renderEngine'

export type TemplateLibraryExportV1 = {
  type: 'story_forge_lab_template_library'
  version: 1
  exported_at: string
  items: RenderSnapshot[]
}

export function buildTemplateLibraryExport(items: RenderSnapshot[]): TemplateLibraryExportV1 {
  const list = Array.isArray(items) ? items : []
  return {
    type: 'story_forge_lab_template_library',
    version: 1,
    exported_at: new Date().toISOString(),
    items: list,
  }
}

export function validateTemplateLibraryImport(data: unknown): { ok: true; payload: TemplateLibraryExportV1 } | { ok: false } {
  if (!data || typeof data !== 'object') return { ok: false }
  const obj = data as Record<string, unknown>
  if (obj.type !== 'story_forge_lab_template_library') return { ok: false }
  if (typeof obj.version !== 'number') return { ok: false }
  if (!Array.isArray(obj.items)) return { ok: false }
  const exported_at = typeof obj.exported_at === 'string' ? obj.exported_at : ''
  return {
    ok: true,
    payload: {
      type: 'story_forge_lab_template_library',
      version: 1,
      exported_at,
      items: obj.items as any,
    },
  }
}

function safeStr(v: unknown) {
  return String(v ?? '').trim()
}

function setKey(ids: string[]) {
  const uniq = Array.from(new Set((Array.isArray(ids) ? ids : []).map((x) => safeStr(x)).filter(Boolean)))
  uniq.sort()
  return uniq.join('::')
}

function sameCoreConfig(a: RenderConfig, b: RenderConfig) {
  const aa = normalizeRenderConfig(a)
  const bb = normalizeRenderConfig(b)
  return (
    aa.scenario === bb.scenario &&
    safeStr(aa.aspectRatio) === safeStr(bb.aspectRatio) &&
    Number(aa.styleStrength) === Number(bb.styleStrength) &&
    Number(aa.detailStrength) === Number(bb.detailStrength) &&
    Number(aa.constraintStrength) === Number(bb.constraintStrength)
  )
}

export function isSameTemplate(a: RenderSnapshot, b: RenderSnapshot) {
  const ap = safeStr(a.prompt)
  const bp = safeStr(b.prompt)
  if (ap && bp && ap === bp) {
    const as = safeStr(a.style_preset_id ?? '')
    const bs = safeStr(b.style_preset_id ?? '')
    if (as !== bs) return false
    if (setKey(a.selected_term_ids) !== setKey(b.selected_term_ids)) return false
    if (!sameCoreConfig(a.config, b.config)) return false
    return true
  }
  return false
}

export function downloadJsonFile(filename: string, payload: unknown) {
  const text = JSON.stringify(payload, null, 2)
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function buildExportFilename(prefix: string) {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const yyyy = d.getFullYear()
  const MM = pad(d.getMonth() + 1)
  const dd = pad(d.getDate())
  const HH = pad(d.getHours())
  const mm = pad(d.getMinutes())
  const ss = pad(d.getSeconds())
  return `${prefix}_${yyyy}${MM}${dd}_${HH}${mm}${ss}.json`
}

