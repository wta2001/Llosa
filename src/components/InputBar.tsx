import { useState, useRef } from 'react'
import { useStore } from '../store'
import { getPath, isTail } from '../lib/treeUtils'

export function InputBar() {
  const [text, setText] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const { rounds, branches, activeBranchId, activeRoundId, streamingRoundIds, sendMessage, mergingFrom, setMergingFrom } = useStore()

  const isStreaming = !!(activeRoundId && streamingRoundIds[activeRoundId])
  const activeBranch = branches[activeBranchId]
  const path = getPath(rounds, activeRoundId)
  const hasDraft = path.some(r => !r.committed && isTail(rounds, r.id))

  const handleSend = async () => {
    const q = text.trim()
    if (!q || isStreaming) return
    setText('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
    await sendMessage(q)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
  }

  return (
    <div style={{ background: '#161514', borderTop: '1px solid rgba(255,240,220,0.07)' }}>
      {/* Branch / position indicator */}
      <div className="flex items-center gap-2 px-4 pt-2.5 pb-0">
        <span
          className="w-2 h-2 rounded-full flex-shrink-0"
          style={{ backgroundColor: activeBranch?.color ?? '#da7756', opacity: 0.75 }}
        />
        <span className="text-[11px] text-[#6a6560]">{activeBranch?.label ?? 'main'}</span>
        {activeRoundId && (
          <>
            <span className="text-[#403c38]">·</span>
            <span className="text-[11px] text-[#403c38]">
              {(() => {
                const n = Object.values(rounds).filter(r => r.branchId === activeBranchId).length
                return `${n} ${n === 1 ? 'round' : 'rounds'}`
              })()}
            </span>
          </>
        )}
      </div>

      {/* Merge mode banner */}
      {mergingFrom && (
        <div className="flex items-center gap-2 px-4 pb-1 pt-1">
          <span className="text-[10px] text-[#da7756]/60 flex-1">Merge mode — click a node in the tree to link</span>
          <button onClick={() => setMergingFrom(null)} className="text-[10px] text-[#6a6560] hover:text-[#9c9790] transition-colors">cancel</button>
        </div>
      )}

      {/* Draft indicator */}
      {hasDraft && !mergingFrom && (
        <div className="px-4 pb-1 pt-1">
          <span className="text-[10px] text-[#da7756]/35">draft — annotate blocks to keep, unannotated blocks discarded on next send</span>
        </div>
      )}

      {/* Input row */}
      <div className="flex items-end gap-2 px-4 py-3">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onInput={handleInput}
          placeholder={isStreaming ? 'Waiting for response…' : 'Ask something… (Enter to send)'}
          disabled={isStreaming}
          rows={1}
          className="flex-1 text-[#e0dbd5] placeholder-[#403c38] rounded-lg px-4 py-2.5 text-sm resize-none focus:outline-none disabled:opacity-40 min-h-[40px] max-h-32 overflow-y-auto leading-relaxed transition-colors duration-150"
          style={{
            background: '#242220',
            border: '1px solid rgba(255,240,220,0.08)',
          }}
          onFocus={e => { e.currentTarget.style.borderColor = 'rgba(218,119,86,0.4)' }}
          onBlur={e => { e.currentTarget.style.borderColor = 'rgba(255,240,220,0.08)' }}
        />
        <button
          onClick={() => {
            if (mergingFrom) { setMergingFrom(null) } else if (activeRoundId) { setMergingFrom(activeRoundId) }
          }}
          disabled={!activeRoundId || isStreaming}
          title={mergingFrom ? 'Cancel merge' : 'Merge current node into another'}
          className="px-4 py-2.5 text-[#e0dbd5] text-sm rounded-lg transition-colors flex-shrink-0 font-medium disabled:opacity-25 disabled:cursor-not-allowed"
          style={{
            background: mergingFrom ? '#3a2218' : '#242220',
            border: `1px solid ${mergingFrom ? 'rgba(218,119,86,0.3)' : 'rgba(255,240,220,0.08)'}`,
          }}
        >{mergingFrom ? 'Cancel' : 'Merge'}</button>
        <button
          onClick={handleSend}
          disabled={!text.trim() || isStreaming}
          className="px-4 py-2.5 text-[#e0dbd5] text-sm rounded-lg transition-colors flex-shrink-0 font-medium disabled:opacity-25 disabled:cursor-not-allowed"
          style={{ background: '#8a3e28' }}
        >
          Send
        </button>
      </div>
    </div>
  )
}
