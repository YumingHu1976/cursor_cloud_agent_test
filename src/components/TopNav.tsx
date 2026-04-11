export type TopNavItemId =
  | 'forge'
  | 'assets'
  | 'agentProfiles'
  | 'promptTemplates'
  | 'forgeRules'
  | 'miningPresets'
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

export function TopNav(props: {
  items: TopNavItem[]
  active: TopNavItemId
  onChange: (id: TopNavItemId) => void
}) {
  return (
    <header className="border-b border-white/10 bg-black/20 backdrop-blur">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-6 px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-sm">
              SF
            </span>
            <div className="truncate text-sm font-semibold">StoryForge Lab</div>
            <div className="hidden text-xs text-white/50 sm:block">
              Prompt 锻造与经验沉淀工作台
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-2">
          {props.items.map((it) => {
            const active = it.id === props.active
            return (
              <button
                key={it.id}
                type="button"
                onClick={() => props.onChange(it.id)}
                className={[
                  'rounded-lg px-3 py-2 text-sm transition',
                  active
                    ? 'bg-white/10 text-white'
                    : 'text-white/70 hover:bg-white/5 hover:text-white',
                ].join(' ')}
                aria-current={active ? 'page' : undefined}
              >
                <div className="text-left leading-5">{it.label}</div>
              </button>
            )
          })}
        </nav>
      </div>
    </header>
  )
}

