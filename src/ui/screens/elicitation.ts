// One-click answers to an agent elicitation whose body contains an
// enumerable option list (numbered or bulleted).

import { queueSend } from '../../linear/sendQueue'
import { parseElicitationOptions } from '../markdown'
import { state } from '../../state/appState'
import { router } from '../router'
import { truncate, oneLine } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { targetFor } from './replyMenu'
import { createDictationScreen } from './dictation'

export function createElicitationScreen(params: Record<string, unknown>): Screen {
  const sessionId = String(params.sessionId ?? '')
  const body = String(params.body ?? '')
  const options = parseElicitationOptions(body)

  return createMenuScreen({
    id: `elicit:${sessionId}`,
    header: () => truncate(`? ${oneLine(body)}`, 70),
    items: () => [...options.map(o => truncate(o, 62)), 'Dictate a different answer…'],
    onPick: async index => {
      if (index < options.length) {
        const thread = state.threads.get(sessionId)
        const target = targetFor(sessionId)
        if (thread && target) {
          queueSend(thread.session, target, options[index], () => {})
        }
        await router.back()
      } else {
        const thread = state.threads.get(sessionId)
        await router.replace(
          createDictationScreen({
            mode: 'prompt',
            sessionId,
            issueId: thread?.session.issue?.id ?? '',
            title: 'Answer agent',
          }),
        )
      }
    },
    serialize: () => ({ screen: 'threadView', params: { sessionId } }),
  })
}
