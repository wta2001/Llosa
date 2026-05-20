import { useStore } from './store'
import { useRef, useState, useEffect, useCallback } from 'react'
import { TreePanel } from './components/TreePanel'
import { ChatWindow } from './components/ChatWindow'
import { InputBar } from './components/InputBar'

function ErrorBanner() {
  const { error } = useStore()
  if (!error) return null
  return (
    <div className="bg-red-950/60 border-b border-red-900/40 text-red-400 text-xs px-4 py-2">
      {error}
    </div>
  )
}

export default function App() {
  const apiKey = import.meta.env.VITE_ANTHROPIC_API_KEY

  const [sidebarWidth, setSidebarWidth] = useState(224)
  const dragging = useRef(false)
  const dragStartX = useRef(0)
  const dragStartW = useRef(0)

  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragging.current = true
    dragStartX.current = e.clientX
    dragStartW.current = sidebarWidth
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [sidebarWidth])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragging.current) return
      const dx = e.clientX - dragStartX.current
      setSidebarWidth(Math.max(160, Math.min(520, dragStartW.current + dx)))
    }
    const onUp = () => {
      if (!dragging.current) return
      dragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  if (!apiKey) {
    return (
      <div className="h-screen flex items-center justify-center" style={{ background: '#1a1918' }}>
        <div className="text-center space-y-3 max-w-sm">
          <p className="text-[#e0dbd5] font-medium">API key not set</p>
          <p className="text-[#9c9790] text-sm leading-relaxed">
            Copy{' '}
            <code className="text-[#da7756] bg-[#242220] px-1.5 py-0.5 rounded text-xs">.env.example</code>{' '}
            to{' '}
            <code className="text-[#da7756] bg-[#242220] px-1.5 py-0.5 rounded text-xs">.env</code>{' '}
            and add your{' '}
            <code className="text-[#da7756] bg-[#242220] px-1.5 py-0.5 rounded text-xs">VITE_ANTHROPIC_API_KEY</code>.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen overflow-hidden text-[#e0dbd5]" style={{ background: '#1a1918' }}>
      {/* Sidebar */}
      <aside
        className="flex-shrink-0 flex flex-col relative"
        style={{ width: sidebarWidth, background: '#161514', borderRight: '1px solid rgba(255,240,220,0.07)' }}
      >
        <TreePanel />
        {/* Drag handle */}
        <div
          className="absolute top-0 right-0 bottom-0 w-1 group"
          style={{ cursor: 'col-resize', zIndex: 10 }}
          onMouseDown={onDragStart}
        >
          <div
            className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-150"
            style={{ background: 'rgba(218,119,86,0.25)' }}
          />
        </div>
      </aside>

      {/* Main */}
      <main className="flex flex-col flex-1 overflow-hidden min-w-0">
        <ErrorBanner />
        <ChatWindow />
        <InputBar />
      </main>
    </div>
  )
}
