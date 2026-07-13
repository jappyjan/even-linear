// In-memory entity cache. Deliberately disposable: background snapshots save
// only navigation + drafts; everything here is refetched via updatedAt
// cursors after a WebView migration.

import type {
  AgentActivity,
  AgentSessionSummary,
  FavoriteRefs,
  IssueDetail,
  IssueSummary,
  ProjectSummary,
  UserRef,
  ViewSummary,
  WorkflowState,
} from '../linear/types'

export interface ThreadCache {
  session: AgentSessionSummary
  /** Non-ephemeral activities ordered by createdAt, upserted by id. */
  activities: AgentActivity[]
  /** Max updatedAt seen — the incremental polling cursor. */
  cursor: string
}

export interface PendingSend {
  sessionId: string
  issueId: string
  rootCommentId: string | null
  body: string
  attempts: number
  lastError?: string
}

interface AppState {
  issues: IssueSummary[]
  issuesFetchedAt: number
  issueDetails: Map<string, IssueDetail>
  threads: Map<string, ThreadCache>
  allSessions: AgentSessionSummary[]
  awaitingSessions: AgentSessionSummary[]
  customViews: ViewSummary[]
  projects: ProjectSummary[]
  favorites: FavoriteRefs
  viewIssues: Map<string, IssueSummary[]>
  projectIssues: Map<string, IssueSummary[]>
  agentUsers: UserRef[]
  teamStates: Map<string, WorkflowState[]>
  pendingSends: PendingSend[]
  viewerName: string
}

export const state: AppState = {
  issues: [],
  issuesFetchedAt: 0,
  issueDetails: new Map(),
  threads: new Map(),
  allSessions: [],
  awaitingSessions: [],
  customViews: [],
  projects: [],
  favorites: { viewIds: new Set(), projectIds: new Set() },
  viewIssues: new Map(),
  projectIssues: new Map(),
  agentUsers: [],
  teamStates: new Map(),
  pendingSends: [],
  viewerName: '',
}

/** Merge freshly polled activities into a thread cache. Returns true when something changed. */
export function upsertActivities(cache: ThreadCache, incoming: AgentActivity[]): boolean {
  let changed = false
  for (const a of incoming) {
    if (a.updatedAt > cache.cursor) cache.cursor = a.updatedAt
    if (a.ephemeral) continue
    const idx = cache.activities.findIndex(x => x.id === a.id)
    if (idx >= 0) {
      // updatedAt ordering re-delivers edited activities — replace, never append.
      if (cache.activities[idx].updatedAt !== a.updatedAt) {
        cache.activities[idx] = a
        changed = true
      }
    } else {
      cache.activities.push(a)
      changed = true
    }
  }
  if (changed) {
    cache.activities.sort((x, y) => x.createdAt.localeCompare(y.createdAt))
  }
  return changed
}

export function getOrCreateThread(session: AgentSessionSummary): ThreadCache {
  let t = state.threads.get(session.id)
  if (!t) {
    t = { session, activities: [], cursor: '1970-01-01T00:00:00.000Z' }
    state.threads.set(session.id, t)
  } else {
    t.session = session
  }
  return t
}
