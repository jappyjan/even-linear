// Reply menu for an agent thread. Items adapt to the session state:
// a pending elicitation surfaces first, failed sends offer a retry.

import { sendStop, type PromptTarget } from '../../linear/promptWrite'
import { queueSend } from '../../linear/sendQueue'
import { parseElicitationOptions } from '../markdown'
import { state } from '../../state/appState'
import { router } from '../router'
import { oneLine, truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createDictationScreen } from './dictation'
import { createQuickRepliesScreen } from './quickReplies'
import { createElicitationScreen } from './elicitation'

export function targetFor(sessionId: string): PromptTarget | null {
  const thread = state.threads.get(sessionId)
  if (!thread) return null
  return {
    sessionId,
    issueId: thread.session.issue?.id ?? '',
    rootCommentId: thread.session.comment?.id ?? null,
  }
}

interface Row {
  label: string
  action: () => void | Promise<void>
}

export function createReplyMenuScreen(params: Record<string, unknown>): Screen {
  const sessionId = String(params.sessionId ?? '')

  function rows(): Row[] {
    const thread = state.threads.get(sessionId)
    const out: Row[] = []
    if (!thread) return out

    const latest = [...thread.activities]
      .reverse()
      .find(a => a.content.__typename !== 'AgentActivityThoughtContent')
    if (latest?.content.__typename === 'AgentActivityElicitationContent') {
      const body = latest.content.body ?? ''
      const excerpt = truncate(oneLine(body), 44)
      out.push({
        label: `Answer: ${excerpt}`,
        action: async () => {
          const options = parseElicitationOptions(body)
          if (options.length > 0) {
            await router.replace(createElicitationScreen({ sessionId, body }))
          } else {
            await router.replace(
              createDictationScreen({ mode: 'prompt', sessionId, issueId: thread.session.issue?.id ?? '', title: 'Answer agent' }),
            )
          }
        },
      })
    }

    out.push({
      label: 'Dictate reply',
      action: () =>
        router.replace(
          createDictationScreen({ mode: 'prompt', sessionId, issueId: thread.session.issue?.id ?? '', title: 'Reply' }),
        ),
    })
    out.push({
      label: 'Quick replies…',
      action: () => router.replace(createQuickRepliesScreen({ sessionId })),
    })

    if (thread.session.status === 'active' || thread.session.status === 'pending') {
      out.push({
        label: 'Stop agent',
        action: async () => {
          const target = targetFor(sessionId)
          if (target) {
            try {
              await sendStop(target)
            } catch (err) {
              console.warn('stop failed:', err)
            }
          }
          await router.back()
        },
      })
    }

    const failed = state.pendingSends.filter(p => p.sessionId === sessionId)
    if (failed.length > 0) {
      out.push({
        label: `Retry failed send (${failed.length})`,
        action: async () => {
          const thread2 = state.threads.get(sessionId)
          const target = targetFor(sessionId)
          if (thread2 && target) {
            const items = [...failed]
            state.pendingSends = state.pendingSends.filter(p => p.sessionId !== sessionId)
            for (const p of items) queueSend(thread2.session, target, p.body, () => {})
          }
          await router.back()
        },
      })
    }

    out.push({
      label: 'Compose on phone…',
      action: () => {
        // The phone page (open the Even app) has a compose box for this session.
        window.dispatchEvent(new CustomEvent('agentlens:compose', { detail: { sessionId } }))
        return router.back()
      },
    })
    return out
  }

  return createMenuScreen({
    id: `reply:${sessionId}`,
    header: () => 'Reply  ·  double-tap to cancel',
    items: () => rows().map(r => r.label),
    onPick: async index => {
      await rows()[index]?.action()
    },
    serialize: () => ({ screen: 'threadView', params: { sessionId } }),
  })
}
