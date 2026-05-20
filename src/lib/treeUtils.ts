import type { Round, TreeNode } from '../types'

export function getPath(rounds: Record<string, Round>, fromId: string | null): Round[] {
  if (!fromId) return []
  const path: Round[] = []
  let id: string | null = fromId
  while (id) {
    const round: Round | undefined = rounds[id]
    if (!round) break
    path.unshift(round)
    id = round.parentId
  }
  return path
}

export function buildTree(rounds: Record<string, Round>): TreeNode[] {
  const nodes = new Map<string, TreeNode>()
  for (const r of Object.values(rounds)) {
    nodes.set(r.id, { ...r, children: [] })
  }
  const roots: TreeNode[] = []
  for (const node of nodes.values()) {
    if (node.parentId === null) {
      roots.push(node)
    } else {
      nodes.get(node.parentId)?.children.push(node)
    }
  }
  const sort = (arr: TreeNode[]): TreeNode[] => {
    arr.sort((a, b) => a.timestamp - b.timestamp)
    arr.forEach(n => sort(n.children))
    return arr
  }
  return sort(roots)
}

export function isTail(rounds: Record<string, Round>, roundId: string | null): boolean {
  if (!roundId) return true
  return !Object.values(rounds).some(r => r.parentId === roundId)
}

export function getSubtreeIds(rounds: Record<string, Round>, rootId: string): Set<string> {
  const ids = new Set<string>()
  function visit(id: string) {
    ids.add(id)
    for (const r of Object.values(rounds)) {
      if (r.parentId === id) visit(r.id)
    }
  }
  visit(rootId)
  return ids
}
