// The write path into agent sessions — the single riskiest integration point.
//
// Strategy (see spikes/linear-mutations.ts for the verification script):
//   1. agentActivityCreatePrompt — the mutation Linear's own UI uses. It is
//      tagged [Internal] on the prod schema, so a personal API key MAY be
//      rejected. If it works, this is the correct path: the prompt lands in
//      the session thread and the agent's "prompted" webhook fires.
//   2. Threaded commentCreate under the session's root comment — sessions are
//      anchored to a comment thread, and user replies in that thread surface
//      to the agent in Linear's UI model.
//   3. (Delegation only) commentCreate mentioning the agent is the last-resort
//      way to summon an agent — not automated here; surfaced as an error so
//      the UI can tell the user.
//
// The chosen strategy is remembered per app run: after the first success we
// stop trying the internal mutation if it was rejected once.

import { gql, LinearError } from './gql'
import * as Q from './queries'
import { createComment } from './api'

export type PromptStrategy = 'agentActivityCreatePrompt' | 'threadedComment'

let knownStrategy: PromptStrategy | null = null

export function getKnownStrategy(): PromptStrategy | null {
  return knownStrategy
}

export interface PromptTarget {
  sessionId: string
  /** Issue the session lives on — needed for the comment fallback. */
  issueId: string
  /** Root comment anchoring the session — needed for the comment fallback. */
  rootCommentId: string | null
}

async function tryCreatePrompt(sessionId: string, body: string, signal?: 'stop'): Promise<void> {
  const input: Record<string, unknown> = {
    agentSessionId: sessionId,
    content: { type: 'prompt', body },
  }
  if (signal) input.signal = signal
  const data = await gql<{ agentActivityCreatePrompt: { success: boolean } }>(
    Q.AGENT_ACTIVITY_CREATE_PROMPT,
    { input },
  )
  if (!data.agentActivityCreatePrompt.success) {
    throw new Error('agentActivityCreatePrompt returned success=false')
  }
}

/** True for "this mutation is not for you" errors, false for transient ones. */
function isRejection(err: unknown): boolean {
  if (err instanceof LinearError) {
    if (err.ratelimited) return false
    // Auth/permission/validation errors mean the internal mutation is gated —
    // switch strategies. Network-ish failures should NOT lock in a fallback.
    return true
  }
  return false
}

/**
 * Send a user prompt into an agent session. Returns the strategy that worked
 * so the UI can hint when the fallback (plain thread comment) was used.
 */
export async function sendPrompt(target: PromptTarget, body: string): Promise<PromptStrategy> {
  if (knownStrategy !== 'threadedComment') {
    try {
      await tryCreatePrompt(target.sessionId, body)
      knownStrategy = 'agentActivityCreatePrompt'
      return knownStrategy
    } catch (err) {
      if (!isRejection(err)) throw err
      knownStrategy = 'threadedComment'
      console.warn('agentActivityCreatePrompt rejected, falling back to threaded comment:', err)
    }
  }

  if (!target.rootCommentId) {
    throw new Error(
      'Cannot reply: prompt mutation unavailable and this session has no root comment thread.',
    )
  }
  await createComment({ issueId: target.issueId, body, parentId: target.rootCommentId })
  return 'threadedComment'
}

/** Ask a running agent to stop. */
export async function sendStop(target: PromptTarget): Promise<void> {
  if (knownStrategy !== 'threadedComment') {
    try {
      await tryCreatePrompt(target.sessionId, 'Stop.', 'stop')
      knownStrategy = 'agentActivityCreatePrompt'
      return
    } catch (err) {
      if (!isRejection(err)) throw err
      knownStrategy = 'threadedComment'
    }
  }
  // No signal channel via comments — post the request as a thread reply.
  if (!target.rootCommentId) throw new Error('Cannot signal stop: no prompt channel available.')
  await createComment({ issueId: target.issueId, body: 'Stop.', parentId: target.rootCommentId })
}

/**
 * Delegate an issue to an agent (start a new session). Uses the [Internal]
 * agentSessionCreate; if rejected, throws a descriptive error — the comment
 * fallback for delegation is an @-mention, which needs the agent's mention
 * markup and is better done from the Linear app.
 */
export async function delegateToAgent(appUserId: string, issueId: string): Promise<string> {
  try {
    const data = await gql<{ agentSessionCreate: { success: boolean; agentSession: { id: string } | null } }>(
      Q.AGENT_SESSION_CREATE,
      { input: { appUserId, issueId } },
    )
    if (!data.agentSessionCreate.success || !data.agentSessionCreate.agentSession) {
      throw new Error('agentSessionCreate returned success=false')
    }
    return data.agentSessionCreate.agentSession.id
  } catch (err) {
    if (err instanceof LinearError && !err.ratelimited) {
      throw new Error(
        'Delegation not available with this API key (internal mutation rejected). ' +
          'Mention the agent in a comment from the Linear app instead.',
      )
    }
    throw err
  }
}
