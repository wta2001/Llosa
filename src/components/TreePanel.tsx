import { useState, useRef, useEffect, useCallback } from 'react'
import { useStore } from '../store'
import type { SessionSnapshot } from '../store'
import { buildTree, getPath } from '../lib/treeUtils'
import type { TreeNode } from '../types'

const R = 8
const H = 60
const V = 64
const PAD = 20

function treeWidth(node: TreeNode): number {
  return node.children.length === 0 ? 1 : node.children.reduce((s, c) => s + treeWidth(c), 0)
}

interface XY { x: number; y: number }

function layoutTree(roots: TreeNode[]): Map<string, XY> {
  const pos = new Map<string, XY>()
  function place(nodes: TreeNode[], col: number, depth: number) {
    let c = col
    for (const n of nodes) {
      const w = treeWidth(n)
      pos.set(n.id, { x: (c + w / 2) * H, y: depth * V })
      place(n.children, c, depth + 1)
      c += w
    }
  }
  place(roots, 0, 0)
  return pos
}

function curvePath(from: XY, to: XY): string {
  const fy = from.y + R, ty = to.y - R, my = (fy + ty) / 2
  return `M ${from.x} ${fy} C ${from.x} ${my}, ${to.x} ${my}, ${to.x} ${ty}`
}

// Merge arcs connect source → target. Bulge left to avoid overlapping tree edges.
function mergeArcPath(from: XY, to: XY): string {
  const goingUp = from.y >= to.y
  const fy = goingUp ? from.y - R : from.y + R
  const ty = goingUp ? to.y + R : to.y - R
  const bulge = Math.max(48, Math.abs(from.x - to.x) * 0.6 + Math.abs(fy - ty) * 0.25)
  const cx = Math.min(from.x, to.x) - bulge
  const cy = (fy + ty) / 2
  return `M ${from.x} ${fy} Q ${cx} ${cy}, ${to.x} ${ty}`
}

function collectNodes(roots: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = []
  function visit(nodes: TreeNode[]) { for (const n of nodes) { out.push(n); visit(n.children) } }
  visit(roots)
  return out
}

// ── Session selector ──────────────────────────────────────────────────────────

function SessionSelector({
  activeId, activeLabel, inactive,
  onSwitch, onCreate, onRename, onDelete,
}: {
  activeId: string
  activeLabel: string
  inactive: Record<string, SessionSnapshot>
  onSwitch: (id: string) => void
  onCreate: () => void
  onRename: (id: string, label: string) => void
  onDelete: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [editVal, setEditVal] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) { setOpen(false); setEditId(null) }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const startEdit = (id: string, label: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditId(id)
    setEditVal(label)
  }

  const commitEdit = (id: string) => {
    if (editVal.trim()) onRename(id, editVal.trim())
    setEditId(null)
  }

  const sortedInactive = Object.entries(inactive).sort(([, a], [, b]) => b.createdAt - a.createdAt)

  return (
    <div ref={wrapRef} className="relative flex-1 min-w-0">
      <button
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1 text-[11px] font-semibold text-[#9c9790] hover:text-[#e0dbd5] transition-colors max-w-full group"
      >
        <span className="truncate">{activeLabel}</span>
        <span className="text-gray-600 text-[9px] flex-shrink-0">▾</span>
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1 w-52 rounded-lg shadow-2xl z-50 overflow-hidden" style={{ background: '#161514', border: '1px solid rgba(255,240,220,0.08)' }}>
          {/* Active session */}
          <div className="flex items-center gap-2 px-3 py-2 group/row" style={{ background: 'rgba(255,240,220,0.04)' }}>
            <span className="w-1.5 h-1.5 rounded-full bg-[#da7756] flex-shrink-0" />
            {editId === activeId ? (
              <input
                autoFocus
                value={editVal}
                onChange={e => setEditVal(e.target.value)}
                onBlur={() => commitEdit(activeId)}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitEdit(activeId)
                  if (e.key === 'Escape') setEditId(null)
                }}
                className="flex-1 text-[#e0dbd5] text-[11px] px-1.5 py-0.5 rounded outline-none min-w-0"
                style={{ background: 'rgba(255,240,220,0.08)' }}
              />
            ) : (
              <span
                className="flex-1 text-[11px] text-[#e0dbd5] truncate"
                onDoubleClick={e => startEdit(activeId, activeLabel, e)}
                title="Double-click to rename"
              >
                {activeLabel}
              </span>
            )}
            <button
              onClick={e => { e.stopPropagation(); onDelete(activeId) }}
              className="opacity-0 group-hover/row:opacity-100 text-gray-600 hover:text-red-400 text-sm leading-none flex-shrink-0 transition-opacity"
              title="Delete"
            >×</button>
          </div>

          {/* Inactive sessions */}
          {sortedInactive.map(([id, s]) => (
            <div key={id} className="flex items-center gap-2 px-3 py-2 group/row" style={{ borderTop: '1px solid rgba(218,119,86,0.08)' }} onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,240,220,0.04)')} onMouseLeave={e => (e.currentTarget.style.background = '')}>
              <span className="w-1.5 h-1.5 rounded-full bg-[#605a58] flex-shrink-0" />
              {editId === id ? (
                <input
                  autoFocus
                  value={editVal}
                  onChange={e => setEditVal(e.target.value)}
                  onBlur={() => commitEdit(id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') commitEdit(id)
                    if (e.key === 'Escape') setEditId(null)
                  }}
                  className="flex-1 text-[#e0dbd5] text-[11px] px-1.5 py-0.5 rounded outline-none min-w-0"
                  style={{ background: 'rgba(255,240,220,0.08)' }}
                />
              ) : (
                <span
                  className="flex-1 text-[11px] text-[#9c9790] hover:text-[#e0dbd5] truncate cursor-pointer transition-colors"
                  onClick={() => { onSwitch(id); setOpen(false) }}
                  onDoubleClick={e => startEdit(id, s.label, e)}
                  title="Click to switch · Double-click to rename"
                >
                  {s.label}
                </span>
              )}
              <button
                onClick={e => { e.stopPropagation(); onDelete(id) }}
                className="opacity-0 group-hover/row:opacity-100 text-gray-600 hover:text-red-400 text-sm leading-none flex-shrink-0 transition-opacity"
                title="Delete"
              >×</button>
            </div>
          ))}

          {/* New tree */}
          <div style={{ borderTop: '1px solid rgba(255,240,220,0.07)' }}>
            <button
              onClick={() => { onCreate(); setOpen(false) }}
              className="w-full flex items-center gap-2 px-3 py-2.5 text-[11px] text-[#da7756] hover:text-[#e89070] transition-colors"
              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,240,220,0.04)')}
              onMouseLeave={e => (e.currentTarget.style.background = '')}
            >
              <span className="text-sm font-light">+</span>
              <span>New tree</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────

interface VB { x: number; y: number; scale: number }

export function TreePanel() {
  const {
    rounds, branches, activeRoundId, navigateTo, streamingRoundIds,
    activeSessionId, activeSessionLabel, inactiveSessions,
    createSession, switchSession, renameSession, deleteSession,
    branchFrom, deleteSubtree, createMerge,
    mergingFrom, setMergingFrom,
  } = useStore()

  const roots = buildTree(rounds)
  const containerRef = useRef<HTMLDivElement>(null)
  const [csize, setCsize] = useState({ w: 224, h: 500 })
  const [vb, setVb] = useState<VB>({ x: 0, y: 0, scale: 1 })
  const drag = useRef<{ sx: number; sy: number; vbx: number; vby: number } | null>(null)
  const moved = useRef(false)
  const [grabbing, setGrabbing] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const contentBounds = useRef({ w: 1, h: 1 })

  useEffect(() => {
    if (!mergingFrom) return
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setMergingFrom(null) }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [mergingFrom])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setCsize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault()
    const rect = containerRef.current!.getBoundingClientRect()
    const mx = e.clientX - rect.left, my = e.clientY - rect.top
    setVb(prev => {
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      const ns = Math.max(0.1, Math.min(8, prev.scale * factor))
      const svgX = prev.x + mx / prev.scale, svgY = prev.y + my / prev.scale
      return { x: svgX - mx / ns, y: svgY - my / ns, scale: ns }
    })
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onWheel])

  const onMouseDown = (e: React.MouseEvent) => {
    moved.current = false
    drag.current = { sx: e.clientX, sy: e.clientY, vbx: vb.x, vby: vb.y }
    setGrabbing(true)
  }
  const onMouseMove = (e: React.MouseEvent) => {
    if (!drag.current) return
    const dx = e.clientX - drag.current.sx, dy = e.clientY - drag.current.sy
    const { vbx, vby } = drag.current  // capture before setVb — drag.current may be null by the time the updater runs
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved.current = true
    setVb(prev => {
      const rawX = vbx - dx / prev.scale
      const rawY = vby - dy / prev.scale
      const { w: bw, h: bh } = contentBounds.current
      const vw = csize.w / prev.scale
      const vh = csize.h / prev.scale
      const MARGIN = 40
      return {
        ...prev,
        x: Math.min(bw - MARGIN, Math.max(MARGIN - vw, rawX)),
        y: Math.min(bh - MARGIN, Math.max(MARGIN - vh, rawY)),
      }
    })
  }
  const onMouseUp = () => { drag.current = null; setGrabbing(false) }

  // Layout (computed even when empty so fit/locate work after first render)
  const pos = roots.length > 0 ? layoutTree(roots) : new Map<string, XY>()
  const allNodes = roots.length > 0 ? collectNodes(roots) : []
  const activePath = new Set(getPath(rounds, activeRoundId).map(r => r.id))
  const totalCols = roots.reduce((s, r) => s + treeWidth(r), 0)
  const maxY = allNodes.length > 0 ? Math.max(...allNodes.map(n => pos.get(n.id)!.y)) : 0
  const svgW = Math.max(PAD * 2 + totalCols * H, 1)
  const svgH = Math.max(PAD * 2 + maxY + R * 2 + 24, 1)
  contentBounds.current = { w: svgW, h: svgH }

  const fitToView = () => {
    const scale = Math.min(csize.w / svgW, csize.h / svgH)
    setVb({ x: 0, y: 0, scale })
  }

  const locateActive = () => {
    if (!activeRoundId) return
    const p = pos.get(activeRoundId)
    if (!p) return
    setVb(prev => ({
      ...prev,
      x: (p.x + PAD) - csize.w / (2 * prev.scale),
      y: (p.y + PAD + R) - csize.h / (2 * prev.scale),
    }))
  }

  type Edge = { from: XY; to: XY; color: string; onPath: boolean }
  const edges: Edge[] = []
  for (const node of allNodes) {
    for (const child of node.children) {
      edges.push({
        from: pos.get(node.id)!,
        to: pos.get(child.id)!,
        color: branches[child.branchId]?.color ?? '#da7756',
        onPath: activePath.has(node.id) && activePath.has(child.id),
      })
    }
  }

  type MergeArc = { from: XY; to: XY }
  const mergeArcs: MergeArc[] = []
  for (const node of allNodes) {
    const toPos = pos.get(node.id)
    if (!toPos) continue
    for (const sourceId of node.mergeSourceIds) {
      const fromPos = pos.get(sourceId)
      if (fromPos) mergeArcs.push({ from: fromPos, to: toPos })
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-1.5 px-2 py-2 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,240,220,0.07)' }}>
        <SessionSelector
          activeId={activeSessionId}
          activeLabel={activeSessionLabel}
          inactive={inactiveSessions}
          onSwitch={switchSession}
          onCreate={createSession}
          onRename={renameSession}
          onDelete={deleteSession}
        />
        <button
          onClick={createSession}
          title="New tree"
          className="text-[#6a6560] hover:text-[#9c9790] hover:bg-[rgba(255,240,220,0.05)] rounded px-1.5 py-0.5 text-sm transition-colors flex-shrink-0"
        >+</button>
        <button onClick={locateActive} title="Center on active node"
          className="text-[11px] text-[#6a6560] hover:text-[#9c9790] hover:bg-[rgba(255,240,220,0.05)] px-1 py-0.5 rounded transition-colors flex-shrink-0">⊙</button>
        <button onClick={fitToView} title="Fit entire tree in view"
          className="text-[11px] text-[#6a6560] hover:text-[#9c9790] hover:bg-[rgba(255,240,220,0.05)] px-1 py-0.5 rounded transition-colors flex-shrink-0">⊞</button>
        <span className="text-[10px] text-[#403c38] w-7 text-right tabular-nums flex-shrink-0">
          {Math.round(vb.scale * 100)}%
        </span>
      </div>

      {/* Merge mode banner */}
      {mergingFrom && (
        <div className="flex items-center gap-2 px-3 py-1.5 flex-shrink-0 text-[10px]"
          style={{ background: 'rgba(218,119,86,0.08)', borderBottom: '1px solid rgba(218,119,86,0.2)' }}>
          <span className="text-[#da7756]/70 flex-1">Click a target node to complete the merge · target blocks become re-annotatable</span>
          <button onClick={() => setMergingFrom(null)}
            className="text-[#6a6560] hover:text-[#9c9790] transition-colors">✕</button>
        </div>
      )}

      {/* Canvas */}
      <div
        ref={containerRef}
        className={`flex-1 overflow-hidden select-none ${mergingFrom ? 'cursor-crosshair' : grabbing ? 'cursor-grabbing' : 'cursor-grab'}`}
        onMouseDown={mergingFrom ? undefined : onMouseDown}
        onMouseMove={mergingFrom ? undefined : onMouseMove}
        onMouseUp={mergingFrom ? undefined : onMouseUp}
        onMouseLeave={mergingFrom ? undefined : onMouseUp}
      >
        {allNodes.length === 0 ? (
          <p className="text-[11px] text-[#403c38] text-center mt-8 px-4 leading-relaxed pointer-events-none">
            Start a conversation to see the branch tree
          </p>
        ) : (
          <svg width="100%" height="100%" viewBox={`${vb.x} ${vb.y} ${csize.w / vb.scale} ${csize.h / vb.scale}`}>
            <g transform={`translate(${PAD}, ${PAD + R})`}>
              {edges.map(({ from, to, color, onPath }, i) => (
                <path key={i} d={curvePath(from, to)} stroke={color}
                  strokeWidth={onPath ? 2 : 1.5} strokeOpacity={onPath ? 0.8 : 0.2} fill="none" />
              ))}
              {mergeArcs.map(({ from, to }, i) => (
                <path key={`m${i}`} d={mergeArcPath(from, to)}
                  stroke="#da7756" strokeWidth={1} strokeDasharray="4 3"
                  strokeOpacity={0.5} fill="none" />
              ))}

              {allNodes.map(node => {
                const p = pos.get(node.id)!
                const isActive = node.id === activeRoundId
                const isOnPath = activePath.has(node.id)
                const isStreaming = !!streamingRoundIds[node.id]
                const branchColor = branches[node.branchId]?.color ?? '#da7756'
                const isHovered = hoveredId === node.id
                const isDraft = !node.committed
                const color = branchColor
                const canBranch = !mergingFrom && !isStreaming && !!node.answer && node.committed
                const canDelete = !mergingFrom && node.parentId !== null
                const isMergeSource = mergingFrom === node.id
                const isPickTarget = !!mergingFrom && !isMergeSource

                const handleClick = () => {
                  if (!moved.current) {
                    if (mergingFrom) {
                      if (mergingFrom !== node.id) createMerge(mergingFrom, node.id)
                      setMergingFrom(null)
                    } else {
                      navigateTo(node.id)
                    }
                  }
                }

                return (
                  <g key={node.id} transform={`translate(${p.x}, ${p.y})`}
                    onClick={handleClick}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    style={{ cursor: mergingFrom ? 'pointer' : 'pointer', opacity: isDraft ? 0.65 : 1 }}>
                    <title>{node.question}{isDraft ? ' (draft)' : ''}{isMergeSource ? ' — click another node to link' : ''}</title>
                    {/* Expanded hit area — rect extends upward to cover buttons at y=-24 */}
                    <rect x={-(R + 14)} y={-32} width={(R + 14) * 2} height={32 + R + 14}
                      fill="transparent" />
                    {/* Pick-target highlight */}
                    {isPickTarget && isHovered && (
                      <circle r={R + 5} fill={color} opacity="0.18" />
                    )}
                    {/* Merge source pulsing ring */}
                    {isMergeSource && (
                      <circle r={R + 4} fill="none" stroke="#da7756" strokeWidth={1.5} strokeOpacity="0.7">
                        <animate attributeName="r" values={`${R+3};${R+6};${R+3}`} dur="1s" repeatCount="indefinite" />
                        <animate attributeName="stroke-opacity" values="0.7;0.3;0.7" dur="1s" repeatCount="indefinite" />
                      </circle>
                    )}
                    {isActive && !isMergeSource && <circle r={R + 5} fill={color} opacity="0.15" />}
                    <circle r={R}
                      fill={isActive ? color : isOnPath ? `${color}99` : `${color}55`}
                    />
                    {isStreaming && (
                      <circle r={R + 2} fill="none" stroke={color} strokeWidth="1" strokeOpacity="0.5">
                        <animate attributeName="r" values={`${R};${R + 8};${R}`} dur="1.2s" repeatCount="indefinite" />
                        <animate attributeName="stroke-opacity" values="0.5;0;0.5" dur="1.2s" repeatCount="indefinite" />
                      </circle>
                    )}
                    <text y={R + 13} textAnchor="middle" fontSize="8"
                      fontFamily="ui-monospace, monospace"
                      fill={isOnPath ? '#504c48' : '#302c2a'}>
                      {isStreaming ? '···' : node.question.slice(0, 7)}
                    </text>
                    {/* Annotation ring */}
                    {node.committed && node.blocks && node.blocks.length > 0 && (() => {
                      const g = node.blocks.filter(b => b.status === 'green').length
                      const y = node.blocks.filter(b => b.status === 'yellow').length
                      const r = node.blocks.filter(b => b.status === 'red').length
                      const total = node.blocks.length
                      const circ = 2 * Math.PI * R
                      const gLen = (g / total) * circ
                      const yLen = (y / total) * circ
                      const rLen = (r / total) * circ
                      return (
                        <g transform="rotate(-90)">
                          {g > 0 && <circle r={R} fill="none" stroke="#16a34a" strokeWidth={2.5}
                            strokeDasharray={`${gLen} ${circ}`} strokeDashoffset={0} strokeOpacity={0.9} />}
                          {y > 0 && <circle r={R} fill="none" stroke="#ca8a04" strokeWidth={2.5}
                            strokeDasharray={`${yLen} ${circ}`} strokeDashoffset={-gLen} strokeOpacity={0.9} />}
                          {r > 0 && <circle r={R} fill="none" stroke="#dc2626" strokeWidth={2.5}
                            strokeDasharray={`${rLen} ${circ}`} strokeDashoffset={-(gLen + yLen)} strokeOpacity={0.9} />}
                        </g>
                      )
                    })()}
                    {(isHovered || isActive) && canBranch && (
                      <g transform="translate(-14, -24)"
                        onClick={e => { e.stopPropagation(); branchFrom(node.id) }}
                        style={{ cursor: 'pointer' }}>
                        <rect x="0" y="0" width="13" height="11" rx="2"
                          fill="#242220" stroke="rgba(255,240,220,0.08)" strokeWidth="0.5" />
                        <text x="6.5" y="8.5" textAnchor="middle" fontSize="7"
                          fill="#9c9790" fontFamily="ui-sans-serif, sans-serif">⎇</text>
                      </g>
                    )}
                    {(isHovered || isActive) && canDelete && (
                      <g transform="translate(1, -24)"
                        onClick={e => { e.stopPropagation(); if (window.confirm('Delete this node and all its descendants?')) deleteSubtree(node.id) }}
                        style={{ cursor: 'pointer' }}>
                        <rect x="0" y="0" width="13" height="11" rx="2"
                          fill="#242220" stroke="rgba(255,240,220,0.08)" strokeWidth="0.5" />
                        <text x="6.5" y="8.5" textAnchor="middle" fontSize="8"
                          fill="#6a6560" fontFamily="ui-sans-serif, sans-serif">×</text>
                      </g>
                    )}
                  </g>
                )
              })}
            </g>
          </svg>
        )}
      </div>
    </div>
  )
}
