# Context organizer

A branching chat interface with hard context control, inspired by Mario Vargas Llosa — a writer who understood that a single straight line is almost never the whole story.

## What it does

Standard chat tools feed every exchange into context unconditionally. Llosa gives you surgical control over what the model actually sees.

**Branching** — Fork the conversation from any past round. Both paths remain intact and fully navigable. The model only sees the root-to-leaf path you are currently on.

**Block annotation** — Every AI response is parsed into blocks (paragraphs and code fences). Before an exchange enters the permanent record, you mark each block independently:
- `understood` — enters context as-is
- `reviewing` — enters flagged as unresolved
- `disputed` — enters with a `[DISPUTED]` prefix; the model is told not to build on it
- `none` — silently discarded at commit, as if it was never said

**Commit** — Annotating locks the round permanently. Only the leaf node on the active path can be in draft state. Sending the next message auto-commits the current draft.

**Merge** — A branch that has reached its conclusion can be merged back into any earlier node. The merge carries annotated knowledge forward into the target's context. Two modes:
- *Real merge* — source has annotations; a dashed arc appears in the tree; the target's committed blocks unlock for re-annotation
- *Empty merge* — pure verification pass; source branch is deleted; target receives a quiet verification note

## Setup

```bash
git clone https://github.com/tadorna-ferruginea/context-organizer.git
cd context-organizer
npm install
cp .env.example .env
# add your Anthropic API key to .env
npm run dev
```

Requires an [Anthropic API key](https://console.anthropic.com/).

## Stack

- React 18 + TypeScript + Vite
- Tailwind CSS
- Zustand (persisted, versioned schema)
- `@anthropic-ai/sdk` with streaming
- Custom SVG tree layout — no graph library

## The name

Mario Vargas Llosa built his novels around three narrative techniques:

- *Cajas chinas* — stories nested inside stories. In Llosa: **branching**.
- *Vasos comunicantes* — parallel threads that reshape each other when they finally touch. In Llosa: **merge**.
- *El dato escondido* — withhold information, surface it at the right moment. In Llosa: **block annotation**.

Llosa said the novel is the art of lying in order to tell a deeper truth. This tool is the opposite: the art of being ruthlessly precise about what you actually believe — so the model can meet you there.
