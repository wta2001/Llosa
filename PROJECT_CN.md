# 分支式 LLM 对话窗口 — 项目规格文档

## 项目概述

这是一个独立的 Web 应用，将 Anthropic Claude API 封装在具备**对话状态控制器**的聊天界面中。核心交互模型围绕每轮交换的三个角色展开：提出问题的**用户**、生成回答的**AI 助手**（Claude），以及在参考材料中查找相关原文进行对照的**审阅者**。

用户可以在任意历史回合创建分支、并行探索多条对话路径、在不丢失历史记录的情况下切换分支，并可以选择性地提交或跳过特定回合以精确控制发送给模型的上下文。

---

## 项目目标

- 允许用户在任意历史**回合**派生新分支
- 在**树形侧边栏**中可视化所有分支，始终保持完整的对话图谱可见
- 允许用户**跳转**至树中任意回合并从该点继续对话
- 支持**用户标注**：对 AI 回答的特定片段标记理解程度（困惑 / 存疑 / 理解）
- 支持**审阅者**角色：在参考材料中找到与 AI 回答相关的原文并附加到该回合
- 允许用户**选择性地提交或跳过回合**，精准控制发送给模型的上下文
- 持久化完整的对话树，使会话在页面刷新后依然保留

---

## 核心概念

### 回合（Round）

状态的最小单元。一个回合包含四个部分组成的完整交换：

```
Round {
  id:                 string          // UUID
  parentId:           string | null   // 根回合为 null
  branchId:           string          // 所属分支标识
  question:           string          // 用户的提问
  answer:             string          // AI 的回答（流式传输完成前为空）
  annotations:        Annotation[]   // 用户对回答的标注
  citations:          Citation[]     // 审阅者找到的参考原文
  hallucinationFlags: HallucinationFlag[]  // 审阅者发现的幻觉论断
  reviewStatus:       "pending" | "running" | "found" | "not_found" | "skipped"
  included:           boolean        // 是否提交给模型
  model:              string         // 例如 "claude-sonnet-4-6"
  timestamp:          number
}
```

只有 `included: true` 的回合才会被发送给 API。最小可选单元是完整的回合——提问与回答始终一起提交或跳过，以保证角色交替不被破坏。

### 标注（Annotation）

用户对 AI 回答某个片段的标记：

```
Annotation {
  id:         string
  roundId:    string
  targetText: string                          // 被高亮的文字
  type:       "confused" | "uncertain" | "good"
  note?:      string                          // 可选的文字备注
}
```

### 引用（Citation）

审阅者在参考材料中找到的与 AI 回答相关的段落：

```
Citation {
  id:        string
  roundId:   string
  sourceId:  string     // 来源于哪份参考资料
  passage:   string     // 匹配的原文片段
  location:  string     // 例如 "第三章，第47页"
}
```

### 幻觉标记（HallucinationFlag）

审阅者发现的 AI 回答中未被参考材料支撑、或与参考材料相矛盾的具体论断：

```
HallucinationFlag {
  id:         string
  roundId:    string
  claim:      string                                  // 回答中的具体论断文字
  assessment: "unsupported" | "contradicted"
  // unsupported = 参考材料中未找到支撑；contradicted = 参考材料持相反观点
  note?:      string                                  // 审阅者的说明
}
```

### 参考来源（ReferenceSource）

用户上传的供审阅者检索的文档：

```
ReferenceSource {
  id:         string
  filename:   string
  content:    string     // 提取出的纯文本内容
  uploadedAt: number
}
```

### 分支（Branch）

从某个公共祖先回合向下延伸的具名回合序列：

```
Branch {
  id:          string
  label:       string   // 例如 "分支 A"、"探索语气"
  rootRoundId: string   // 该分支派生自哪个回合
  color:       string   // 十六进制颜色，用于树中的视觉区分
  createdAt:   number
}
```

### 对话树（Conversation Tree）

一个会话的所有回合与分支构成的完整有向无环图（DAG）。以平铺数组形式存储；树的结构通过 `parentId` 链接在运行时重建。

---

## 三角色模型

每个回合涉及三个不同角色。只有 `user` 和 `assistant` 直接映射到 API 的消息角色；审阅者的输出被折叠进下一条用户消息，以结构化标签的形式呈现给模型。

```
┌───────────┬────────────────────────────────────────────────────────┐
│ 角色      │ 职责                                                   │
├───────────┼────────────────────────────────────────────────────────┤
│ 用户      │ 提出问题；对 AI 回答进行标注                           │
│ AI 助手   │ 生成回答（Claude，流式传输）                           │
│ 审阅者    │ 在参考材料中找到与回答相关的原文片段                   │
└───────────┴────────────────────────────────────────────────────────┘
```

只要至少有一份参考来源已上传，审阅者在每次 AI 回答完成后**自动触发**。这是一次独立的 Claude 调用，承担两项具体任务：

1. **定位** — 在参考材料中找到与 AI 回答相关的段落
2. **幻觉检查** — 识别回答中未被参考材料支撑、或与参考材料相矛盾的具体论断

若找到相关内容，引用和幻觉标记将附加到该回合。若未找到任何相关内容，审阅者区块显示"在参考材料中未找到相关内容"，回合记录空数组。若未上传任何参考材料，审阅步骤完全跳过，不显示审阅者区块。

---

## 界面布局

```
┌──────────────────────┬────────────────────────────────────────────────────┐
│  分支树              │  聊天窗口                                          │
│  [宽度 20%]          │  [宽度 80%]                                        │
│                      │                                                    │
│  ● 根节点            │  ┌──────────────────────────────────────────────┐  │
│  ├─ ● main  ←当前    │  │  ☑  回合 1                                   │  │
│  │  ├─ ● 回合 2      │  │  ┌─────────────────────────────────────────┐ │  │
│  │  └─ ● 回合 3      │  │  │ 用户：量子纠缠是什么？                  │ │  │
│  └─ ● 分支 B         │  │  └─────────────────────────────────────────┘ │  │
│     └─ ● B-1         │  │  ┌─────────────────────────────────────────┐ │  │
│                      │  │  │ AI：量子纠缠是指两个粒子...             │ │  │
│                      │  │  │ ··········[困惑]························ │ │  │
│                      │  │  └─────────────────────────────────────────┘ │  │
│                      │  │  ┌─────────────────────────────────────────┐ │  │
│                      │  │  │ 审阅者：> "当两个粒子相互作用时..."     │ │  │
│                      │  │  │ — Nielsen & Chuang，§2.2，第96页        │ │  │
│                      │  │  └─────────────────────────────────────────┘ │  │
│                      │  └──────────────────────────────────────────────┘  │
│                      │                                                    │
│                      │  [文字输入框]                    [发送] [分支]      │
└──────────────────────┴────────────────────────────────────────────────────┘
```

### 分支树面板（左侧）

- 以可折叠的缩进图形式渲染完整的回合树
- 每个回合行显示：提问预览（前40字）、分支色点、提交勾选框、悬停时显示时间戳
- 点击任意回合**跳转**至该点：聊天窗口重放从根节点到该回合的完整路径
- 当前活跃回合高亮显示
- 鼠标悬停在任意回合时显示**"+ 新建分支"**按钮
- 分支标签支持内联编辑（双击）

### 聊天窗口（右侧）

展示从根节点到当前回合的线性历史。每个回合渲染为三个堆叠区块：

**用户区块** — 提问文字，右对齐

**AI 助手区块** — 回答文字，左对齐。支持内联标注：
- 选中任意文字 → 弹出标注类型选择器（困惑 / 存疑 / 理解）
- 被标注的文字段以对应颜色高亮；悬停时显示备注
- 已标注片段显示彩色小标签

**审阅者区块** — 参考来源已上传时，自动出现在 AI 助手区块下方：
- 审阅进行中时显示加载动画（在 `message_stop` 后立即触发）
- 若找到相关内容：以引用块格式展示各条引用及来源位置；并列出幻觉标记（回答中未被支撑或被反驳的论断）
- 若未找到相关内容：显示"在参考材料中未找到相关内容"
- 幻觉标记同时在 AI 助手区块的答案文字中以红色高亮标注，与用户标注的颜色区分

**回合提交开关** — 每个回合左上角的小勾选框。取消勾选后，该回合变暗并显示"⊘ 已跳过"标签；树形侧边栏中同步更新。

### 状态控制工具栏

```
 [← 返回]  分支：main ▾  回合 4 / 7  约 3,200 tokens  [导出]  [参考资料 ↑]
```

- **返回** — 跳转至父回合
- **分支选择器** — 下拉菜单列出所有分支
- **回合计数** — 当前路径中的位置
- **Token 估算** — 仅统计已提交回合；超过模型上限 75% 时发出警告
- **导出** — JSON（完整树）或 Markdown（当前路径的可读转录）
- **参考资料** — 打开参考资料管理面板

### 参考资料管理面板

一个侧滑面板：
- 支持拖放或文件选择器上传 PDF / 纯文本文件
- 已上传来源以文件名和字符数列出
- 可随时删除来源；删除不影响已生成的引用记录
- 来源与对话树一同持久化到 localStorage

---

## 数据模型与状态管理

### 客户端状态仓库

```ts
interface ConversationStore {
  // 数据
  rounds:   Map<string, Round>
  branches: Map<string, Branch>
  sources:  Map<string, ReferenceSource>
  // 游标
  activeBranchId: string
  activeRoundId:  string
  // 派生值
  activePath: Round[]       // 根 → 当前，仅包含已提交回合，用于 API
  fullPath:   Round[]       // 根 → 当前，全部回合，用于界面显示
  treeRoot:   TreeRound     // 嵌套结构，用于侧边栏渲染
  // 操作方法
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

### 数据持久化

每次状态变更时将完整仓库序列化到 `localStorage`（防抖 300ms）。挂载时从存储恢复。参考来源内容与对话树一同存储。提供**清除会话**操作，重置回合与分支，但可选择保留参考来源。

---

## Anthropic Claude 接口集成

### 主对话调用

`sendMessage` 从 `activePath`（仅含已提交回合）构建 messages 数组。第 N 回合的标注和引用被序列化后，作为前缀折叠进第 N+1 回合的用户消息，使模型能看到反馈闭环：

```ts
function buildMessages(path: Round[], newQuestion: string): MessageParam[] {
  const messages: MessageParam[] = []

  for (let i = 0; i < path.length; i++) {
    const round = path[i]
    // 上一回合的反馈作为前缀附加到本回合的提问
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

  // 新问题，携带最后一个已完成回合的反馈
  const lastFeedback = path.length > 0 ? serializeFeedback(path[path.length - 1]) : ""
  messages.push({ role: "user", content: lastFeedback + newQuestion })

  return messages
}

function serializeFeedback(round: Round): string {
  if (!round.annotations.length && !round.citations.length) return ""
  const parts: string[] = []
  if (round.annotations.length) {
    parts.push("[用户对上一条回答的标注]")
    for (const a of round.annotations) {
      parts.push(`- "${a.targetText}" → ${a.type}${a.note ? `：${a.note}` : ""}`)
    }
  }
  if (round.citations.length) {
    parts.push("[审阅者引用]")
    for (const c of round.citations) {
      parts.push(`> "${c.passage}" — ${c.location}`)
    }
  }
  return parts.join("\n") + "\n\n"
}
```

回答以流式方式传输，逐步写入回合的 `answer` 字段。

### 审阅者调用

`runReviewer` 是一次独立的非流式 Claude 调用，在 `message_stop` 时自动触发（前提是已上传参考来源）。它同时承担两项任务：定位相关段落和检查幻觉。

```ts
async function runReviewer(round: Round, sources: ReferenceSource[]): Promise<ReviewResult> {
  if (!sources.length) return { status: "skipped", citations: [], hallucinationFlags: [] }

  const sourceBlock = sources
    .map(s => `--- 来源：${s.filename} ---\n${s.content}`)
    .join("\n\n")

  const response = await anthropic.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 1024,
    system: `你是一位引用审阅者，需要完成两项任务：
1. 定位：在参考文献中找出与回答直接相关或为其提供支撑的段落。
2. 幻觉检查：识别回答中未被参考文献支撑、或与参考文献相矛盾的具体论断。

请返回如下格式的 JSON 对象：
{
  "status": "found" | "not_found",
  "citations": [{ "passage": 字符串, "location": 字符串 }],
  "hallucinationFlags": [{ "claim": 字符串, "assessment": "unsupported" | "contradicted", "note": 字符串 }]
}
- 若参考文献中不存在相关内容，将 status 设为 "not_found"。
- citations 和 hallucinationFlags 各自可为空数组。
- 只返回 JSON 对象，不要包含其他文字。`,
    messages: [
      {
        role: "user",
        content: `回答：\n${round.answer}\n\n参考文献：\n${sourceBlock}`,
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

**触发逻辑：** 主对话流接收到 `message_stop` 后，若 `sources.size > 0`，立即自动调用 `runReviewer`，无需任何用户操作。回合的 `reviewStatus` 依次经历：`pending` → `running` → `found` / `not_found` / `skipped`。

### 上下文窗口管理

- Token 估算 = `activePath` 中所有已提交回合序列化后的长度之和
- 超过模型上下文限制 75% 时发出警告（为反馈区块预留空间）
- **向上摘要** — 将选定点以上的所有已提交回合替换为一个摘要回合，保留以下的分支结构

### 提示词缓存

在分叉点（共享前缀的最后一个回合）标记缓存边界：

```ts
const forkIndex = messages.findLastIndex((_, i) => activePath[Math.floor(i/2)]?.branchId === "main")
if (forkIndex >= 0) {
  const msg = messages[forkIndex]
  msg.content = [{ type: "text", text: msg.content as string, cache_control: { type: "ephemeral" } }]
}
```

---

## 技术选型

| 层次 | 选型 | 理由 |
|---|---|---|
| 框架 | React 19（或 Svelte 5） | 组件模型适合分栏布局 |
| 样式 | Tailwind CSS | 实用优先；深色模式实现简单 |
| 状态管理 | Zustand | 树状态变更的样板代码极少 |
| 树形渲染 | `react-arborist` 或自定义 SVG | 需要支持回合交互选择 |
| 文字标注 | 自定义 Selection API 封装 | 对任意文字段高亮并附加元数据 |
| PDF 解析 | `pdfjs-dist` | 在客户端提取上传 PDF 的纯文本 |
| LLM 客户端 | `@anthropic-ai/sdk` | 官方流式传输客户端 |
| 打包工具 | Vite | 快速 HMR，原生 ESM |
| 持久化 | localStorage → IndexedDB | 渐进式升级路径 |

---

## 文件结构

```
rush/
├── src/
│   ├── components/
│   │   ├── BranchTree/
│   │   │   ├── TreePanel.tsx           # 侧边栏容器
│   │   │   ├── TreeRound.tsx           # 单个回合行（含提交开关）
│   │   │   └── BranchLabel.tsx         # 内联可编辑标签
│   │   ├── Chat/
│   │   │   ├── ChatWindow.tsx          # 回合列表
│   │   │   ├── RoundBlock.tsx          # 完整回合（提问 + 回答 + 审阅）
│   │   │   ├── AnnotatableText.tsx     # 支持高亮标注的回答文字
│   │   │   ├── AnnotationChip.tsx      # 内联标注标签
│   │   │   ├── CitationBlock.tsx       # 审阅者引用展示
│   │   │   └── InputBar.tsx            # 发送 + 分支 + 审阅按钮
│   │   ├── References/
│   │   │   ├── ReferencePanel.tsx      # 侧滑管理面板
│   │   │   └── SourceRow.tsx           # 单份参考来源行
│   │   └── Toolbar/
│   │       └── StateToolbar.tsx        # 返回 / 分支选择器 / token 计数 / 导出
│   ├── store/
│   │   ├── conversationStore.ts        # Zustand 仓库
│   │   └── persistence.ts             # localStorage 适配器
│   ├── lib/
│   │   ├── anthropic.ts               # API 客户端、流式处理、审阅者调用
│   │   ├── messageBuilder.ts          # buildMessages + serializeFeedback
│   │   ├── treeUtils.ts               # 路径遍历、子树操作
│   │   ├── pdfParser.ts               # pdfjs-dist 封装
│   │   └── tokenEstimator.ts          # 粗略 token 计数器
│   ├── App.tsx
│   └── main.tsx
├── public/
├── index.html
├── package.json
├── vite.config.ts
└── PROJECT_CN.md
```

---

## 用户使用流程

### 流程一 — 开始一段对话

1. 用户打开应用 → 空白聊天，单个根回合，无分支
2. 用户输入问题 → 触发 `sendMessage()` → Claude 流式返回回答 → 回合提交
3. 继续对话；回合在 `main` 分支上线性链式增长

### 流程二 — 标注 AI 回答

1. 用户选中 AI 回答中的一段文字 → 弹出类型选择器
2. 用户选择"困惑" → 标注保存到该回合
3. 该文字段变为橙色高亮；悬停时显示备注
4. 下次 `sendMessage` 时，`serializeFeedback` 将标注作为前缀附加到用户消息中

### 流程三 — 自动审阅参考材料

1. 用户打开参考资料面板 → 上传 PDF → `pdfParser` 提取文本 → `ReferenceSource` 保存
2. 每次 AI 回答完成后，`runReviewer` 在 `message_stop` 时自动触发
3. 审阅者区块显示加载动画
4. 完成后：
   - 若找到相关内容：引用以引用块格式展示，附来源位置；幻觉标记列于引用之后，并在答案文字中以红色高亮标注
   - 若未找到相关内容：区块显示"在参考材料中未找到相关内容"；`citations` 和 `hallucinationFlags` 均记录为空数组

### 流程四 — 选择性提交回合

1. 用户取消某个回合的提交勾选 → 回合变暗，树中显示"⊘ 已跳过"
2. 工具栏 token 估算立即更新
3. 下次发送时，已跳过的回合不出现在 messages 数组中；已提交回合保持原始顺序

### 流程五 — 从历史回合创建分支

1. 用户右键点击某个历史回合 → **"从此处分支"**
2. `branchFrom(roundId)` 创建新分支；树形侧边栏更新
3. 活跃上下文切换到新分支的空末尾
4. 用户发送问题 → Claude 接收到分叉点之前的历史 + 新问题

### 流程六 — 在分支间切换

1. 用户点击树形侧边栏中的任意回合
2. `navigateTo(roundId)` 重新计算 `activePath` → 聊天窗口重新渲染；不触发 API 调用

### 流程七 — 导出

1. 用户点击导出 → 选择 JSON（完整树）或 Markdown（当前路径的可读转录）
2. Markdown 格式在每条回答下方内联展示标注和引用

---

## 第一版不包含的功能

- 实时多人协作 / 协同分支
- 服务端会话存储
- 分支合并
- 移动端布局
- 每个分支单独设置系统提示词
- 向量嵌入语义搜索（第一版审阅者使用全文检索）

---

## 待解决的问题

1. 分支创建应该是**显式的**（点击按钮）还是**隐式的**（编辑历史提问时自动派生分支）？
2. 删除的回合应该如何处理——软删除（隐藏但可恢复）还是硬删除（立即裁剪）？
3. 审阅者的自动触发延迟（3 秒）是否应由用户自行配置？
