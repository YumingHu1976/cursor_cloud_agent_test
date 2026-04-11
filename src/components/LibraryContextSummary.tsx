/**
 * 各「资产库」页顶部的统一上下文条：避免用户误以为库为空或未沉淀。
 */
export function LibraryContextSummary(props: {
  title: string
  storageKey: string
  /** 与 inventoryLine 二选一展示第一行统计；默认展示「已有 N 条资产」 */
  totalCount?: number
  /** 若提供，则替代「已有 N 条」行（用于非数组型页面） */
  inventoryLine?: string
  /** 人类可读：当前在新建首条 / 编辑某条 / 浏览未选 等 */
  modeDescription: string
  /** 例如：已有资产但编辑器为空时的补充说明 */
  hint?: string
}) {
  return (
    <section
      className="rounded-lg border border-cyan-500/25 bg-cyan-500/[0.07] px-4 py-3 text-sm text-white/90"
      aria-label="资产库上下文"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-semibold text-white">{props.title}</div>
        <div className="text-xs text-white/55">
          存储：<code className="rounded bg-black/30 px-1.5 py-0.5 text-[11px]">{props.storageKey}</code>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/75">
        {props.inventoryLine ? (
          <span>{props.inventoryLine}</span>
        ) : (
          <span>
            已有 <strong className="text-white">{props.totalCount ?? 0}</strong> 条资产
          </span>
        )}
        <span className="text-white/40">·</span>
        <span>{props.modeDescription}</span>
      </div>
      {props.hint ? (
        <div className="mt-2 rounded-md border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-100/90">
          {props.hint}
        </div>
      ) : null}
    </section>
  )
}
