// Root screen: sessions awaiting input pinned on top, then assigned issues.
//
//   ? ENG-142 Fix auth redirect          <- agent waiting, jumps into thread
//   ENG-140 Migrate billing webhooks 2h
//
// Scroll = move selection (native), click = open, double-click = exit dialog.

import { fetchAllSessions, fetchMyIssues } from '../../linear/api'
import { state } from '../../state/appState'
import { getConfig } from '../../config/store'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { timeAgo } from '../../util/time'
import { oneLine, truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createIssueDetailScreen } from './issueDetail'
import { createThreadViewScreen } from './threadView'

interface Row {
  kind: 'session' | 'issue'
  id: string
  label: string
}

function buildRows(): Row[] {
  const rows: Row[] = []
  for (const s of state.awaitingSessions) {
    const issueTag = s.issue ? `${s.issue.identifier} ` : ''
    rows.push({
      kind: 'session',
      id: s.id,
      label: truncate(`? ${issueTag}${oneLine(s.summary ?? s.appUser.displayName ?? s.appUser.name)}`, 62),
    })
  }
  for (const i of state.issues) {
    rows.push({
      kind: 'issue',
      id: i.id,
      label: truncate(`${i.identifier} ${oneLine(i.title)} ${timeAgo(i.updatedAt)}`, 62),
    })
  }
  return rows
}

async function refreshIssues(): Promise<void> {
  state.issues = await fetchMyIssues(getConfig().teamId)
  state.issuesFetchedAt = Date.now()
}

async function refreshAwaiting(): Promise<void> {
  const sessions = await fetchAllSessions()
  state.awaitingSessions = sessions.filter(s => s.status === 'awaitingInput')
}

export function createInboxScreen(): Screen {
  let lastRendered = ''

  const menu = createMenuScreen({
    id: 'inbox',
    header: () =>
      state.awaitingSessions.length > 0
        ? `AgentLens  ·  ${state.awaitingSessions.length} waiting on you`
        : 'AgentLens  ·  Inbox',
    items: () => {
      const rows = buildRows()
      lastRendered = JSON.stringify(rows.map(r => r.label))
      return rows.length ? rows.map(r => r.label) : ['No issues — check filters in phone app']
    },
    onPick: async index => {
      const rows = buildRows()
      const row = rows[index]
      if (!row) return
      if (row.kind === 'session') {
        const session = state.awaitingSessions.find(s => s.id === row.id)
        if (session) await router.push(createThreadViewScreen({ sessionId: session.id }))
      } else {
        await router.push(createIssueDetailScreen({ issueId: row.id }))
      }
    },
    onShow: () => {
      scheduler.register({
        id: 'inbox:issues',
        intervalMs: 60_000,
        run: async () => {
          await refreshIssues()
          maybeRemount()
        },
      })
      scheduler.register({
        id: 'inbox:awaiting',
        intervalMs: 30_000,
        run: async () => {
          await refreshAwaiting()
          maybeRemount()
        },
      })
      scheduler.kick('inbox:issues')
      scheduler.kick('inbox:awaiting')
    },
    onHide: () => {
      scheduler.unregister('inbox:issues')
      scheduler.unregister('inbox:awaiting')
    },
    serialize: () => ({ screen: 'inbox', params: {} }),
  })

  // Lists can't update in place; rebuild only when rows actually changed and
  // this screen is still on top (avoids flicker + stomping a pushed screen).
  function maybeRemount(): void {
    if (router.current !== menu) return
    const rows = buildRows()
    if (JSON.stringify(rows.map(r => r.label)) !== lastRendered) {
      void menu.remount()
    }
  }

  return menu
}
