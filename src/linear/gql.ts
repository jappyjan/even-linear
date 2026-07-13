// Minimal GraphQL-over-fetch client for api.linear.app.
// Hand-rolled instead of @linear/sdk: the user-side agent-session mutations
// are [Internal] (not generated into the SDK), the app only needs ~10
// documents, and the WebView bundle stays small.

export class LinearError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
    readonly ratelimited: boolean,
  ) {
    super(message)
    this.name = 'LinearError'
  }
}

export interface RateInfo {
  /** requests remaining in the current window, if the server reported it */
  requestsRemaining: number | null
  lastRatelimitedAt: number | null
}

const rate: RateInfo = { requestsRemaining: null, lastRatelimitedAt: null }

export function getRateInfo(): RateInfo {
  return rate
}

let apiKey = ''

export function setLinearApiKey(key: string): void {
  apiKey = key.trim()
}

// Dev/simulator convenience (matches ?linearKey= in main.ts): ?gqlUrl=...
// points the client at a mock GraphQL server. Dev builds only.
let endpoint = 'https://api.linear.app/graphql'
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const override = new URLSearchParams(window.location.search).get('gqlUrl')
  if (override) endpoint = override
}

export async function gql<T>(document: string, variables?: Record<string, unknown>): Promise<T> {
  if (!apiKey) throw new LinearError('Linear API key not configured', 'NO_KEY', false)

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Personal API keys are sent bare — no "Bearer" prefix.
      Authorization: apiKey,
    },
    body: JSON.stringify({ query: document, variables: variables ?? {} }),
  })

  const remaining = res.headers.get('x-ratelimit-requests-remaining')
  if (remaining !== null) rate.requestsRemaining = Number(remaining)

  let body: { data?: T; errors?: Array<{ message: string; extensions?: { code?: string } }> }
  try {
    body = await res.json()
  } catch {
    throw new LinearError(`Linear returned HTTP ${res.status} with a non-JSON body`, undefined, false)
  }

  if (body.errors && body.errors.length > 0) {
    const first = body.errors[0]
    const code = first.extensions?.code
    const ratelimited = code === 'RATELIMITED'
    if (ratelimited) rate.lastRatelimitedAt = Date.now()
    throw new LinearError(first.message, code, ratelimited)
  }
  if (!res.ok) {
    throw new LinearError(`Linear returned HTTP ${res.status}`, undefined, res.status === 429)
  }
  if (body.data === undefined) {
    throw new LinearError('Linear returned no data', undefined, false)
  }
  return body.data
}
