// M0 spike: verify the [Internal] Linear agent-session mutations work with a
// personal API key BEFORE trusting the interactive features.
//
// Usage:
//   LINEAR_API_KEY=lin_api_... npm run spike -- --session <agent-session-id>
//   LINEAR_API_KEY=lin_api_... npm run spike -- --list          (find sessions)
//   LINEAR_API_KEY=lin_api_... npm run spike -- --session <id> --send "hello"
//   LINEAR_API_KEY=lin_api_... npm run spike -- --session <id> --comment "hi"
//   LINEAR_API_KEY=lin_api_... npm run spike -- --delegate <appUserId> --issue <issueId>
//   LINEAR_API_KEY=lin_api_... npm run spike -- --agents        (list agent users)
//
// Run against a THROWAWAY test team/issue, never real work tickets.
// After each write, check the Linear web UI: did the message land in the
// agent-session thread, and did the agent react?

/* eslint-disable no-console */

const API_KEY = process.env.LINEAR_API_KEY
if (!API_KEY) {
  console.error('Set LINEAR_API_KEY')
  process.exit(1)
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: API_KEY! },
    body: JSON.stringify({ query, variables }),
  })
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string; extensions?: { code?: string } }> }
  if (body.errors?.length) {
    throw new Error(`${body.errors[0].extensions?.code ?? 'ERROR'}: ${body.errors[0].message}`)
  }
  if (!body.data) throw new Error(`HTTP ${res.status}, no data`)
  return body.data
}

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const has = (flag: string) => process.argv.includes(flag)

async function main(): Promise<void> {
  const viewer = await gql<{ viewer: { id: string; name: string } }>(`query { viewer { id name } }`)
  console.log(`Authenticated as: ${viewer.viewer.name}\n`)

  if (has('--list')) {
    const data = await gql<{
      agentSessions: { nodes: Array<{ id: string; status: string; summary: string | null; appUser: { name: string }; issue: { identifier: string } | null; comment: { id: string } | null }> }
    }>(`query { agentSessions(first: 20, orderBy: updatedAt) { nodes {
        id status summary appUser { name } issue { identifier } comment { id } } } }`)
    for (const s of data.agentSessions.nodes) {
      console.log(`${s.id}  [${s.status}]  ${s.issue?.identifier ?? '-'}  ${s.appUser.name}  root-comment=${s.comment?.id ?? '-'}`)
      if (s.summary) console.log(`    ${s.summary}`)
    }
    return
  }

  if (has('--agents')) {
    const data = await gql<{ users: { nodes: Array<{ id: string; name: string; displayName: string; app: boolean }> } }>(
      `query { users(includeDisabled: false) { nodes { id name displayName app } } }`,
    )
    for (const u of data.users.nodes.filter(u => u.app)) {
      console.log(`${u.id}  ${u.displayName || u.name}`)
    }
    return
  }

  const delegateTo = arg('--delegate')
  if (delegateTo) {
    const issueId = arg('--issue')
    if (!issueId) throw new Error('--delegate needs --issue <issueId or LIN-123>')
    console.log('TEST agentSessionCreate ([Internal], user-side delegate)…')
    try {
      const data = await gql<{ agentSessionCreate: { success: boolean; agentSession: { id: string; url: string | null } | null } }>(
        `mutation($input: AgentSessionCreateInput!) {
           agentSessionCreate(input: $input) { success agentSession { id url } } }`,
        { input: { appUserId: delegateTo, issueId } },
      )
      console.log('  RESULT:', JSON.stringify(data))
      console.log('  → Check Linear UI: did a new session appear and did the agent start?')
    } catch (err) {
      console.log('  REJECTED:', (err as Error).message)
      console.log('  → Delegation from the glasses will not be available; use @mention from the Linear app.')
    }
    return
  }

  const sessionId = arg('--session')
  if (!sessionId) {
    console.log('Nothing to do. Use --list, --agents, --session <id> [--send|--comment <text>], or --delegate.')
    return
  }

  const session = await gql<{
    agentSession: {
      id: string
      status: string
      appUser: { name: string }
      issue: { id: string; identifier: string } | null
      comment: { id: string } | null
      activities: { nodes: Array<{ id: string; createdAt: string; content: { __typename: string; body?: string; action?: string } }> }
    }
  }>(
    `query($id: String!) { agentSession(id: $id) {
       id status appUser { name } issue { id identifier } comment { id }
       activities(first: 50) { nodes { id createdAt content { __typename
         ... on AgentActivityPromptContent { body }
         ... on AgentActivityResponseContent { body }
         ... on AgentActivityElicitationContent { body }
         ... on AgentActivityErrorContent { body }
         ... on AgentActivityActionContent { action }
       } } } } }`,
    { id: sessionId },
  )
  const s = session.agentSession
  console.log(`Session ${s.id} [${s.status}] agent=${s.appUser.name} issue=${s.issue?.identifier} root-comment=${s.comment?.id}`)
  console.log(`Thread (${s.activities.nodes.length} activities):`)
  for (const a of s.activities.nodes) {
    const body = (a.content.body ?? a.content.action ?? '').replace(/\s+/g, ' ').slice(0, 90)
    console.log(`  ${a.createdAt}  ${a.content.__typename.replace('AgentActivity', '').replace('Content', '')}: ${body}`)
  }

  const sendText = arg('--send')
  if (sendText) {
    console.log('\nTEST 1: agentActivityCreatePrompt ([Internal], the Linear-UI prompt path)…')
    try {
      const data = await gql<{ agentActivityCreatePrompt: { success: boolean; agentActivity: { id: string } | null } }>(
        `mutation($input: AgentActivityCreatePromptInput!) {
           agentActivityCreatePrompt(input: $input) { success agentActivity { id } } }`,
        { input: { agentSessionId: sessionId, content: { type: 'prompt', body: sendText } } },
      )
      console.log('  RESULT:', JSON.stringify(data))
      console.log('  → PRIMARY PATH WORKS. Check the Linear UI thread + whether the agent responds.')
    } catch (err) {
      console.log('  REJECTED:', (err as Error).message)
      console.log('  → App will fall back to threaded comments (test with --comment).')
    }
  }

  const commentText = arg('--comment')
  if (commentText) {
    if (!s.issue || !s.comment) throw new Error('Session has no issue/root comment — fallback impossible here')
    console.log('\nTEST 2: threaded commentCreate under the session root comment…')
    const data = await gql<{ commentCreate: { success: boolean; comment: { id: string } | null } }>(
      `mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { id } } }`,
      { input: { issueId: s.issue.id, parentId: s.comment.id, body: commentText } },
    )
    console.log('  RESULT:', JSON.stringify(data))
    console.log('  → Check Linear UI: does the reply appear INSIDE the agent thread, and does a')
    console.log('    prompt activity show up (re-run without --comment to re-dump the thread)?')
  }

  if (has('--stop')) {
    console.log('\nTEST 3: stop signal via agentActivityCreatePrompt…')
    try {
      const data = await gql<{ agentActivityCreatePrompt: { success: boolean } }>(
        `mutation($input: AgentActivityCreatePromptInput!) {
           agentActivityCreatePrompt(input: $input) { success } }`,
        { input: { agentSessionId: sessionId, content: { type: 'prompt', body: 'Stop.' }, signal: 'stop' } },
      )
      console.log('  RESULT:', JSON.stringify(data))
    } catch (err) {
      console.log('  REJECTED:', (err as Error).message)
    }
  }
}

main().catch(err => {
  console.error('SPIKE FAILED:', err)
  process.exit(1)
})
