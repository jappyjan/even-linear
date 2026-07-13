// Read-only spike: verify the navigation queries (custom views, projects,
// favorites) against the production schema before trusting the glasses UI.
// CustomView.issues in particular is resolved server-side and is the one
// field most likely to drift — the app falls back to filterData if it does.
//
// Usage:
//   LINEAR_API_KEY=lin_api_... npm run spike:views -- --views
//   LINEAR_API_KEY=lin_api_... npm run spike:views -- --view-issues <viewId>
//   LINEAR_API_KEY=lin_api_... npm run spike:views -- --projects
//   LINEAR_API_KEY=lin_api_... npm run spike:views -- --project-issues <projectId>
//   LINEAR_API_KEY=lin_api_... npm run spike:views -- --favorites

/* eslint-disable no-console */

// Module scope — keeps top-level names from clashing with linear-mutations.ts.
export {}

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

const ISSUE_FIELDS = 'id identifier title updatedAt state { name type } team { key }'

async function main(): Promise<void> {
  if (process.argv.includes('--views')) {
    const data = await gql<{ customViews: { nodes: Array<Record<string, unknown>> } }>(
      `query { customViews(first: 50) { nodes { id name icon color updatedAt } } }`,
    )
    console.log(JSON.stringify(data.customViews.nodes, null, 2))
    return
  }

  const viewId = arg('--view-issues')
  if (viewId) {
    try {
      const data = await gql<{ customView: { issues: { nodes: unknown[] } } }>(
        `query($id: String!) { customView(id: $id) { id name issues(first: 30) { nodes { ${ISSUE_FIELDS} } } } }`,
        { id: viewId },
      )
      console.log('customView.issues OK — primary path works')
      console.log(JSON.stringify(data.customView.issues.nodes, null, 2))
    } catch (err) {
      console.warn('customView.issues FAILED — app will use the filterData fallback:', err)
      const view = await gql<{ customView: { filterData: unknown } }>(
        `query($id: String!) { customView(id: $id) { id filterData } }`,
        { id: viewId },
      )
      console.log('filterData:', JSON.stringify(view.customView.filterData, null, 2))
      const issues = await gql<{ issues: { nodes: unknown[] } }>(
        `query($filter: IssueFilter) { issues(first: 30, orderBy: updatedAt, filter: $filter) { nodes { ${ISSUE_FIELDS} } } }`,
        { filter: view.customView.filterData },
      )
      console.log(JSON.stringify(issues.issues.nodes, null, 2))
    }
    return
  }

  if (process.argv.includes('--projects')) {
    const data = await gql<{ projects: { nodes: Array<Record<string, unknown>> } }>(
      `query { projects(first: 50) { nodes { id name state updatedAt } } }`,
    )
    console.log(JSON.stringify(data.projects.nodes, null, 2))
    return
  }

  const projectId = arg('--project-issues')
  if (projectId) {
    const data = await gql<{ project: { issues: { nodes: unknown[] } } }>(
      `query($id: String!, $filter: IssueFilter) { project(id: $id) { id name issues(first: 30, orderBy: updatedAt, filter: $filter) { nodes { ${ISSUE_FIELDS} } } } }`,
      { id: projectId, filter: { state: { type: { nin: ['completed', 'canceled'] } } } },
    )
    console.log(JSON.stringify(data.project.issues.nodes, null, 2))
    return
  }

  if (process.argv.includes('--favorites')) {
    const data = await gql<{ favorites: { nodes: Array<Record<string, unknown>> } }>(
      `query { favorites(first: 100) { nodes { id type customView { id name } project { id name } } } }`,
    )
    console.log(JSON.stringify(data.favorites.nodes, null, 2))
    return
  }

  console.log('Pass one of: --views | --view-issues <id> | --projects | --project-issues <id> | --favorites')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
