import { useEffect, useMemo, useRef, useState } from 'react'
import type { RenderScenario, TextToImageSettings } from '../domain/models'
import { LibraryContextSummary } from '../components/LibraryContextSummary'
import { textToImageSettingsRepo } from '../storage/repos'
import { STYLE_PRESETS } from '../services/textToImage/stylePresets'
import {
  downloadWorkspaceBackup,
  mergeWorkspaceBackup,
  restoreWorkspaceBackup,
  validateWorkspaceBackupImport,
} from '../services/textToImage/workspaceBackupIO'

function clamp100(n: number, fallback: number) {
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fallback
}

export function TextToImageSettingsPage(props: { onBackToForge: () => void }) {
  const [draft, setDraft] = useState<TextToImageSettings>(() => textToImageSettingsRepo.read())
  const presets = useMemo(() => STYLE_PRESETS, [])
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // 保持与 localStorage 一致（外部修改时可手动刷新页面）
    setDraft(textToImageSettingsRepo.read())
  }, [])

  const save = () => {
    textToImageSettingsRepo.write(draft)
    alert('设置已保存')
    setDraft(textToImageSettingsRepo.read())
  }

  const reset = () => {
    const ok = confirm('确定恢复默认设置吗？')
    if (!ok) return
    textToImageSettingsRepo.reset()
    setDraft(textToImageSettingsRepo.read())
    alert('已恢复默认设置')
  }

  const startImport = () => fileRef.current?.click()

  const onImportFile = async (file: File | null) => {
    if (!file) return
    try {
      const text = await file.text()
      const data = JSON.parse(text)
      const v = validateWorkspaceBackupImport(data)
      if (!v.ok) {
        alert('工作台备份文件格式无效')
        return
      }

      const overwrite = confirm('是否进行“覆盖恢复”？\n确定：覆盖恢复（会清空当前工作台数据）\n取消：合并导入（推荐）')
      if (overwrite) {
        const restored = restoreWorkspaceBackup(v.payload)
        alert(
          [
            '覆盖恢复成功：',
            `- 已恢复提示词 ${restored.terms} 条`,
            `- 已恢复拆解记录 ${restored.records} 条`,
            `- 已恢复关系 ${restored.relations} 条`,
            `- 已恢复快照 ${restored.snapshots} 条`,
            '- 已恢复设置',
          ].join('\n'),
        )
      } else {
        const r = mergeWorkspaceBackup(v.payload)
        alert(
          [
            '合并导入成功：',
            `- 新增提示词 ${r.terms.added} 条（跳过重复 ${r.terms.skipped} 条）`,
            `- 新增拆解记录 ${r.records.added} 条（跳过重复 ${r.records.skipped} 条）`,
            `- 新增关系 ${r.relations.added} 条（合并 ${r.relations.merged} 条，跳过 ${r.relations.skipped} 条）`,
            `- 新增快照 ${r.snapshots.added} 条（跳过重复 ${r.snapshots.skipped} 条）`,
            r.settingsUpdated ? '- 设置已更新' : '',
          ]
            .filter(Boolean)
            .join('\n'),
        )
      }

      // 导入后刷新草稿（设置可能被覆盖）
      setDraft(textToImageSettingsRepo.read())
    } catch {
      alert('工作台备份文件格式无效')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-6">
      <LibraryContextSummary
        title="文生图设置（text_to_image）"
        storageKey={textToImageSettingsRepo.storageKey}
        totalCount={1}
        modeDescription="当前模式：本地设置（纯前端持久化）"
        hint="提示：这些设置仅影响文生图模块的默认行为，不会改动你的历史数据结构。"
      />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-lg font-semibold">设置</div>
          <div className="mt-1 text-sm text-white/60">推荐数、默认风格、导入策略与一键成图默认参数</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={props.onBackToForge}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            返回锻造台
          </button>
          <button
            type="button"
            onClick={reset}
            className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
          >
            恢复默认
          </button>
          <button
            type="button"
            onClick={save}
            className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-3 py-2 text-sm text-cyan-100 hover:bg-cyan-500/25"
          >
            保存设置
          </button>
        </div>
      </header>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">推荐设置</div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className="text-sm text-white/75">
            推荐词条数（topN）
            <select
              value={draft.recommendTopN}
              onChange={(e) => setDraft((p) => ({ ...p, recommendTopN: Number(e.target.value) }))}
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            >
              {[3, 5, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-white/75">
            模板推荐数
            <select
              value={draft.templateRecommendTopN}
              onChange={(e) => setDraft((p) => ({ ...p, templateRecommendTopN: Number(e.target.value) }))}
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            >
              {[3, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">默认风格</div>
        <div className="mt-3">
          <label className="text-sm text-white/75">
            默认 Style Lock
            <select
              value={draft.defaultStylePresetId ?? ''}
              onChange={(e) => setDraft((p) => ({ ...p, defaultStylePresetId: e.target.value ? e.target.value : null }))}
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            >
              <option value="">不默认锁定</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-2 text-xs text-white/50">仅在 Compose 空白初始化时生效，不会覆盖复用/模板套用带来的风格。</div>
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">模板导入</div>
        <div className="mt-3">
          <label className="text-sm text-white/75">
            导入重复策略
            <select
              value={draft.templateImportStrategy}
              onChange={(e) => setDraft((p) => ({ ...p, templateImportStrategy: e.target.value as any }))}
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            >
              <option value="skip">跳过重复（默认）</option>
              <option value="keep_newer">保留较新（预留）</option>
              <option value="overwrite">覆盖现有（预留）</option>
            </select>
          </label>
          <div className="mt-2 text-xs text-white/50">第一版保证“跳过重复”与现有逻辑一致；其余策略已保留设置位，后续可逐步启用。</div>
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">一键成图默认参数</div>
        <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm text-white/75">
            默认场景
            <select
              value={draft.defaultRenderConfig.scenario}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  defaultRenderConfig: { ...p.defaultRenderConfig, scenario: e.target.value as RenderScenario },
                }))
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            >
              {(['general', 'portrait', 'landscape', 'product'] as RenderScenario[]).map((s) => (
                <option key={s} value={s}>
                  {s === 'general' ? '通用' : s === 'portrait' ? '人像' : s === 'landscape' ? '风景' : '商品'}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-white/75">
            默认比例
            <input
              value={draft.defaultRenderConfig.aspectRatio}
              onChange={(e) => setDraft((p) => ({ ...p, defaultRenderConfig: { ...p.defaultRenderConfig, aspectRatio: e.target.value } }))}
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
              placeholder="例如：3:4 / 1:1 / 16:9"
            />
          </label>
          <label className="text-sm text-white/75">
            默认风格强度（0-100）
            <input
              type="number"
              value={draft.defaultRenderConfig.styleStrength}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  defaultRenderConfig: { ...p.defaultRenderConfig, styleStrength: clamp100(Number(e.target.value), p.defaultRenderConfig.styleStrength) },
                }))
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            />
          </label>
          <label className="text-sm text-white/75">
            默认细节强度（0-100）
            <input
              type="number"
              value={draft.defaultRenderConfig.detailStrength}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  defaultRenderConfig: { ...p.defaultRenderConfig, detailStrength: clamp100(Number(e.target.value), p.defaultRenderConfig.detailStrength) },
                }))
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            />
          </label>
          <label className="text-sm text-white/75">
            默认约束强度（0-100）
            <input
              type="number"
              value={draft.defaultRenderConfig.constraintStrength}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  defaultRenderConfig: { ...p.defaultRenderConfig, constraintStrength: clamp100(Number(e.target.value), p.defaultRenderConfig.constraintStrength) },
                }))
              }
              className="mt-1 w-full rounded-md border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
            />
          </label>
        </div>
        <div className="mt-2 text-xs text-white/50">用于“一键成图”的默认偏好：在场景判断不明确或初始化默认配置时优先生效。</div>
      </section>

      <section className="rounded-xl border border-white/10 bg-white/5 p-4">
        <div className="text-sm font-semibold">备份与恢复</div>
        <div className="mt-2 text-xs text-white/55">
          备份范围：词库 / 拆解记录 / 共现关系 / 快照（含模板）/ 设置。仅影响 text_to_image 相关本地数据。
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <button
            type="button"
            onClick={() => downloadWorkspaceBackup()}
            className="rounded-md border border-white/10 bg-white/10 px-3 py-2 text-white hover:bg-white/15"
          >
            导出全部工作台数据
          </button>
          <button
            type="button"
            onClick={startImport}
            className="rounded-md border border-cyan-500/30 bg-cyan-500/15 px-3 py-2 text-cyan-100 hover:bg-cyan-500/25"
          >
            导入工作台备份
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files && e.target.files[0] ? e.target.files[0] : null
              void onImportFile(f)
            }}
          />
        </div>
      </section>
    </div>
  )
}

