import type { Round } from '../types'
import { getPath } from './treeUtils'

// Builds the linear context sequence for the AI, handling merge-induced cycles.
// For each node that has mergeSourceIds, traces backward from each source,
// inserting rounds not yet in context immediately after that node.
// Terminates when the backward trace hits a round already in context —
// this is what breaks the cycle without infinite looping.
export function buildContext(
  rounds: Record<string, Round>,
  activeRoundId: string | null,
): Round[] {
  const path = getPath(rounds, activeRoundId)
  const inContext = new Set(path.map(r => r.id))
  const result: Round[] = [...path]

  let i = 0
  while (i < result.length) {
    const node = result[i]
    for (const sourceId of node.mergeSourceIds) {
      const chain: Round[] = []
      let cur: Round | undefined = rounds[sourceId]
      while (cur && !inContext.has(cur.id)) {
        chain.unshift(cur)
        inContext.add(cur.id)
        cur = cur.parentId ? rounds[cur.parentId] : undefined
      }
      if (chain.length > 0) {
        result.splice(i + 1, 0, ...chain)
      }
    }
    i++
  }

  return result
}
