// All GraphQL documents in one place. Field names verified against the
// production schema (introspection, July 2026). Mutations marked [Internal]
// exist on the prod schema but are not part of Linear's public API contract —
// promptWrite.ts wraps them with fallbacks.

export const VIEWER = /* GraphQL */ `
  query Viewer {
    viewer { id name }
  }
`

const ACTIVITY_FIELDS = /* GraphQL */ `
  id
  createdAt
  updatedAt
  ephemeral
  signal
  user { id name displayName }
  content {
    __typename
    ... on AgentActivityPromptContent { body type }
    ... on AgentActivityThoughtContent { body type }
    ... on AgentActivityActionContent { action parameter result type }
    ... on AgentActivityElicitationContent { body type }
    ... on AgentActivityResponseContent { body type }
    ... on AgentActivityErrorContent { body type }
  }
`

const SESSION_FIELDS = /* GraphQL */ `
  id
  status
  summary
  updatedAt
  appUser { id name displayName }
  issue { id identifier title }
  comment { id }
`

const ISSUE_SUMMARY_FIELDS = /* GraphQL */ `
  id identifier title updatedAt
  state { id name type }
  team { id key }
`

export const MY_ISSUES = /* GraphQL */ `
  query MyIssues($filter: IssueFilter) {
    issues(first: 30, orderBy: updatedAt, filter: $filter) {
      nodes { ${ISSUE_SUMMARY_FIELDS} }
    }
  }
`

export const CUSTOM_VIEWS = /* GraphQL */ `
  query CustomViews {
    customViews(first: 50) {
      nodes { id name icon color updatedAt }
    }
  }
`

/**
 * Primary path for view issues. CustomView.issues resolves the view's stored
 * filter server-side. If this field is ever rejected (schema drift / plan
 * gating), api.ts falls back to CUSTOM_VIEW_FILTER + MY_ISSUES with the
 * view's raw filterData.
 */
export const CUSTOM_VIEW_ISSUES = /* GraphQL */ `
  query CustomViewIssues($id: String!) {
    customView(id: $id) {
      id
      issues(first: 30) {
        nodes { ${ISSUE_SUMMARY_FIELDS} }
      }
    }
  }
`

/** Fallback: a view's raw filter, IssueFilter-compatible JSON. */
export const CUSTOM_VIEW_FILTER = /* GraphQL */ `
  query CustomViewFilter($id: String!) {
    customView(id: $id) { id filterData }
  }
`

export const PROJECTS = /* GraphQL */ `
  query Projects {
    projects(first: 50) {
      nodes { id name state updatedAt }
    }
  }
`

export const PROJECT_ISSUES = /* GraphQL */ `
  query ProjectIssues($id: String!, $filter: IssueFilter) {
    project(id: $id) {
      id
      issues(first: 30, orderBy: updatedAt, filter: $filter) {
        nodes { ${ISSUE_SUMMARY_FIELDS} }
      }
    }
  }
`

export const FAVORITES = /* GraphQL */ `
  query Favorites {
    favorites(first: 100) {
      nodes {
        id
        type
        customView { id }
        project { id }
      }
    }
  }
`

export const ISSUE_DETAIL = /* GraphQL */ `
  query IssueDetail($id: String!) {
    issue(id: $id) {
      id identifier title description updatedAt
      state { id name type }
      team { id key }
      assignee { id name displayName }
      comments(first: 50) {
        nodes {
          id body createdAt
          user { id name displayName }
          botActor { name }
          parent { id }
          agentSession { ${SESSION_FIELDS} }
        }
      }
    }
  }
`

export const SESSION_WITH_ACTIVITIES = /* GraphQL */ `
  query SessionWithActivities($id: String!, $after: String) {
    agentSession(id: $id) {
      ${SESSION_FIELDS}
      activities(first: 50, after: $after) {
        nodes { ${ACTIVITY_FIELDS} }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
`

export const SESSION_ACTIVITIES_SINCE = /* GraphQL */ `
  query SessionActivitiesSince($sessionId: ID!, $since: DateTimeOrDuration!) {
    agentActivities(
      first: 50
      orderBy: updatedAt
      filter: { agentSessionId: { eq: $sessionId }, updatedAt: { gt: $since } }
    ) {
      nodes { ${ACTIVITY_FIELDS} }
    }
  }
`

export const SESSION_STATUS = /* GraphQL */ `
  query SessionStatus($id: String!) {
    agentSession(id: $id) { id status summary updatedAt }
  }
`

export const ALL_SESSIONS = /* GraphQL */ `
  query AllSessions {
    agentSessions(first: 50, orderBy: updatedAt) {
      nodes { ${SESSION_FIELDS} }
    }
  }
`

export const TEAM_STATES = /* GraphQL */ `
  query TeamStates($teamId: String!) {
    team(id: $teamId) {
      states { nodes { id name type position } }
    }
  }
`

export const AGENT_USERS = /* GraphQL */ `
  query AgentUsers {
    users(includeDisabled: false) {
      nodes { id name displayName app }
    }
  }
`

export const TEAMS = /* GraphQL */ `
  query Teams {
    teams(first: 50) { nodes { id key name } }
  }
`

// ─── Mutations ──────────────────────────────────────────────────────────────

/** Public. */
export const COMMENT_CREATE = /* GraphQL */ `
  mutation CommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) {
      success
      comment { id }
    }
  }
`

/** Public. */
export const ISSUE_UPDATE_STATE = /* GraphQL */ `
  mutation IssueUpdateState($id: String!, $stateId: String!) {
    issueUpdate(id: $id, input: { stateId: $stateId }) {
      success
      issue { id state { id name type } }
    }
  }
`

/**
 * [Internal] on the prod schema — "Creates a prompt agent activity from
 * Linear user input". This is what Linear's own UI issues when you type into
 * an agent session. Verified present via introspection; not covered by the
 * public API contract, so promptWrite.ts falls back to threaded comments if
 * it's rejected.
 */
export const AGENT_ACTIVITY_CREATE_PROMPT = /* GraphQL */ `
  mutation AgentActivityCreatePrompt($input: AgentActivityCreatePromptInput!) {
    agentActivityCreatePrompt(input: $input) {
      success
      agentActivity { id }
    }
  }
`

/**
 * [Internal] on the prod schema — "Creates a new agent session on behalf of
 * the current user" (delegate an issue to an agent). Same caveat as above.
 */
export const AGENT_SESSION_CREATE = /* GraphQL */ `
  mutation AgentSessionCreate($input: AgentSessionCreateInput!) {
    agentSessionCreate(input: $input) {
      success
      agentSession { id }
    }
  }
`
