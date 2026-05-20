import type { Round, ResponseBlock, BlockStatus } from '../types'

export function parseBlocks(markdown: string): ResponseBlock[] {
  const chunks: string[] = []
  const lines = markdown.split('\n')
  let current: string[] = []
  let inCode = false

  for (const line of lines) {
    if (line.trimStart().startsWith('```')) {
      if (!inCode) {
        const text = current.join('\n').trim()
        if (text) chunks.push(text)
        current = [line]
        inCode = true
      } else {
        current.push(line)
        chunks.push(current.join('\n'))
        current = []
        inCode = false
      }
    } else if (!inCode && line.trim() === '') {
      const text = current.join('\n').trim()
      if (text) chunks.push(text)
      current = []
    } else {
      current.push(line)
    }
  }
  const tail = current.join('\n').trim()
  if (tail) chunks.push(tail)

  return chunks.filter(Boolean).map(content => ({
    id: crypto.randomUUID(),
    content,
    status: 'none' as BlockStatus,
  }))
}

const STATUS_LABEL: Record<BlockStatus, string> = {
  none: 'none',
  green: 'understood',
  yellow: 'reviewing',
  red: 'disputed',
}

// Returns the assistant text for API context.
// - No blocks (pre-annotation round): full answer.
// - All blocks none: empty string → round excluded from context entirely.
// - Annotated blocks (green/yellow/red) enter context.
// - Red blocks are prefixed [DISPUTED] to signal disagreement.
// - Blocks re-annotated after a merge (status ≠ originalStatus) are prefixed with the change.
export function effectiveAnswer(round: Round): string {
  const verificationSuffix = round.verifiedQuestions?.length
    ? '\n\n' + round.verifiedQuestions
        .map(q => `[User verified via branch (no disputes): "${q}"]`)
        .join('\n')
    : ''

  if (!round.blocks) return round.answer + verificationSuffix
  const annotated = round.blocks.filter(b => b.status !== 'none')
  if (annotated.length === 0) return verificationSuffix.trim()
  const body = annotated
    .map(b => {
      const reannotated = b.originalStatus && b.originalStatus !== b.status
      if (reannotated) {
        return `[Re-evaluated via merge: ${STATUS_LABEL[b.originalStatus!]} → ${STATUS_LABEL[b.status]}]\n${b.content}`
      }
      if (b.status === 'red') return `[DISPUTED]\n${b.content}`
      return b.content
    })
    .join('\n\n')
  return body + verificationSuffix
}
