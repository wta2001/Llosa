import Anthropic from '@anthropic-ai/sdk'
import type { Round } from '../types'

const client = new Anthropic({
  apiKey: import.meta.env.VITE_ANTHROPIC_API_KEY as string,
  dangerouslyAllowBrowser: true,
})

const SYSTEM = `You are operating inside a branching conversation tool with hard context control.

How it works:
- The user annotates each AI response block-by-block after receiving it.
- Only explicitly marked blocks are retained as context. Unmarked blocks are permanently discarded.
- Annotation states: green = understood, yellow = still reviewing, red ([DISPUTED]) = user actively disagrees.
- The conversation history you receive has already been filtered by the user's choices. It may be sparse, selective, or non-linear — this is intentional.
- Branches can be created from any historical point with re-annotated context.

When you encounter [DISPUTED] blocks in prior assistant turns, the user disagreed with that content — engage with the disagreement directly when relevant, do not treat it as established fact.
Respond to the context exactly as given. Do not assume or reference content that is not present.`

export async function streamAnswer(
  path: Round[],
  question: string,
  onChunk: (text: string) => void,
): Promise<void> {
  const messages: { role: 'user' | 'assistant'; content: string }[] = []

  for (const round of path) {
    // Skip rounds whose effective answer was entirely discarded (all blocks none).
    // Both the question and answer are excluded — user chose not to carry this exchange forward.
    if (!round.answer) continue
    messages.push({ role: 'user', content: round.question })
    messages.push({ role: 'assistant', content: round.answer })
  }
  messages.push({ role: 'user', content: question })

  const stream = client.messages.stream({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    system: SYSTEM,
    messages,
  })

  stream.on('text', onChunk)
  await stream.finalMessage()
}
