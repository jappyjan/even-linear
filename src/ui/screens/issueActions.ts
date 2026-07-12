// Secondary issue actions, folded out of the chats-first issue screen:
// read description, change workflow status, dictate a comment.

import { fetchIssueDetail } from '../../linear/api'
import { state } from '../../state/appState'
import type { IssueDetail } from '../../linear/types'
import { router } from '../router'
import { oneLine, truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createTextPagesScreen } from './textPages'
import { createStatusChangeScreen } from './statusChange'
import { createDictationScreen } from './dictation'

interface Row {
  label: string
  action: () => void | Promise<void>
}

export function createIssueActionsScreen(params: Record<string, unknown>): Screen {
  const issueId = String(params.issueId ?? '')
  let issue: IssueDetail | null = state.issueDetails.get(issueId) ?? null

  function rows(): Row[] {
    if (!issue) return []
    return [
      {
        label: 'Read description',
        action: () =>
          router.push(
            createTextPagesScreen({
              title: issue!.identifier,
              body: issue!.description || '(no description)',
              screen: 'issueDetail', // back-compat route: reopens issue on restore
              params: { issueId },
            }),
          ),
      },
      {
        label: `Change status  (${issue!.state.name})`,
        action: () => router.push(createStatusChangeScreen({ issueId, teamId: issue!.team.id })),
      },
      {
        label: 'Add comment (dictate)',
        action: () =>
          router.push(
            createDictationScreen({
              mode: 'comment',
              issueId,
              title: `Comment on ${issue!.identifier}`,
            }),
          ),
      },
    ]
  }

  const menu = createMenuScreen({
    id: `issueActions:${issueId}`,
    header: () =>
      issue ? truncate(`${issue.identifier} ${oneLine(issue.title)}  ·  actions`, 70) : 'Loading…',
    items: () => {
      const r = rows()
      return r.length ? r.map(x => x.label) : ['Loading…']
    },
    onPick: async index => {
      const r = rows()
      await r[index]?.action()
    },
    onShow: () => {
      // Usually cached by the issue screen; fetch covers snapshot restore.
      if (!issue) {
        fetchIssueDetail(issueId)
          .then(fresh => {
            issue = fresh
            state.issueDetails.set(issueId, fresh)
            if (router.current === menu) void menu.remount()
          })
          .catch(err => console.warn('issue fetch failed:', err))
      }
    },
    // Restores to the parent issue screen — the submenu isn't worth a route.
    serialize: () => ({ screen: 'issueDetail', params: { issueId } }),
  })

  return menu
}
