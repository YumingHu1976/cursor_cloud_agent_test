import type { AssetType } from '../domain/assetIdentity'
import { assetTypeLabel } from '../domain/assetIdentity'

type Props = {
  assetType: AssetType
  objectKey: string
  name?: string
  version?: number
  status?: string
  /** compact：减少次行，适合窄列表 */
  density?: 'comfortable' | 'compact'
}

export function AssetIdentityMeta(props: Props) {
  const { assetType, objectKey, name, version, status, density = 'comfortable' } = props
  return (
    <div className={density === 'compact' ? 'mt-0.5' : 'mt-1'}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded border border-sky-500/35 bg-sky-950/40 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-sky-100/90">
          {assetTypeLabel(assetType)}
        </span>
        {status ? <span className="text-[9px] text-white/50">{status}</span> : null}
        {typeof version === 'number' && Number.isFinite(version) ? (
          <span className="text-[9px] tabular-nums text-white/45">v{version}</span>
        ) : null}
      </div>
      <div className="mt-0.5 truncate font-mono text-[10px] text-white/50" title={objectKey}>
        {objectKey}
      </div>
      {name && density !== 'compact' ? <div className="truncate text-[10px] text-white/40">{name}</div> : null}
    </div>
  )
}
