import { useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { useStore } from '../store'
import { buildContext } from '../lib/context'
import { isTail } from '../lib/treeUtils'
import type { Round, BlockStatus } from '../types'

// ── Shared markdown renderer ──────────────────────────────────────────────────

const mdComponents = {
  p: ({ children }: any) => <p className="mb-2 last:mb-0 text-[#e0dbd5] leading-relaxed">{children}</p>,
  h1: ({ children }: any) => <h1 className="text-base font-semibold mb-2 mt-3 first:mt-0 text-[#e0dbd5]">{children}</h1>,
  h2: ({ children }: any) => <h2 className="text-sm font-semibold mb-1.5 mt-3 first:mt-0 text-[#e0dbd5]">{children}</h2>,
  h3: ({ children }: any) => <h3 className="text-sm font-medium mb-1 mt-2 first:mt-0 text-[#e0dbd5]">{children}</h3>,
  ul: ({ children }: any) => <ul className="list-disc list-inside mb-2 space-y-0.5 text-[#e0dbd5]">{children}</ul>,
  ol: ({ children }: any) => <ol className="list-decimal list-inside mb-2 space-y-0.5 text-[#e0dbd5]">{children}</ol>,
  li: ({ children }: any) => <li className="leading-relaxed">{children}</li>,
  code: ({ children, className }: any) => {
    const isBlock = className?.startsWith('language-')
    return isBlock
      ? <code className="block rounded px-3 py-2.5 text-xs font-mono overflow-x-auto mb-2 whitespace-pre text-[#e0dbd5]" style={{ background: '#131211' }}>{children}</code>
      : <code className="rounded px-1.5 py-0.5 text-xs font-mono text-[#e0dbd5]" style={{ background: 'rgba(218,119,86,0.1)' }}>{children}</code>
  },
  pre: ({ children }: any) => <pre className="mb-2 rounded overflow-hidden" style={{ background: '#131211' }}>{children}</pre>,
  blockquote: ({ children }: any) => <blockquote className="border-l-2 border-[#2e2c2a] pl-3 text-[#9c9790] italic mb-2">{children}</blockquote>,
  strong: ({ children }: any) => <strong className="font-semibold text-[#e0dbd5]">{children}</strong>,
  a: ({ href, children }: any) => <a href={href} className="text-[#da7756] underline hover:text-[#e89070] transition-colors" target="_blank" rel="noreferrer">{children}</a>,
  hr: () => <hr className="border-[#2e2c2a] my-3" />,
  table: ({ children }: any) => (
    <div className="overflow-x-auto mb-2 rounded" style={{ border: '1px solid rgba(255,240,220,0.08)' }}>
      <table className="text-xs border-collapse w-full">{children}</table>
    </div>
  ),
  th: ({ children }: any) => <th className="px-3 py-1.5 text-left font-medium text-[#9c9790]" style={{ background: 'rgba(255,240,220,0.03)', borderBottom: '1px solid rgba(255,240,220,0.08)' }}>{children}</th>,
  td: ({ children }: any) => <td className="px-3 py-1.5 text-[#e0dbd5]" style={{ borderBottom: '1px solid rgba(255,240,220,0.05)' }}>{children}</td>,
}

function Md({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex]}
      components={mdComponents}
    >{children}</ReactMarkdown>
  )
}

// ── Block annotation UI ───────────────────────────────────────────────────────

const statusCycle: Record<BlockStatus, BlockStatus> = { none: 'green', green: 'yellow', yellow: 'red', red: 'none' }

const blockStyle: Record<BlockStatus, string> = {
  none: 'border-[#2e2c2a] hover:border-[#403c38] hover:bg-white/[0.015]',
  green: 'border-green-600/40 bg-green-950/20',
  yellow: 'border-yellow-600/40 bg-yellow-950/20',
  red: 'border-red-600/40 bg-red-950/20',
}

function AnswerContent({ round, isStreaming, isLeaf }: { round: Round; isStreaming: boolean; isLeaf: boolean }) {
  const { setBlockStatus } = useStore()

  if (isStreaming || !round.blocks) {
    return (
      <>
        <Md>{round.answer}</Md>
        {isStreaming && (
          <span className="inline-block w-[2px] h-[13px] bg-[#6a6560] ml-0.5 align-text-bottom animate-[pulse_0.8s_ease-in-out_infinite]" />
        )}
      </>
    )
  }

  if (!round.committed && isLeaf) {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-3 mb-2 text-[9px] text-[#6a6560] select-none">
          <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-green-600/60 inline-block" />understood</span>
          <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-yellow-600/60 inline-block" />review</span>
          <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-red-600/60 inline-block" />disputed</span>
          <span className="text-[#403c38]">· unannotated discarded at commit</span>
        </div>
        {round.blocks.map(block => (
          <div key={block.id}
            onClick={() => setBlockStatus(round.id, block.id, statusCycle[block.status])}
            className={`pl-3 border-l-2 rounded-sm cursor-pointer transition-all duration-150 ${blockStyle[block.status]}`}>
            <Md>{block.content}</Md>
          </div>
        ))}
      </div>
    )
  }

  const retained = round.blocks
  const greenCount = retained.filter(b => b.status === 'green').length
  const yellowCount = retained.filter(b => b.status === 'yellow').length
  const redCount = retained.filter(b => b.status === 'red').length
  const isMerged = round.mergeSourceIds.length > 0 || !!round.reAnnotatable

  const cycleCommitted = (status: BlockStatus): BlockStatus =>
    status === 'green' ? 'yellow' : status === 'yellow' ? 'red' : 'green'

  return (
    <div className="space-y-1.5">
      {retained.length === 0 ? (
        <p className="text-[10px] text-[#6a6560] italic select-none">∅ no blocks retained</p>
      ) : (
        <>
          <div className="flex items-center gap-3 mb-1.5 text-[9px] select-none">
            {greenCount > 0 && <span className="text-green-600/70">{greenCount} understood</span>}
            {yellowCount > 0 && <span className="text-yellow-600/70">{yellowCount} reviewing</span>}
            {redCount > 0 && <span className="text-red-600/70">{redCount} disputed</span>}
            {!isMerged && (
              <span className="text-[#403c38] ml-auto">⤴ merge to re-annotate</span>
            )}
          </div>
          {retained.map(block => (
            <div key={block.id}
              onClick={isMerged ? () => setBlockStatus(round.id, block.id, cycleCommitted(block.status)) : undefined}
              className={`relative pl-3 border-l-2 rounded-sm transition-all duration-150 ${blockStyle[block.status]} ${isMerged ? 'cursor-pointer' : 'cursor-default select-none'}`}
              style={!isMerged ? { pointerEvents: 'none' } : undefined}>
              <Md>{block.content}</Md>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

// ── Round block ───────────────────────────────────────────────────────────────

function RoundBlock({ round, isStreaming, branchColor, isLeaf }: {
  round: Round
  isStreaming: boolean
  branchColor: string
  isLeaf: boolean
}) {
  const isDraft = isLeaf && !round.committed
  const committedBorder = (() => {
    if (isDraft || !round.blocks) return ''
    const g = round.blocks.filter(b => b.status === 'green').length
    const y = round.blocks.filter(b => b.status === 'yellow').length
    const r = round.blocks.filter(b => b.status === 'red').length
    if (g === 0 && y === 0 && r === 0) return 'border-l border-[#2e2c2a] pl-3 -ml-3'
    if (r > 0 && g === 0 && y === 0) return 'border-l-2 border-red-800/50 pl-3 -ml-3'
    if (r > 0) return 'border-l-2 border-orange-800/50 pl-3 -ml-3'
    if (y === 0) return 'border-l-2 border-green-800/50 pl-3 -ml-3'
    if (g === 0) return 'border-l-2 border-yellow-800/50 pl-3 -ml-3'
    return 'border-l-2 border-[#da7756]/25 pl-3 -ml-3'
  })()

  return (
    <div className={`space-y-3 ${isDraft ? 'border-l-2 border-[#da7756]/12 pl-3 -ml-3' : committedBorder}`}>
      {/* User question */}
      <div className="flex justify-end">
        <div
          className="max-w-[78%] text-[#e0dbd5] rounded-xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed"
          style={{ background: '#281a0e' }}
        >
          {round.question}
        </div>
      </div>

      {/* Assistant answer */}
      {(round.answer || isStreaming) && (
        <div className="flex items-start gap-2.5">
          <span
            className="w-5 h-5 rounded-full flex-shrink-0 mt-0.5"
            style={{ backgroundColor: branchColor, opacity: 0.85 }}
            title="Branch indicator"
          />
          <div
            className="flex-1 max-w-[calc(100%-2rem)] rounded-xl rounded-tl-sm px-4 py-3 text-sm leading-relaxed"
            style={{ background: '#242220' }}
          >
            <AnswerContent round={round} isStreaming={isStreaming} isLeaf={isLeaf} />
          </div>
        </div>
      )}
    </div>
  )
}

// ── Chat window ───────────────────────────────────────────────────────────────

export function ChatWindow() {
  const { rounds, branches, activeRoundId, streamingRoundIds } = useStore()
  const bottomRef = useRef<HTMLDivElement>(null)

  const path = buildContext(rounds, activeRoundId)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [path.length])

  const activeStreamingAnswer = activeRoundId ? rounds[activeRoundId]?.answer : null
  useEffect(() => {
    if (activeRoundId && streamingRoundIds[activeRoundId]) {
      bottomRef.current?.scrollIntoView({ behavior: 'instant' })
    }
  }, [activeStreamingAnswer, activeRoundId, streamingRoundIds])

  if (path.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[#403c38]">
        <svg className="w-10 h-10 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1}
            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
        <p className="text-sm">Start a conversation below</p>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto px-6 py-6 space-y-7">
      {path.map((round, i) => {
        const prev = path[i - 1]
        const isFork = prev && round.branchId !== prev.branchId
        const branch = branches[round.branchId]
        return (
          <div key={round.id}>
            {isFork && (
              <div className="flex items-center gap-2 -mx-2 px-3 py-1.5 mb-3 rounded" style={{ background: 'rgba(255,240,220,0.02)', border: '1px solid rgba(255,240,220,0.06)' }}>
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: branch?.color ?? '#da7756', opacity: 0.8 }} />
                <span className="text-[10px] font-medium" style={{ color: branch?.color ?? '#da7756', opacity: 0.8 }}>
                  {branch?.label ?? 'Branch'}
                </span>
                <div className="flex-1 h-px" style={{ background: `${branch?.color ?? '#da7756'}18` }} />
              </div>
            )}
            <RoundBlock
              round={round}
              isStreaming={!!streamingRoundIds[round.id]}
              branchColor={branch?.color ?? '#da7756'}
              isLeaf={isTail(rounds, round.id)}
            />
          </div>
        )
      })}
      <div ref={bottomRef} />
    </div>
  )
}
