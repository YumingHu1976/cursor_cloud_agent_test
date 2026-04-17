import { useEffect, useRef, useState } from 'react'

export type TopNavItemId =
  | 'forge'
  | 'assets'
  | 'agentProfiles'
  | 'promptTemplates'
  | 'forgeRules'
  | 'textToImageTerms'
  | 'textToImageSplit'
  | 'textToImageCompose'
  | 'textToImageAuto'
  | 'textToImageHistory'
  | 'textToImageSettings'
  | 'miningPresets'
  | 'smeltPromptProfiles'
  | 'contentDimensionSchemas'
  | 'miningPromptRefinementProfiles'
  | 'miningPromptRefinementConsole'
  | 'miningPromptCandidates'
  | 'evaluationBenchmarkSets'
  | 'corpusSources'
  | 'mining'
  | 'research'
  | 'rawMineArchives'
  | 'researchTopicCandidates'
  | 'promptArchives'
  | 'dimensionRefinement'
  | 'llmPlayground'
  | 'decomposer'
  | 'legacy'
  | 'about'

export type TopNavItem = {
  id: TopNavItemId
  label: string
  description?: string
}

/** 一级分组：顶栏少量入口，子项下拉 */
export type NavGroupConfig = {
  id: string
  label: string
  items: TopNavItem[]
  /** 研究链路分组视觉强调 */
  highlight?: boolean
}

export function TopNav(props: {
  groups: NavGroupConfig[]
  active: TopNavItemId
  onChange: (id: TopNavItemId) => void
}) {
  const [openGroupId, setOpenGroupId] = useState<string | null>(null)
  const navRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setOpenGroupId(null)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  function pick(id: TopNavItemId) {
    setOpenGroupId(null)
    props.onChange(id)
  }

  function groupActive(g: NavGroupConfig) {
    return g.items.some((x) => x.id === props.active)
  }

  return (
    <header className="border-b border-white/10 bg-black/20 backdrop-blur">
      <div className="mx-auto flex w-full max-w-screen-2xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
        <div className="min-w-0 shrink-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-sm">
              SF
            </span>
            <div className="truncate text-sm font-semibold">StoryForge Lab</div>
            <div className="hidden text-xs text-white/50 lg:block">Prompt 锻造与经验沉淀</div>
          </div>
        </div>

        <nav ref={navRef} className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          {props.groups.map((g) => {
            if (g.items.length === 1) {
              const it = g.items[0]
              const active = it.id === props.active
              return (
                <button
                  key={g.id}
                  type="button"
                  title={it.label}
                  onClick={() => pick(it.id)}
                  className={[
                    'rounded-lg px-3 py-2 text-sm transition',
                    active
                      ? 'bg-white/10 text-white'
                      : 'text-white/70 hover:bg-white/5 hover:text-white',
                  ].join(' ')}
                  aria-current={active ? 'page' : undefined}
                >
                  {g.label}
                </button>
              )
            }

            const gActive = groupActive(g)
            const open = openGroupId === g.id

            return (
              <div key={g.id} className="relative">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-haspopup="menu"
                  onClick={() => setOpenGroupId(open ? null : g.id)}
                  className={[
                    'flex items-center gap-1 rounded-lg px-3 py-2 text-sm transition',
                    gActive || open
                      ? 'bg-white/10 text-white'
                      : 'text-white/70 hover:bg-white/5 hover:text-white',
                    g.highlight ? 'ring-1 ring-cyan-500/35 ring-offset-0 ring-offset-transparent' : '',
                  ].join(' ')}
                >
                  <span>{g.label}</span>
                  <span className="select-none text-[10px] opacity-60" aria-hidden>
                    ▾
                  </span>
                </button>
                {open && (
                  <div
                    role="menu"
                    className="absolute right-0 z-50 mt-1 max-h-[min(70vh,28rem)] w-[min(18rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-white/15 bg-black/95 py-1 shadow-xl backdrop-blur"
                  >
                    {g.items.map((it) => {
                      const active = it.id === props.active
                      const emphasize = it.id === 'research'
                      return (
                        <button
                          key={it.id}
                          type="button"
                          role="menuitem"
                          onClick={() => pick(it.id)}
                          className={[
                            'w-full px-3 py-2.5 text-left text-sm transition',
                            active ? 'bg-white/10 text-white' : 'text-white/78 hover:bg-white/5 hover:text-white',
                            emphasize ? 'font-semibold text-cyan-100' : '',
                          ].join(' ')}
                          aria-current={active ? 'true' : undefined}
                        >
                          <div className="leading-snug">{it.label}</div>
                          {it.description ? (
                            <div className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-white/42">
                              {it.description}
                            </div>
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
      </div>
    </header>
  )
}
