export type BlockStatus = 'none' | 'green' | 'yellow' | 'red'

export interface ResponseBlock {
  id: string
  content: string
  status: BlockStatus
  originalStatus?: BlockStatus  // status at commit; set once, never updated — used to detect merge re-annotation
}

export interface Round {
  id: string
  parentId: string | null
  branchId: string
  question: string
  answer: string
  blocks: ResponseBlock[] | null  // null during streaming; parsed array once stream ends
  included: boolean
  committed: boolean
  timestamp: number
  mergeSourceIds: string[]  // branch tips whose context is folded into this round's position
  reAnnotatable?: boolean   // true when an empty merge targeted this round, unlocking re-annotation
  verifiedQuestions?: string[]  // questions from empty-merge branches (source deleted, question preserved for AI)
}

export interface Branch {
  id: string
  label: string
  rootRoundId: string | null
  color: string
  createdAt: number
}

export interface TreeNode extends Round {
  children: TreeNode[]
}
