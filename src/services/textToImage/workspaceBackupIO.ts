import type { PromptDimensionRelation, PromptDimensionRecord, PromptDimensionTerm, RenderSnapshot, TextToImageSettings } from '../../domain/models'
import {
  promptDimensionRecordRepo,
  promptDimensionRelationRepo,
  promptDimensionTermRepo,
  promptTermKey,
  renderSnapshotRepo,
  textToImageComposeRestoreRepo,
  textToImageHistoryFilterRepo,
  textToImageSettingsRepo,
  textToImageTemplateRepo,
} from '../../storage/repos'
import { buildExportFilename, downloadJsonFile } from './templateLibraryIO'

export type WorkspaceBackupV1 = {
  type: 'story_forge_lab_text_to_image_workspace_backup'
  version: 1
  exported_at: string
  data: {
    terms: PromptDimensionTerm[]
    records: PromptDimensionRecord[]
    relations: PromptDimensionRelation[]
    snapshots: RenderSnapshot[]
    settings: TextToImageSettings
  }
}

function safeObj(v: unknown) {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
}

function readJson(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

export function buildWorkspaceBackupPayload(): WorkspaceBackupV1 {
  const rawTerms = readJson(promptDimensionTermRepo.storageKey)
  const rawRecords = readJson(promptDimensionRecordRepo.storageKey)
  const rawRelations = readJson(promptDimensionRelationRepo.storageKey)
  const rawSnapshots = readJson(renderSnapshotRepo.storageKey)

  return {
    type: 'story_forge_lab_text_to_image_workspace_backup',
    version: 1,
    exported_at: new Date().toISOString(),
    data: {
      terms: promptDimensionTermRepo.normalizeList(rawTerms),
      records: promptDimensionRecordRepo.normalizeList(rawRecords),
      relations: promptDimensionRelationRepo.normalizeList(rawRelations),
      snapshots: renderSnapshotRepo.normalizeList(rawSnapshots),
      settings: textToImageSettingsRepo.read(),
    },
  }
}

export function downloadWorkspaceBackup() {
  const payload = buildWorkspaceBackupPayload()
  downloadJsonFile(buildExportFilename('story_forge_workspace_backup'), payload)
}

export function validateWorkspaceBackupImport(data: unknown): { ok: true; payload: WorkspaceBackupV1 } | { ok: false } {
  const obj = safeObj(data)
  if (!obj) return { ok: false }
  if (obj.type !== 'story_forge_lab_text_to_image_workspace_backup') return { ok: false }
  if (typeof obj.version !== 'number') return { ok: false }
  const d = safeObj(obj.data)
  if (!d) return { ok: false }
  if (!Array.isArray((d as any).terms)) return { ok: false }
  if (!Array.isArray((d as any).records)) return { ok: false }
  if (!Array.isArray((d as any).relations)) return { ok: false }
  if (!Array.isArray((d as any).snapshots)) return { ok: false }
  if (!safeObj((d as any).settings)) return { ok: false }
  return { ok: true, payload: obj as any }
}

function relationKey(a: string, b: string) {
  const aa = String(a || '').trim()
  const bb = String(b || '').trim()
  if (!aa || !bb || aa === bb) return ''
  return aa < bb ? `${aa}::${bb}` : `${bb}::${aa}`
}

function setKey(ids: string[]) {
  const uniq = Array.from(new Set((Array.isArray(ids) ? ids : []).map((x) => String(x || '').trim()).filter(Boolean)))
  uniq.sort()
  return uniq.join('::')
}

export function isSameSnapshot(a: RenderSnapshot, b: RenderSnapshot) {
  const ap = String(a.prompt || '').trim()
  const bp = String(b.prompt || '').trim()
  if (!ap || !bp || ap !== bp) return false
  const as = String(a.style_preset_id ?? '').trim()
  const bs = String(b.style_preset_id ?? '').trim()
  if (as !== bs) return false
  if (setKey(a.selected_term_ids) !== setKey(b.selected_term_ids)) return false
  // config 核心字段一致即可
  const ac = a.config
  const bc = b.config
  return (
    ac.scenario === bc.scenario &&
    String(ac.aspectRatio || '').trim() === String(bc.aspectRatio || '').trim() &&
    Number(ac.styleStrength) === Number(bc.styleStrength) &&
    Number(ac.detailStrength) === Number(bc.detailStrength) &&
    Number(ac.constraintStrength) === Number(bc.constraintStrength)
  )
}

export type MergeReport = {
  terms: { added: number; skipped: number }
  records: { added: number; skipped: number }
  relations: { added: number; merged: number; skipped: number }
  snapshots: { added: number; skipped: number }
  settingsUpdated: boolean
}

export function mergeWorkspaceBackup(incoming: WorkspaceBackupV1): MergeReport {
  const report: MergeReport = {
    terms: { added: 0, skipped: 0 },
    records: { added: 0, skipped: 0 },
    relations: { added: 0, merged: 0, skipped: 0 },
    snapshots: { added: 0, skipped: 0 },
    settingsUpdated: false,
  }

  // terms：按 dimension+name 去重
  const existingTerms = promptDimensionTermRepo.normalizeList(readJson(promptDimensionTermRepo.storageKey))
  const termByKey = new Map<string, PromptDimensionTerm>()
  for (const t of existingTerms) termByKey.set(promptTermKey(t.dimension, t.name), t)
  const incomingTerms = promptDimensionTermRepo.normalizeList(incoming.data.terms)
  for (const t of incomingTerms) {
    const k = promptTermKey(t.dimension, t.name)
    if (!k || termByKey.has(k)) {
      report.terms.skipped++
      continue
    }
    termByKey.set(k, t)
    existingTerms.unshift(t)
    report.terms.added++
  }
  try {
    localStorage.setItem(promptDimensionTermRepo.storageKey, JSON.stringify(existingTerms))
  } catch {
    /* ignore */
  }

  // records：按 id 去重
  const existingRecords = promptDimensionRecordRepo.normalizeList(readJson(promptDimensionRecordRepo.storageKey))
  const recordIds = new Set(existingRecords.map((r) => r.id))
  const incomingRecords = promptDimensionRecordRepo.normalizeList(incoming.data.records)
  for (const r of incomingRecords) {
    if (recordIds.has(r.id)) {
      report.records.skipped++
      continue
    }
    recordIds.add(r.id)
    existingRecords.unshift(r)
    report.records.added++
  }
  try {
    localStorage.setItem(promptDimensionRecordRepo.storageKey, JSON.stringify(existingRecords))
  } catch {
    /* ignore */
  }

  // relations：按 (a,b) 去重，重复取 co_occurrence 最大值
  const existingRelations = promptDimensionRelationRepo.normalizeList(readJson(promptDimensionRelationRepo.storageKey))
  const relByKey = new Map<string, PromptDimensionRelation>()
  for (const r of existingRelations) relByKey.set(relationKey(r.term_a_id, r.term_b_id), r)
  const incomingRelations = promptDimensionRelationRepo.normalizeList(incoming.data.relations)
  for (const r of incomingRelations) {
    const k = relationKey(r.term_a_id, r.term_b_id)
    if (!k) {
      report.relations.skipped++
      continue
    }
    const cur = relByKey.get(k)
    if (!cur) {
      relByKey.set(k, r)
      existingRelations.unshift(r)
      report.relations.added++
    } else {
      const better = r.co_occurrence > cur.co_occurrence ? r : cur
      if (better !== cur) {
        relByKey.set(k, better)
        const idx = existingRelations.findIndex((x) => relationKey(x.term_a_id, x.term_b_id) === k)
        if (idx >= 0) existingRelations[idx] = better
        report.relations.merged++
      } else {
        report.relations.skipped++
      }
    }
  }
  try {
    localStorage.setItem(promptDimensionRelationRepo.storageKey, JSON.stringify(existingRelations))
  } catch {
    /* ignore */
  }

  // snapshots：轻量去重（同 prompt/style/term集合/config核心）
  const existingSnapshots = renderSnapshotRepo.normalizeList(readJson(renderSnapshotRepo.storageKey))
  const incomingSnapshots = renderSnapshotRepo.normalizeList(incoming.data.snapshots)
  for (const s of incomingSnapshots) {
    const dup = existingSnapshots.some((e) => isSameSnapshot(e, s))
    if (dup) {
      report.snapshots.skipped++
      continue
    }
    renderSnapshotRepo.upsert(s)
    existingSnapshots.unshift(s)
    report.snapshots.added++
  }

  // settings：合并模式直接覆盖为导入文件（单对象）
  textToImageSettingsRepo.write(incoming.data.settings)
  report.settingsUpdated = true

  return report
}

export function clearTextToImageWorkspaceStorage() {
  const keys = [
    promptDimensionTermRepo.storageKey,
    promptDimensionRecordRepo.storageKey,
    promptDimensionRelationRepo.storageKey,
    renderSnapshotRepo.storageKey,
    textToImageSettingsRepo.storageKey,
    // 临时 payload
    textToImageTemplateRepo.storageKey,
    textToImageComposeRestoreRepo.storageKey,
    textToImageHistoryFilterRepo.storageKey,
  ]
  for (const k of keys) {
    try {
      localStorage.removeItem(k)
    } catch {
      /* ignore */
    }
  }
}

export function restoreWorkspaceBackup(incoming: WorkspaceBackupV1) {
  clearTextToImageWorkspaceStorage()

  const terms = promptDimensionTermRepo.normalizeList(incoming.data.terms)
  const records = promptDimensionRecordRepo.normalizeList(incoming.data.records)
  const relations = promptDimensionRelationRepo.normalizeList(incoming.data.relations)
  const snapshots = renderSnapshotRepo.normalizeList(incoming.data.snapshots)

  try { localStorage.setItem(promptDimensionTermRepo.storageKey, JSON.stringify(terms)) } catch { /* ignore */ }
  try { localStorage.setItem(promptDimensionRecordRepo.storageKey, JSON.stringify(records)) } catch { /* ignore */ }
  try { localStorage.setItem(promptDimensionRelationRepo.storageKey, JSON.stringify(relations)) } catch { /* ignore */ }
  try { localStorage.setItem(renderSnapshotRepo.storageKey, JSON.stringify(snapshots)) } catch { /* ignore */ }

  textToImageSettingsRepo.write(incoming.data.settings)

  return {
    terms: terms.length,
    records: records.length,
    relations: relations.length,
    snapshots: snapshots.length,
  }
}

