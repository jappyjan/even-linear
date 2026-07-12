// Hand-written result types for the query documents in queries.ts.

export type AgentSessionStatus =
  | 'pending'
  | 'active'
  | 'awaitingInput'
  | 'complete'
  | 'error'
  | 'stale'

export type AgentActivityType =
  | 'prompt'
  | 'thought'
  | 'action'
  | 'elicitation'
  | 'response'
  | 'error'

export interface UserRef {
  id: string
  name: string
  displayName?: string | null
}

export interface WorkflowState {
  id: string
  name: string
  type: string
  position: number
}

export interface IssueSummary {
  id: string
  identifier: string
  title: string
  updatedAt: string
  state: { id: string; name: string; type: string }
  team: { id: string; key: string }
}

export interface ViewSummary {
  id: string
  name: string
  icon: string | null
  color: string | null
  updatedAt: string
}

export interface ProjectSummary {
  id: string
  name: string
  state: string
  updatedAt: string
}

/** Starred views/projects from the `favorites` query, for sidebar-style ordering. */
export interface FavoriteRefs {
  viewIds: Set<string>
  projectIds: Set<string>
}

export interface AgentSessionSummary {
  id: string
  status: AgentSessionStatus
  summary: string | null
  updatedAt: string
  appUser: UserRef
  issue: { id: string; identifier: string; title: string } | null
  comment: { id: string } | null
}

export interface ActivityContent {
  __typename:
    | 'AgentActivityPromptContent'
    | 'AgentActivityThoughtContent'
    | 'AgentActivityActionContent'
    | 'AgentActivityElicitationContent'
    | 'AgentActivityResponseContent'
    | 'AgentActivityErrorContent'
  type?: AgentActivityType
  body?: string
  action?: string
  parameter?: string
  result?: string
}

export interface AgentActivity {
  id: string
  createdAt: string
  updatedAt: string
  ephemeral: boolean
  signal: string | null
  user: UserRef | null
  content: ActivityContent
}

export interface CommentNode {
  id: string
  body: string
  createdAt: string
  user: UserRef | null
  botActor: { name: string } | null
  parent: { id: string } | null
  agentSession: AgentSessionSummary | null
}

export interface IssueDetail {
  id: string
  identifier: string
  title: string
  description: string | null
  updatedAt: string
  state: { id: string; name: string; type: string }
  team: { id: string; key: string }
  assignee: UserRef | null
  comments: { nodes: CommentNode[] }
}

export interface PageInfo {
  hasNextPage: boolean
  endCursor: string | null
}
