// Generic issue list: one screen for My Issues, a Linear custom view, or a
// project. Shows only issues + their state; picking one opens its chats.

import { fetchMyIssues, fetchProjectIssues, fetchViewIssues } from '../../linear/api'
import { state } from '../../state/appState'
import type { IssueSummary } from '../../linear/types'
import { getConfig } from '../../config/store'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { oneLine, truncate } from '../../util/text'
import { timeAgo } from '../../util/time'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createIssueChatsScreen } from './issueChats'

export type IssueSource = 'my' | 'view' | 'project'

export function issueRowLabel(i: IssueSummary): string {
  return truncate(`${i.identifier} [${i.state.name}] ${oneLine(i.title)} ${timeAgo(i.updatedAt)}`, 62)
}

export function createIssueListScreen(params: Record<string, unknown>): Screen {
  const source = (params.source as IssueSource) ?? 'my'
  const sourceId = String(params.sourceId ?? '')
  const title = String(params.title ?? 'My Issues')
  const pollId = `issues:${source}:${sourceId || 'me'}`

  function issues(): IssueSummary[] {
    switch (source) {
      case 'view':
        return state.viewIssues.get(sourceId) ?? []
      case 'project':
        return state.projectIssues.get(sourceId) ?? []
      default:
        return state.issues
    }
  }

  async function refresh(): Promise<void> {
    switch (source) {
      case 'view':
        state.viewIssues.set(sourceId, await fetchViewIssues(sourceId))
        break
      case 'project':
        state.projectIssues.set(sourceId, await fetchProjectIssues(sourceId))
        break
      default:
        state.issues = await fetchMyIssues(getConfig().teamId)
        state.issuesFetchedAt = Date.now()
    }
  }

  let lastRendered = ''
  let loaded = issues().length > 0

  function displayItems(): string[] {
    const rows = issues().map(issueRowLabel)
    return rows.length ? rows : [loaded ? '(no issues here)' : 'Loading…']
  }

  const menu = createMenuScreen({
    id: pollId,
    header: () => truncate(title, 70),
    items: () => {
      const rows = displayItems()
      lastRendered = JSON.stringify(rows)
      return rows
    },
    onPick: async index => {
      const issue = issues()[index]
      if (issue) await router.push(createIssueChatsScreen({ issueId: issue.id }))
    },
    onShow: () => {
      scheduler.register({
        id: pollId,
        intervalMs: 60_000,
        run: async () => {
          await refresh()
          loaded = true
          if (router.current !== menu) return
          if (JSON.stringify(displayItems()) !== lastRendered) void menu.remount()
        },
      })
      scheduler.kick(pollId)
    },
    onHide: () => scheduler.unregister(pollId),
    serialize: () => ({ screen: 'issueList', params: { source, sourceId, title } }),
  })

  return menu
}
