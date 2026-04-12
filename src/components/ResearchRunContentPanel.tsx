import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'

export type RunBodyView = 'render' | 'raw'

export function ResearchRunContentPanel(props: {
  view: RunBodyView
  markdown: string
  /** panel：侧栏/研究 run 区（受限高 + 内层滚动）；page：整页深读（随文档流增高，由页面滚动） */
  variant?: 'panel' | 'page'
}) {
  const variant = props.variant ?? 'panel'
  const panelBox = 'max-h-[min(70vh,720px)]'
  const isPage = variant === 'page'

  if (props.view === 'raw') {
    return (
      <pre
        className={[
          isPage
            ? 'max-h-none overflow-visible'
            : `${panelBox} overflow-auto`,
          'whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-4 font-mono text-[12px] leading-relaxed text-white/85',
        ].join(' ')}
      >
        {props.markdown || '（空）'}
      </pre>
    )
  }

  return (
    <div
      className={[
        'research-run-md rounded-lg border border-white/10 bg-black/25 px-4 py-3',
        isPage ? 'max-h-none overflow-visible' : `${panelBox} overflow-y-auto`,
      ].join(' ')}
    >
      {props.markdown ? (
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
          {props.markdown}
        </ReactMarkdown>
      ) : (
        <div className="text-sm text-white/50">（无正文）</div>
      )}
    </div>
  )
}
