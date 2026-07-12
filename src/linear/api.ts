// Typed wrappers over the GraphQL documents.

import { gql } from './gql'
import * as Q from './queries'
import type {
  AgentActivity,
  AgentSessionSummary,
  FavoriteRefs,
  IssueDetail,
  IssueSummary,
  PageInfo,
  ProjectSummary,
  UserRef,
  ViewSummary,
  WorkflowState,
} from './types'

export async function fetchViewer(): Promise<{ id: string; name: string }> {
  const data = await gql<{ viewer: { id: string; name: string } }>(Q.VIEWER)
  return data.viewer
}

export async function fetchMyIssues(teamId: string): Promise<IssueSummary[]> {
  const filter: Record<string, unknown> = {
    assignee: { isMe: { eq: true } },
    state: { type: { nin: ['completed', 'canceled'] } },
  }
  if (teamId) filter.team = { id: { eq: teamId } }
  const data = await gql<{ issues: { nodes: IssueSummary[] } }>(Q.MY_ISSUES, { filter })
  return data.issues.nodes
}

export async function fetchCustomViews(): Promise<ViewSummary[]> {
  const data = await gql<{ customViews: { nodes: ViewSummary[] } }>(Q.CUSTOM_VIEWS)
  return [...data.customViews.nodes].sort((a, b) => a.name.localeCompare(b.name))
}

// CustomView.issues resolves the view's filter server-side but isn't part of
// the frozen public contract everywhere; once it fails we switch to the
// filterData fallback for the rest of the run.
let viewIssuesFieldBroken = false

export async function fetchViewIssues(viewId: string): Promise<IssueSummary[]> {
  if (!viewIssuesFieldBroken) {
    try {
      const data = await gql<{ customView: { issues: { nodes: IssueSummary[] } } }>(
        Q.CUSTOM_VIEW_ISSUES,
        { id: viewId },
      )
      return data.customView.issues.nodes
    } catch (err) {
      console.warn('customView.issues failed, falling back to filterData:', err)
      viewIssuesFieldBroken = true
    }
  }
  const view = await gql<{ customView: { filterData: Record<string, unknown> } }>(
    Q.CUSTOM_VIEW_FILTER,
    { id: viewId },
  )
  const data = await gql<{ issues: { nodes: IssueSummary[] } }>(Q.MY_ISSUES, {
    filter: view.customView.filterData,
  })
  return data.issues.nodes
}

export async function fetchProjects(): Promise<ProjectSummary[]> {
  const data = await gql<{ projects: { nodes: ProjectSummary[] } }>(Q.PROJECTS)
  return data.projects.nodes
    .filter(p => p.state !== 'completed' && p.state !== 'canceled')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function fetchProjectIssues(projectId: string): Promise<IssueSummary[]> {
  const data = await gql<{ project: { issues: { nodes: IssueSummary[] } } }>(Q.PROJECT_ISSUES, {
    id: projectId,
    filter: { state: { type: { nin: ['completed', 'canceled'] } } },
  })
  return data.project.issues.nodes
}

export async function fetchFavorites(): Promise<FavoriteRefs> {
  const data = await gql<{
    favorites: { nodes: Array<{ customView: { id: string } | null; project: { id: string } | null }> }
  }>(Q.FAVORITES)
  const refs: FavoriteRefs = { viewIds: new Set(), projectIds: new Set() }
  for (const f of data.favorites.nodes) {
    if (f.customView) refs.viewIds.add(f.customView.id)
    if (f.project) refs.projectIds.add(f.project.id)
  }
  return refs
}

export async function fetchIssueDetail(id: string): Promise<IssueDetail> {
  const data = await gql<{ issue: IssueDetail }>(Q.ISSUE_DETAIL, { id })
  return data.issue
}

export interface SessionWithActivities extends AgentSessionSummary {
  activities: { nodes: AgentActivity[]; pageInfo: PageInfo }
}

export async function fetchSession(id: string, after?: string): Promise<SessionWithActivities> {
  const data = await gql<{ agentSession: SessionWithActivities }>(Q.SESSION_WITH_ACTIVITIES, {
    id,
    after: after ?? null,
  })
  return data.agentSession
}

export async function fetchSessionActivitiesSince(
  sessionId: string,
  sinceIso: string,
): Promise<AgentActivity[]> {
  const data = await gql<{ agentActivities: { nodes: AgentActivity[] } }>(
    Q.SESSION_ACTIVITIES_SINCE,
    { sessionId, since: sinceIso },
  )
  return data.agentActivities.nodes
}

export async function fetchSessionStatus(
  id: string,
): Promise<{ id: string; status: AgentSessionSummary['status']; summary: string | null; updatedAt: string }> {
  const data = await gql<{ agentSession: { id: string; status: AgentSessionSummary['status']; summary: string | null; updatedAt: string } }>(
    Q.SESSION_STATUS,
    { id },
  )
  return data.agentSession
}

export async function fetchAllSessions(): Promise<AgentSessionSummary[]> {
  const data = await gql<{ agentSessions: { nodes: AgentSessionSummary[] } }>(Q.ALL_SESSIONS)
  return data.agentSessions.nodes
}

export async function fetchTeamStates(teamId: string): Promise<WorkflowState[]> {
  const data = await gql<{ team: { states: { nodes: WorkflowState[] } } }>(Q.TEAM_STATES, { teamId })
  return [...data.team.states.nodes].sort((a, b) => a.position - b.position)
}

export async function fetchAgentUsers(): Promise<UserRef[]> {
  const data = await gql<{ users: { nodes: Array<UserRef & { app: boolean }> } }>(Q.AGENT_USERS)
  return data.users.nodes.filter(u => u.app)
}

export async function fetchTeams(): Promise<Array<{ id: string; key: string; name: string }>> {
  const data = await gql<{ teams: { nodes: Array<{ id: string; key: string; name: string }> } }>(Q.TEAMS)
  return data.teams.nodes
}

export async function createComment(input: {
  issueId: string
  body: string
  parentId?: string
}): Promise<string> {
  const data = await gql<{ commentCreate: { success: boolean; comment: { id: string } | null } }>(
    Q.COMMENT_CREATE,
    { input },
  )
  if (!data.commentCreate.success || !data.commentCreate.comment) {
    throw new Error('commentCreate did not succeed')
  }
  return data.commentCreate.comment.id
}

export async function updateIssueState(issueId: string, stateId: string): Promise<void> {
  const data = await gql<{ issueUpdate: { success: boolean } }>(Q.ISSUE_UPDATE_STATE, {
    id: issueId,
    stateId,
  })
  if (!data.issueUpdate.success) throw new Error('issueUpdate did not succeed')
}
