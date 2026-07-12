// Typed wrappers over the GraphQL documents.

import { gql } from './gql'
import * as Q from './queries'
import type {
  AgentActivity,
  AgentSessionSummary,
  IssueDetail,
  IssueSummary,
  PageInfo,
  UserRef,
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
