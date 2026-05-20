# Branching LLM Chat — Project Specification

## Overview

A standalone web application that wraps the Anthropic Claude API in a chat interface enhanced with a **conversation state controller**. The core interaction model is built around three roles per exchange: a **user** who poses questions, an **assistant** (Claude) who answers, and a **reviewer** who cross-references the assistant's output against supplied reference materials.

Users can branch the conversation at any past round, explore multiple dialogue paths in parallel, switch between branches without losing history, and selectively include or exclude individual rounds from the context submitted to the model.

---

## Goals

- Allow users to **fork** any prior round into a new branch
- Visualize all branches in a **tree sidebar** so the full conversation graph is always visible
- Let users **navigate** to any round in the tree and continue from there
- Support **user annotations** on assistant responses (marking segments as confused, uncertain, or good)
- Support a **reviewer** role that finds matching passages in reference materials and attaches them to a round
- Let users **selectively include or exclude rounds** when building the context sent to the model
- Persist the full conversation tree so sessions survive page refresh

---

## Core Concepts

### Round

The atomic unit of state. One round captures a complete four-part exchange:

```
Round {
  id:                string          // UUID
  parentId:          string | null   // null for the root round
  branchId:          string          // which branch this round belongs to
  question:          string          // user's message
  answer:            string          // assistant's response (empty until streamed)
  annotations:       Annotation[]   // user's marks on the answer
  citations:         Citation[]     // reviewer's matched source passages
  hallucinationFlags: HallucinationFlag[]  // reviewer's hallucination findings
  reviewStatus:      "pending" | "running" | "found" | "not_found" | "skipped"
  included:          boolean        // whether this round is submitted to the model
  model:             string         // e.g. "claude-sonnet-4-6"
  timestamp:         number
}
```

Only rounds where `included: true` are sent to the API. The minimum selectable unit is the full round — question and answer are always included or excluded together to preserve role alternation.

### Annotation

A user's mark on a specific segment of the assistant's answer:

```
Annotation {
  id:         string
  roundId:    string
  targetText: string                          // the highlighted passage
  type:       "confused" | "uncertain" | "good"
  note?:      string                          // optional free-text comment
}
```

### Citation

A passage found by the reviewer in reference materials that relates to the assistant's answer:

```
Citation {
  id:        string
  roundId:   string
  sourceId:  string     // which ReferenceSource this came from
  passage:   string     // the matched excerpt
  location:  string     // e.g. "Chapter 3, p.47"
}
```

### HallucinationFlag

A claim in the assistant's answer that the reviewer found to be unsupported by or contradicting the reference materials:

```
HallucinationFlag {
  id:         string
  roundId:    string
  claim:      string                                  // the specific claim text from the answer
  assessment: "unsupported" | "contradicted"
  // unsupported = not found in refs; contradicted = refs say the opposite
  note?:      string                                  // reviewer's explanation
}
```

### ReferenceSource

An uploaded document the reviewer searches against:

```
ReferenceSource {
  id:        string
  filename:  string
  content:   string     // extracted plain text
  uploadedAt: number
}
```

### Branch

A named sequence of rounds descending from a common ancestor:

```
Branch {
  id:          string
  label:       string   // e.g. "Branch A", "Explore tone"
  rootRoundId: string   // the round this branch forks from
  color:       string   // hex color for visual distinction
  createdAt:   number
}
```

### Conversation Tree

The full directed acyclic graph of all rounds and branches for a session. Stored as flat arrays; the tree shape is reconstructed at runtime from `parentId` links.

---

## Three-Role Model

Each round involves three distinct roles. Only `user` and `assistant` map directly to API message roles; the reviewer's output is folded into the next user message as structured context.

```
┌─────────────┬──────────────────────────────────────────────────────┐
│ Role        │ Responsibility                                        │
├─────────────┼──────────────────────────────────────────────────────┤
│ User        │ Poses the question; annotates the assistant's answer  │
│ Assistant   │ Generates the answer (Claude, streamed)               │
│ Reviewer    │ Finds matching passages in reference materials        │
└─────────────┴──────────────────────────────────────────────────────┘
```

The reviewer runs **automatically** after every assistant answer, as long as at least one reference source has been uploaded. It is a separate Claude call with two distinct tasks:

1. **Locate** — find passages in the reference materials that relate to the assistant's answer
2. **Hallucination check** — identify claims in the answer that are unsupported by or contradict the reference materials

If relevant content is found, citations and hallucination flags are attached to the round. If nothing relevant is found, the reviewer block displays "No relevant content found in reference materials" and the round records empty arrays. If no reference materials have been uploaded, the reviewer step is skipped entirely and no block is shown.

---

## UI Layout

```
┌──────────────────────┬────────────────────────────────────────────────────┐
│  Branch Tree         │  Chat Window                                       │
│  [20% width]         │  [80% width]                                       │
│                      │                                                    │
│  ● Root              │  ┌──────────────────────────────────────────────┐  │
│  ├─ ● main  ←active  │  │  ☑  Round 1                                  │  │
│  │  ├─ ● Round 2     │  │  ┌─────────────────────────────────────────┐ │  │
│  │  └─ ● Round 3     │  │  │ User: What is quantum entanglement?     │ │  │
│  └─ ● Branch B       │  │  └─────────────────────────────────────────┘ │  │
│     └─ ● B-1         │  │  ┌─────────────────────────────────────────┐ │  │
│                      │  │  │ AI: Entanglement arises when...         │ │  │
│                      │  │  │ ···········[confused]··················· │ │  │
│                      │  │  └─────────────────────────────────────────┘ │  │
│                      │  │  ┌─────────────────────────────────────────┐ │  │
│                      │  │  │ Reviewer: > "When two particles..."     │ │  │
│                      │  │  │ — Nielsen & Chuang, §2.2, p.96         │ │  │
│                      │  │  └─────────────────────────────────────────┘ │  │
│                      │  └──────────────────────────────────────────────┘  │
│                      │                                                    │
│                      │  [Text input]                      [Send] [Branch] │
└──────────────────────┴────────────────────────────────────────────────────┘
```

### Branch Tree Panel (left)

- Renders the full round tree as an indented, collapsible graph
- Each round row shows: question preview (first 40 chars), branch color dot, `included` checkbox, timestamp on hover
- Clicking any round **navigates** to that point; the chat window replays the path from root to that round
- The active round is highlighted
- **"+ New Branch"** button appears on hover over any round
- Branch labels are editable inline (double-click)

### Chat Window (right)

Displays the linear round history from root to the currently selected round. Each round is rendered as three stacked blocks:

**User block** — question text, right-aligned

**Assistant block** — answer text, left-aligned. Supports inline annotation:
- Select any text → annotation type picker appears (`confused` / `uncertain` / `good`)
- Annotated spans are highlighted with a color coded to their type
- Hovering a span shows the annotation note

**Reviewer block** — appears automatically below the assistant block whenever reference sources are uploaded:
- A spinner appears while the reviewer is running (fires immediately on `message_stop`)
- If relevant content is found: lists citations as blockquotes with source location, and lists hallucination flags (claims in the answer that are unsupported or contradicted by the references)
- If nothing relevant is found: displays "No relevant content found in reference materials"
- Hallucination flags are also highlighted inline in the assistant answer text in red, distinct from user annotation highlights

**Round inclusion toggle** — a small checkbox in the top-left corner of each round. Toggling it dims the round visually and excludes it from the next API call. Excluded rounds display a "⊘ skipped" label in the tree sidebar.

### State Controller Toolbar

```
 [← Back]  Branch: main ▾  Round 4 / 7  ~3,200 tokens  [Export]  [References ↑]
```

- **Back** — navigates to the parent round
- **Branch selector** — dropdown of all branches
- **Round counter** — position in the active path
- **Token estimate** — sum of included rounds only; warns at 75% of model limit
- **Export** — JSON (full tree) or Markdown (active path as readable transcript)
- **References** — opens the reference materials manager

### Reference Materials Manager

A slide-over panel:
- Drag-and-drop or file picker to upload PDF / plain text files
- Uploaded sources are listed with filename and character count
- Any source can be removed; removal does not delete existing citations that came from it
- Sources persist in localStorage alongside the conversation tree

---

## Data Model & State Management

### Client-Side Store

```ts
interface ConversationStore {
  // data
  rounds:     Map<string, Round>
  branches:   Map<string, Branch>
  sources:    Map<string, ReferenceSource>
  // cursor
  activeBranchId: string
  activeRoundId:  string
  // derived
  activePath:  Round[]       // root → activeRound, only included rounds for API
  fullPath:    Round[]       // root → activeRound, all rounds for display
  treeRoot:    TreeRound     // nested structure for sidebar
  // actions
  sendMessage(question: string): Promise<void>
  runReviewer(roundId: string): Promise<void>
  addAnnotation(roundId: string, a: Omit<Annotation, "id">): void
  toggleIncluded(roundId: string): void
  branchFrom(roundId: string, label?: string): Branch
  navigateTo(roundId: string): void
  deleteSubtree(roundId: string): void
  uploadSource(file: File): Promise<void>
}
```

### Persistence

Serialize the full store to `localStorage` on every state change (debounced 300ms). On mount, rehydrate from storage. Reference source content is stored alongside the conversation tree. Provide a **Clear Session** action that resets rounds and branches but optionally retains reference sources.

---

## Anthropic Claude Integration

### Main Conversation Call

`sendMessage` builds the messages array from `activePath` (included rounds only). The annotations and citations from round N are serialized into the user message that opens round N+1, giving the model visibility into the feedback loop:

```ts
function buildMessages(path: Round[], newQuestion: string): MessageParam[] {
  const messages: MessageParam[] = []

  for (let i = 0; i < path.length; i++) {
    const round = path[i]
    const nextRound = path[i + 1]

    // The user turn for this round carries feedback from the *previous* round
    // (annotations + citations) prepended to the question
    const prevFeedback = i > 0 ? serializeFeedback(path[i - 1]) : ""
    messages.push({
      role: "user",
      content: prevFeedback + round.question,
    })
    messages.push({
      role: "assistant",
      content: round.answer,
    })
  }

  // New question, carries feedback from the last completed round
  const lastFeedback = path.length > 0 ? serializeFeedback(path[path.length - 1]) : ""
  messages.push({ role: "user", content: lastFeedback + newQuestion })

  return messages
}

function serializeFeedback(round: Round): string {
  if (!round.annotations.length && !round.citations.length) return ""
  const parts: string[] = []
  if (round.annotations.length) {
    parts.push("[User Annotations on previous answer]")
    for (const a of round.annotations) {
      parts.push(`- "${a.targetText}" → ${a.type}${a.note ? `: ${a.note}` : ""}`)
    }
  }
  if (round.citations.length) {
    parts.push("[Reviewer Citations]")
    for (const c of round.citations) {
      parts.push(`> "${c.passage}" — ${c.location}`)
    }
  }
  return parts.join("\n") + "\n\n"
}
```

Streaming is enabled (`stream: true`); the answer is written incrementally into the round's `answer` field.

### Reviewer Call

`runReviewer` is a separate, non-streaming Claude call. It fires automatically on `message_stop` whenever at least one reference source is uploaded. It has two tasks: locate relevant passages and check for hallucinations.

```ts
async function runReviewer(round: Round, sources: ReferenceSource[]): Promise<ReviewResult> {
  if (!sources.length) return { status: "skipped", citations: [], hallucinationFlags: [] }

  const sourceBlock = sources
    .map(s => `--- SOURCE: ${s.filename} ---\n${s.content}`)
    .join("\n\n")

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 1024,
    system: `You are a citation reviewer with two tasks:
1. LOCATE: Find passages in the reference documents that directly relate to or support the answer.
2. HALLUCINATION CHECK: Identify specific claims in the answer that are unsupported by or contradict the references.

Return a single JSON object with this shape:
{
  "status": "found" | "not_found",
  "citations": [{ "passage": string, "location": string }],
  "hallucinationFlags": [{ "claim": string, "assessment": "unsupported" | "contradicted", "note": string }]
}
- Set status to "not_found" if no relevant content exists in the references.
- citations and hallucinationFlags may each be empty arrays.
- Return only the JSON object, no other text.`,
    messages: [
      {
        role: "user",
        content: `ANSWER:\n${round.answer}\n\nREFERENCES:\n${sourceBlock}`,
      },
    ],
  })

  const result = JSON.parse(response.content[0].text)
  return {
    status: result.status,
    citations: result.citations ?? [],
    hallucinationFlags: result.hallucinationFlags ?? [],
  }
}

interface ReviewResult {
  status: "found" | "not_found" | "skipped"
  citations: Omit<Citation, "id" | "roundId">[]
  hallucinationFlags: Omit<HallucinationFlag, "id" | "roundId">[]
}
```

**Trigger logic:** `runReviewer` is called automatically as soon as `message_stop` is received from the main conversation stream, if `sources.size > 0`. No user action required. The round's `reviewStatus` transitions: `pending` → `running` → `found` / `not_found` / `skipped`.

### Context Window Management

- Token estimate = sum of serialized lengths of all included rounds in `activePath`
- Warn at 75% of model context limit (leaving headroom for feedback blocks)
- **Summarize above** — replaces all included rounds above a selected point with a single summary round, preserving branch structure below

### Prompt Caching

Mark the last round of the shared prefix (root → branch fork point) as cacheable:

```ts
const forkIndex = messages.findLastIndex((_, i) => activePath[Math.floor(i/2)]?.branchId === "main")
if (forkIndex >= 0) {
  const msg = messages[forkIndex]
  msg.content = [{ type: "text", text: msg.content as string, cache_control: { type: "ephemeral" } }]
}
```

---

## Tech Stack

| Layer | Choice | Reason |
|---|---|---|
| Framework | React 19 (or Svelte 5) | Component model suits the split-pane layout |
| Styling | Tailwind CSS | Utility-first; easy dark mode |
| State | Zustand | Minimal boilerplate for tree mutations |
| Tree rendering | `react-arborist` or custom SVG | Needs interactive round selection |
| Text annotation | Custom selection API wrapper | Highlight arbitrary spans with metadata |
| PDF parsing | `pdfjs-dist` | Extract plain text from uploaded PDFs client-side |
| LLM client | `@anthropic-ai/sdk` | Official streaming client |
| Bundler | Vite | Fast HMR, native ESM |
| Persistence | localStorage → IndexedDB | Progressive upgrade path |

---

## File Structure

```
rush/
├── src/
│   ├── components/
│   │   ├── BranchTree/
│   │   │   ├── TreePanel.tsx           # sidebar container
│   │   │   ├── TreeRound.tsx           # single round row with inclusion toggle
│   │   │   └── BranchLabel.tsx         # inline-editable label
│   │   ├── Chat/
│   │   │   ├── ChatWindow.tsx          # round list
│   │   │   ├── RoundBlock.tsx          # one full round (question + answer + review)
│   │   │   ├── AnnotatableText.tsx     # answer text with highlight-to-annotate
│   │   │   ├── AnnotationChip.tsx      # inline annotation badge
│   │   │   ├── CitationBlock.tsx       # reviewer output display
│   │   │   └── InputBar.tsx            # send + branch + review buttons
│   │   ├── References/
│   │   │   ├── ReferencePanel.tsx      # slide-over manager
│   │   │   └── SourceRow.tsx           # single uploaded source
│   │   └── Toolbar/
│   │       └── StateToolbar.tsx        # back / branch selector / token count / export
│   ├── store/
│   │   ├── conversationStore.ts        # Zustand store
│   │   └── persistence.ts             # localStorage adapter
│   ├── lib/
│   │   ├── anthropic.ts               # API client, streaming, reviewer call
│   │   ├── messageBuilder.ts          # buildMessages + serializeFeedback
│   │   ├── treeUtils.ts               # path traversal, subtree ops
│   │   ├── pdfParser.ts               # pdfjs-dist wrapper
│   │   └── tokenEstimator.ts          # rough token counter
│   ├── App.tsx
│   └── main.tsx
├── public/
├── index.html
├── package.json
├── vite.config.ts
└── PROJECT.md
```

---

## User Flows

### Flow 1 — Start a conversation

1. User opens app → blank chat, single root round, no branches
2. User types question → `sendMessage()` fires → Claude streams the answer → round committed
3. Continue; rounds chain linearly on `main` branch

### Flow 2 — Annotate an answer

1. User selects a span of text in an assistant answer → type picker appears
2. User picks `confused` → annotation saved to the round
3. The highlighted span turns amber; hovering shows any note
4. On the next `sendMessage`, `serializeFeedback` prepends the annotation to the user message

### Flow 3 — Automatic review against reference materials

1. User opens Reference panel → uploads a PDF → `pdfParser` extracts text → `ReferenceSource` saved
2. After every assistant answer, `runReviewer` fires automatically on `message_stop`
3. Reviewer block shows a spinner while running
4. On completion:
   - If relevant content found: citations appear as blockquotes with source locations; any hallucination flags are listed and highlighted in red inline within the answer text
   - If nothing relevant found: block displays "No relevant content found in reference materials"; `citations` and `hallucinationFlags` are stored as empty arrays

### Flow 4 — Selective round inclusion

1. User unchecks the inclusion toggle on a round → round dims, tree shows "⊘ skipped"
2. Token estimate in toolbar updates immediately
3. On next send, excluded rounds are absent from the messages array; included rounds appear in original order

### Flow 5 — Branch from a past round

1. User right-clicks a past round → **"Branch from here"**
2. `branchFrom(roundId)` creates a new branch; tree updates
3. Active context switches to the new branch's empty tail
4. User sends a question → Claude receives history up to the fork point + new question

### Flow 6 — Switch branches

1. User clicks any round in the tree sidebar
2. `navigateTo(roundId)` recomputes `activePath` → chat re-renders; no API call

### Flow 7 — Export

1. User clicks Export → chooses JSON (full tree) or Markdown (active path as transcript)
2. Markdown includes annotations and citations inline below each answer

---

## Non-Goals (v1)

- Real-time multiplayer / collaborative branching
- Server-side session storage
- Branch merging
- Mobile layout
- Per-branch system prompts
- Semantic search / vector embeddings for reference retrieval (reviewer uses full-text in v1)

---

## Open Questions

1. Should branch creation be explicit (button) or implicit (editing a past question auto-forks)?
2. Soft-delete (hidden, restorable) or hard-delete (immediate prune) for removed rounds?
3. Should the reviewer's auto-trigger delay (3 s) be user-configurable?
