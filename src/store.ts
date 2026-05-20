import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Round, Branch, BlockStatus } from './types'
import { getPath, isTail, getSubtreeIds } from './lib/treeUtils'
import { parseBlocks, effectiveAnswer } from './lib/blocks'
import { buildContext } from './lib/context'
import { streamAnswer } from './lib/anthropic'

const COLORS = ['#da7756', '#7a9e88', '#9088b8', '#b88878', '#6888a8', '#a89848', '#a87088']

function freshMain(): Branch {
  return { id: 'main', label: 'main', rootRoundId: null, color: COLORS[0], createdAt: Date.now() }
}

function nextBranchLabel(count: number): string {
  return `Branch ${String.fromCharCode(64 + count)}`
}

export interface SessionSnapshot {
  label: string
  rounds: Record<string, Round>
  branches: Record<string, Branch>
  activeBranchId: string
  activeRoundId: string | null
  createdAt: number
}

interface Store {
  // Active session's conversation data (flat for easy component access)
  rounds: Record<string, Round>
  branches: Record<string, Branch>
  activeBranchId: string
  activeRoundId: string | null

  // Session registry
  activeSessionId: string
  activeSessionLabel: string
  activeSessionCreatedAt: number
  inactiveSessions: Record<string, SessionSnapshot>

  // Runtime (not persisted)
  streamingRoundIds: Record<string, boolean>
  error: string | null
  mergingFrom: string | null

  // Session actions
  createSession: () => void
  switchSession: (id: string) => void
  renameSession: (id: string, label: string) => void
  deleteSession: (id: string) => void

  // Conversation actions
  sendMessage: (question: string) => Promise<void>
  branchFrom: (roundId: string) => void
  deleteSubtree: (rootId: string) => void
  commitPath: () => void
  setBlockStatus: (roundId: string, blockId: string, status: BlockStatus) => void
  createMerge: (sourceRoundId: string, targetRoundId: string) => void
  navigateTo: (roundId: string) => void
  toggleIncluded: (roundId: string) => void
  setMergingFrom: (id: string | null) => void
}

function snapshotActive(s: Store): SessionSnapshot {
  return {
    label: s.activeSessionLabel,
    rounds: s.rounds,
    branches: s.branches,
    activeBranchId: s.activeBranchId,
    activeRoundId: s.activeRoundId,
    createdAt: s.activeSessionCreatedAt,
  }
}

function freshSessionState(label: string) {
  return {
    activeSessionId: crypto.randomUUID(),
    activeSessionLabel: label,
    activeSessionCreatedAt: Date.now(),
    rounds: {} as Record<string, Round>,
    branches: { main: freshMain() } as Record<string, Branch>,
    activeBranchId: 'main',
    activeRoundId: null as string | null,
    streamingRoundIds: {} as Record<string, boolean>,
    error: null as string | null,
  }
}

export const useStore = create<Store>()(
  persist(
    (set, get) => ({
      rounds: {},
      branches: { main: freshMain() },
      activeBranchId: 'main',
      activeRoundId: null,

      activeSessionId: crypto.randomUUID(),
      activeSessionLabel: 'Tree 1',
      activeSessionCreatedAt: Date.now(),
      inactiveSessions: {},

      streamingRoundIds: {},
      error: null,
      mergingFrom: null,

      setMergingFrom: (id) => set({ mergingFrom: id }),

      createSession: () => {
        const s = get()
        const count = Object.keys(s.inactiveSessions).length + 2
        set({
          inactiveSessions: { ...s.inactiveSessions, [s.activeSessionId]: snapshotActive(s) },
          ...freshSessionState(`Tree ${count}`),
        })
      },

      switchSession: (id: string) => {
        const s = get()
        if (id === s.activeSessionId) return
        const target = s.inactiveSessions[id]
        if (!target) return
        const { [id]: _, ...remaining } = s.inactiveSessions
        set({
          inactiveSessions: { ...remaining, [s.activeSessionId]: snapshotActive(s) },
          activeSessionId: id,
          activeSessionLabel: target.label,
          activeSessionCreatedAt: target.createdAt,
          rounds: target.rounds,
          branches: target.branches,
          activeBranchId: target.activeBranchId,
          activeRoundId: target.activeRoundId,
          streamingRoundIds: {},
          error: null,
          mergingFrom: null,
        })
      },

      renameSession: (id: string, label: string) => {
        const s = get()
        if (id === s.activeSessionId) {
          set({ activeSessionLabel: label })
        } else {
          set(prev => ({
            inactiveSessions: {
              ...prev.inactiveSessions,
              [id]: { ...prev.inactiveSessions[id], label },
            },
          }))
        }
      },

      deleteSession: (id: string) => {
        const s = get()
        const inactiveIds = Object.keys(s.inactiveSessions)

        if (id === s.activeSessionId) {
          if (inactiveIds.length === 0) {
            // Last session — reset to a fresh one
            set({ ...freshSessionState('Tree 1'), inactiveSessions: {} })
          } else {
            const nextId = inactiveIds.sort(
              (a, b) => s.inactiveSessions[b].createdAt - s.inactiveSessions[a].createdAt
            )[0]
            const next = s.inactiveSessions[nextId]
            const { [nextId]: _, ...remaining } = s.inactiveSessions
            set({
              inactiveSessions: remaining,
              activeSessionId: nextId,
              activeSessionLabel: next.label,
              activeSessionCreatedAt: next.createdAt,
              rounds: next.rounds,
              branches: next.branches,
              activeBranchId: next.activeBranchId,
              activeRoundId: next.activeRoundId,
              streamingRoundIds: {},
              error: null,
            })
          }
        } else {
          const { [id]: _, ...remaining } = s.inactiveSessions
          set({ inactiveSessions: remaining })
        }
      },

      sendMessage: async (question: string) => {
        // Auto-commit any pending draft rounds before adding the new question
        get().commitPath()

        const state = get()
        let { activeBranchId } = state
        const { activeRoundId, rounds, branches, streamingRoundIds } = state

        if (activeRoundId && streamingRoundIds[activeRoundId]) return

        if (activeRoundId && !isTail(rounds, activeRoundId) && activeBranchId === rounds[activeRoundId]?.branchId) {
          const count = Object.keys(branches).length
          const newBranch: Branch = {
            id: crypto.randomUUID(),
            label: nextBranchLabel(count),
            rootRoundId: activeRoundId,
            color: COLORS[count % COLORS.length],
            createdAt: Date.now(),
          }
          set(s => ({ branches: { ...s.branches, [newBranch.id]: newBranch } }))
          activeBranchId = newBranch.id
        }

        const roundId = crypto.randomUUID()
        const newRound: Round = {
          id: roundId,
          parentId: activeRoundId,
          branchId: activeBranchId,
          question,
          answer: '',
          blocks: null,
          included: true,
          committed: false,
          timestamp: Date.now(),
          mergeSourceIds: [],
        }

        const apiPath = buildContext(rounds, activeRoundId)
          .filter(r => r.included)
          .map(r => ({ ...r, answer: effectiveAnswer(r) }))

        set(s => ({
          rounds: { ...s.rounds, [roundId]: newRound },
          activeRoundId: roundId,
          activeBranchId,
          streamingRoundIds: { ...s.streamingRoundIds, [roundId]: true },
          error: null,
        }))

        try {
          await streamAnswer(apiPath, question, chunk => {
            set(s => ({
              rounds: {
                ...s.rounds,
                [roundId]: { ...s.rounds[roundId], answer: s.rounds[roundId].answer + chunk },
              },
            }))
          })
        } catch (err) {
          set(s => {
            const { [roundId]: _, ...rest } = s.streamingRoundIds
            return { error: String(err), streamingRoundIds: rest }
          })
          return
        }

        set(s => {
          const { [roundId]: _, ...rest } = s.streamingRoundIds
          const answer = s.rounds[roundId]?.answer ?? ''
          return {
            streamingRoundIds: rest,
            rounds: { ...s.rounds, [roundId]: { ...s.rounds[roundId], blocks: parseBlocks(answer) } },
          }
        })
      },

      deleteSubtree: (rootId: string) => {
        const s = get()
        const toDelete = getSubtreeIds(s.rounds, rootId)
        const parentId = s.rounds[rootId]?.parentId ?? null

        const newRounds: Record<string, Round> = {}
        for (const [id, r] of Object.entries(s.rounds)) {
          if (!toDelete.has(id)) newRounds[id] = r
        }

        // Remove branches that have no remaining rounds and aren't 'main'
        const usedBranchIds = new Set(Object.values(newRounds).map(r => r.branchId))
        const newBranches: Record<string, Branch> = {}
        for (const [id, b] of Object.entries(s.branches)) {
          if (id === 'main' || usedBranchIds.has(id)) newBranches[id] = b
        }

        const newActiveRoundId = toDelete.has(s.activeRoundId ?? '') ? parentId : s.activeRoundId
        const newActiveBranchId = newActiveRoundId
          ? (newRounds[newActiveRoundId]?.branchId ?? 'main')
          : 'main'

        set({
          rounds: newRounds,
          branches: newBranches,
          activeRoundId: newActiveRoundId,
          activeBranchId: newActiveBranchId,
        })
      },

      commitPath: () => {
        const s = get()
        const path = getPath(s.rounds, s.activeRoundId)
        // Only the leaf (last round on path) can be committed
        const leaf = path[path.length - 1]
        const uncommitted = leaf && !leaf.committed ? [leaf] : []
        if (uncommitted.length === 0) return

        const toDelete = new Set<string>()
        const updates: Record<string, Round> = {}

        for (const r of uncommitted) {
          const retained = r.blocks ? r.blocks.filter(b => b.status !== 'none') : null
          if (retained !== null && retained.length === 0) {
            // No blocks annotated — discard both question and answer
            toDelete.add(r.id)
          } else {
            // Stamp originalStatus at commit time so re-annotation via merge is detectable
            const stamped = retained ? retained.map(b => ({ ...b, originalStatus: b.originalStatus ?? b.status })) : null
            updates[r.id] = { ...r, committed: true, blocks: stamped }
          }
        }

        const newRounds: Record<string, Round> = {}
        for (const [id, round] of Object.entries(s.rounds)) {
          if (!toDelete.has(id)) newRounds[id] = id in updates ? updates[id] : round
        }

        let newActiveRoundId = s.activeRoundId
        if (newActiveRoundId && toDelete.has(newActiveRoundId)) {
          const lastKept = [...path].reverse().find(r => !toDelete.has(r.id))
          newActiveRoundId = lastKept?.id ?? null
        }

        set({
          rounds: newRounds,
          activeRoundId: newActiveRoundId,
          activeBranchId: newActiveRoundId ? (newRounds[newActiveRoundId]?.branchId ?? 'main') : 'main',
        })
      },

      createMerge: (sourceRoundId: string, targetRoundId: string) => {
        if (sourceRoundId === targetRoundId) return
        set(s => {
          const target = s.rounds[targetRoundId]
          if (!target) return s
          if (target.mergeSourceIds.includes(sourceRoundId)) return s

          const source = s.rounds[sourceRoundId]
          if (!source) return s

          const isLeaf = !Object.values(s.rounds).some(r => r.parentId === sourceRoundId)
          const hasAnnotations = source.blocks != null && source.blocks.some(b => b.status !== 'none')

          if (isLeaf && !hasAnnotations) {
            // Empty merge: leaf had no annotations — delete it, navigate to target, no arc
            const { [sourceRoundId]: _drop, ...remainingRounds } = s.rounds
            const usedBranchIds = new Set(Object.values(remainingRounds).map(r => r.branchId))
            const newBranches: Record<string, Branch> = {}
            for (const [id, b] of Object.entries(s.branches)) {
              if (id === 'main' || usedBranchIds.has(id)) newBranches[id] = b
            }
            remainingRounds[targetRoundId] = {
              ...target,
              reAnnotatable: true,
              verifiedQuestions: [...(target.verifiedQuestions ?? []), source.question],
            }
            return {
              rounds: remainingRounds,
              branches: newBranches,
              activeRoundId: targetRoundId,
              activeBranchId: target.branchId,
            }
          }

          // Real merge: source has annotations — commit it and add the arc
          const updatedRounds = { ...s.rounds }
          if (!source.committed) {
            const retained = source.blocks!
              .filter(b => b.status !== 'none')
              .map(b => ({ ...b, originalStatus: b.originalStatus ?? b.status }))
            updatedRounds[sourceRoundId] = { ...source, committed: true, blocks: retained }
          }
          updatedRounds[targetRoundId] = {
            ...target,
            mergeSourceIds: [...target.mergeSourceIds, sourceRoundId],
          }
          return { rounds: updatedRounds }
        })
      },

      setBlockStatus: (roundId: string, blockId: string, status: BlockStatus) => {
        set(s => {
          const round = s.rounds[roundId]
          if (!round?.blocks) return s
          return {
            rounds: {
              ...s.rounds,
              [roundId]: {
                ...round,
                blocks: round.blocks.map(b => b.id === blockId ? { ...b, status } : b),
              },
            },
          }
        })
      },

      branchFrom: (roundId: string) => {
        const state = get()
        const round = state.rounds[roundId]
        if (!round?.answer) return
        const count = Object.keys(state.branches).length
        const newBranch: Branch = {
          id: crypto.randomUUID(),
          label: nextBranchLabel(count),
          rootRoundId: roundId,
          color: COLORS[count % COLORS.length],
          createdAt: Date.now(),
        }
        set(s => ({
          branches: { ...s.branches, [newBranch.id]: newBranch },
          activeBranchId: newBranch.id,
          activeRoundId: roundId,
        }))
      },

      navigateTo: (roundId: string) => {
        const round = get().rounds[roundId]
        if (!round) return
        set({ activeRoundId: roundId, activeBranchId: round.branchId })
      },

      toggleIncluded: (roundId: string) => {
        set(s => ({
          rounds: {
            ...s.rounds,
            [roundId]: { ...s.rounds[roundId], included: !s.rounds[roundId].included },
          },
        }))
      },
    }),
    {
      name: 'branching-chat-v1',
      version: 2,
      migrate: (raw: unknown, fromVersion: number) => {
        const s = raw as any
        if (fromVersion < 1) {
          const mark = (rounds: any) => {
            for (const r of Object.values(rounds ?? {})) {
              (r as any).committed ??= true
              ;(r as any).blocks ??= null
            }
          }
          mark(s?.rounds)
          for (const sess of Object.values(s?.inactiveSessions ?? {})) {
            mark((sess as any)?.rounds)
          }
        }
        if (fromVersion < 2) {
          const addMerge = (rounds: any) => {
            for (const r of Object.values(rounds ?? {})) {
              (r as any).mergeSourceIds ??= []
            }
          }
          addMerge(s?.rounds)
          for (const sess of Object.values(s?.inactiveSessions ?? {})) {
            addMerge((sess as any)?.rounds)
          }
        }
        return s as Store
      },
      partialize: s => ({
        rounds: s.rounds,
        branches: s.branches,
        activeBranchId: s.activeBranchId,
        activeRoundId: s.activeRoundId,
        activeSessionId: s.activeSessionId,
        activeSessionLabel: s.activeSessionLabel,
        activeSessionCreatedAt: s.activeSessionCreatedAt,
        inactiveSessions: s.inactiveSessions,
      }),
    }
  )
)
