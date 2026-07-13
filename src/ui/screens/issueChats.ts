// Issue screen: header with identifier/state/title, then the issue's agent
// chats latest-first, then "new session" and a More… actions submenu.
// Agent sessions on the issue are discovered via its root comments
// (Issue.agentSessions is [Internal]; Comment.agentSession is public).

import { fetchIssueDetail } from '../../linear/api'
import { state } from '../../state/appState'
import type { AgentSessionSummary, IssueDetail } from '../../linear/types'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { oneLine, truncate } from '../../util/text'
import { timeAgo } from '../../util/time'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createThreadViewScreen } from './threadView'
import { createDelegateScreen } from './delegate'
import { createIssueActionsScreen } from './issueActions'

export function sessionGlyph(status: AgentSessionSummary['status']): string {
  switch (status) {
    case 'awaitingInput':
      return '?'
    case 'active':
    case 'pending':
      return '~'
    case 'complete':
      return '.'
    default:
      return '!'
  }
}

export function sessionsOf(issue: IssueDetail): AgentSessionSummary[] {
  const seen = new Set<string>()
  const sessions: AgentSessionSummary[] = []
  for (const c of issue.comments.nodes) {
    const s = c.agentSession
    if (s && !seen.has(s.id)) {
      seen.add(s.id)
      sessions.push(s)
    }
  }
  return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

interface Row {
  label: string
  action: () => void | Promise<void>
}

export function createIssueChatsScreen(params: Record<string, unknown>): Screen {
  const issueId = String(params.issueId ?? '')
  let issue: IssueDetail | null = state.issueDetails.get(issueId) ?? null

  function rows(): Row[] {
    if (!issue) return []
    const out: Row[] = []
    for (const s of sessionsOf(issue)) {
      const agent = s.appUser.displayName ?? s.appUser.name
      out.push({
        label: truncate(
          `${sessionGlyph(s.status)} ${agent}: ${oneLine(s.summary ?? s.status)} ${timeAgo(s.updatedAt)}`,
          62,
        ),
        action: () => router.push(createThreadViewScreen({ sessionId: s.id })),
      })
    }
    if (out.length === 0) {
      out.push({
        label: '(no agent chats yet)',
        action: () => {},
      })
    }
    out.push({
      label: '+ New agent session…',
      action: () => router.push(createDelegateScreen({ issueId })),
    })
    out.push({
      label: 'More…  (description · status · comment)',
      action: () => router.push(createIssueActionsScreen({ issueId })),
    })
    return out
  }

  const menu = createMenuScreen({
    id: `issue:${issueId}`,
    header: () =>
      issue
        ? truncate(`${issue.identifier} [${issue.state.name}] ${oneLine(issue.title)}`, 70)
        : 'Loading issue…',
    items: () => {
      const r = rows()
      return r.length ? r.map(x => x.label) : ['Loading…']
    },
    onPick: async index => {
      const r = rows()
      await r[index]?.action()
    },
    onShow: () => {
      scheduler.register({
        id: `issue:${issueId}`,
        intervalMs: 15_000,
        run: async () => {
          const fresh = await fetchIssueDetail(issueId)
          const changed = JSON.stringify(fresh) !== JSON.stringify(issue)
          issue = fresh
          state.issueDetails.set(issueId, fresh)
          if (changed && router.current === menu) void menu.remount()
        },
      })
      scheduler.kick(`issue:${issueId}`)
    },
    onHide: () => scheduler.unregister(`issue:${issueId}`),
    // Route name stays 'issueDetail' for snapshot back-compat (see main.ts).
    serialize: () => ({ screen: 'issueDetail', params: { issueId } }),
  })

  return menu
}
