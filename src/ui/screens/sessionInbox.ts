// Inbox: agent sessions across the workspace — the ones waiting on your
// input pinned on top (?), then the rest, latest first. Pick = open thread.

import { fetchAllSessions } from '../../linear/api'
import { state } from '../../state/appState'
import type { AgentSessionSummary } from '../../linear/types'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { timeAgo } from '../../util/time'
import { oneLine, truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { sessionGlyph } from './issueChats'
import { createThreadViewScreen } from './threadView'

export async function refreshSessions(): Promise<void> {
  const sessions = await fetchAllSessions()
  state.allSessions = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  state.awaitingSessions = state.allSessions.filter(s => s.status === 'awaitingInput')
}

function orderedSessions(): AgentSessionSummary[] {
  return [
    ...state.awaitingSessions,
    ...state.allSessions.filter(s => s.status !== 'awaitingInput'),
  ]
}

function sessionRowLabel(s: AgentSessionSummary): string {
  const issueTag = s.issue ? `${s.issue.identifier} ` : ''
  const summary = oneLine(s.summary ?? s.appUser.displayName ?? s.appUser.name)
  return truncate(`${sessionGlyph(s.status)} ${issueTag}${summary} ${timeAgo(s.updatedAt)}`, 62)
}

export function createSessionInboxScreen(): Screen {
  let loaded = state.allSessions.length > 0
  let lastRendered = ''

  function displayItems(): string[] {
    const rows = orderedSessions().map(sessionRowLabel)
    return rows.length ? rows : [loaded ? '(no agent sessions yet)' : 'Loading…']
  }

  const menu = createMenuScreen({
    id: 'inbox',
    header: () =>
      state.awaitingSessions.length > 0
        ? `Inbox  ·  ${state.awaitingSessions.length} waiting on you`
        : 'Inbox',
    items: () => {
      const rows = displayItems()
      lastRendered = JSON.stringify(rows)
      return rows
    },
    onPick: async index => {
      const session = orderedSessions()[index]
      if (session) await router.push(createThreadViewScreen({ sessionId: session.id }))
    },
    onShow: () => {
      scheduler.register({
        id: 'inbox:sessions',
        intervalMs: 30_000,
        run: async () => {
          await refreshSessions()
          loaded = true
          if (router.current !== menu) return
          if (JSON.stringify(displayItems()) !== lastRendered) void menu.remount()
        },
      })
      scheduler.kick('inbox:sessions')
    },
    onHide: () => scheduler.unregister('inbox:sessions'),
    serialize: () => ({ screen: 'inbox', params: {} }),
  })

  return menu
}
