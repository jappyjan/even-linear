// Canned one-click replies (configurable on the phone page).

import { getConfig } from '../../config/store'
import { queueSend } from '../../linear/sendQueue'
import { state } from '../../state/appState'
import { router } from '../router'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { targetFor } from './replyMenu'

export function createQuickRepliesScreen(params: Record<string, unknown>): Screen {
  const sessionId = String(params.sessionId ?? '')

  return createMenuScreen({
    id: `quick:${sessionId}`,
    header: () => 'Quick reply  ·  double-tap to cancel',
    items: () => getConfig().quickReplies,
    onPick: async index => {
      const body = getConfig().quickReplies[index]
      const thread = state.threads.get(sessionId)
      const target = targetFor(sessionId)
      if (body && thread && target) {
        queueSend(thread.session, target, body, () => {})
      }
      await router.back()
    },
    serialize: () => ({ screen: 'threadView', params: { sessionId } }),
  })
}
