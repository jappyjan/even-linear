// Optimistic prompt sending with one automatic retry.
// The optimistic activity appears in the thread immediately; on hard failure
// it flips to an error marker the user can retry from the reply menu.

import { getOrCreateThread, state } from '../state/appState'
import type { AgentActivity, AgentSessionSummary } from './types'
import { sendPrompt, type PromptTarget } from './promptWrite'
import { scheduler } from '../poll/scheduler'
import { sleep } from '../util/async'

export type SendState = 'sending' | 'sent' | 'failed'

const sendStates = new Map<string, SendState>() // optimistic activity id -> state

export function getSendState(activityId: string): SendState | undefined {
  return sendStates.get(activityId)
}

let optimisticCounter = 0

export function makeOptimisticActivity(body: string): AgentActivity {
  const now = new Date().toISOString()
  return {
    id: `optimistic-${++optimisticCounter}`,
    createdAt: now,
    updatedAt: now,
    ephemeral: false,
    signal: null,
    user: { id: 'me', name: state.viewerName || 'you' },
    content: { __typename: 'AgentActivityPromptContent', type: 'prompt', body },
  }
}

export interface SendHandle {
  optimisticId: string
  done: Promise<SendState>
}

export function queueSend(
  session: AgentSessionSummary,
  target: PromptTarget,
  body: string,
  onChange: () => void,
): SendHandle {
  const thread = getOrCreateThread(session)
  const optimistic = makeOptimisticActivity(body)
  thread.activities.push(optimistic)
  sendStates.set(optimistic.id, 'sending')
  onChange()

  const done = (async (): Promise<SendState> => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await sendPrompt(target, body)
        sendStates.set(optimistic.id, 'sent')
        // Tight-poll the thread so the real prompt + agent response replace
        // the optimistic row quickly.
        scheduler.tighten(`thread:${session.id}`, 2000, 30_000)
        onChange()
        return 'sent'
      } catch (err) {
        if (attempt === 2) {
          console.warn('send failed permanently:', err)
          sendStates.set(optimistic.id, 'failed')
          state.pendingSends.push({
            sessionId: session.id,
            issueId: target.issueId,
            rootCommentId: target.rootCommentId,
            body,
            attempts: attempt,
            lastError: (err as Error).message,
          })
          onChange()
          return 'failed'
        }
        await sleep(1500)
      }
    }
    return 'failed'
  })()

  return { optimisticId: optimistic.id, done }
}

/** Drop a confirmed optimistic activity once the real one arrived via polling. */
export function reconcileOptimistic(sessionId: string): void {
  const thread = state.threads.get(sessionId)
  if (!thread) return
  thread.activities = thread.activities.filter(a => {
    if (!a.id.startsWith('optimistic-')) return true
    if (sendStates.get(a.id) !== 'sent') return true
    // Keep until a real prompt with the same body exists.
    const body = a.content.body
    const hasReal = thread.activities.some(
      x =>
        !x.id.startsWith('optimistic-') &&
        x.content.__typename === 'AgentActivityPromptContent' &&
        (x.content.body ?? '').trim() === (body ?? '').trim(),
    )
    return !hasReal
  })
}
