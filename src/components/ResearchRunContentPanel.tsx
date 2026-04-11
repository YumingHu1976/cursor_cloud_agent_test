import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'

export type RunBodyView = 'render' | 'raw'

export function ResearchRunContentPanel(props: {
  view: RunBodyView
  markdown: string
  /** panel：侧栏/研究 run 区；page：原矿深读等长文主阅读区 */
  variant?: 'panel' | 'page'
}) {
  const variant = props.variant ?? 'panel'
  const scrollBox =
    variant === 'page'
      ? 'max-h-[min(calc(100dvh-10rem),1200px)] min-h-[min(60dvh,720px)]'
      : 'max-h-[min(70vh,720px)]'

  if (props.view === 'raw') {
    return (
      <pre
        className={`${scrollBox} overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-4 font-mono text-[12px] leading-relaxed text-white/85`}
      >
        {props.markdown || '（空）'}
      </pre>
    )
  }

  return (
    <div
      className={`research-run-md ${scrollBox} overflow-y-auto rounded-lg border border-white/10 bg-black/25 px-4 py-3`}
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
