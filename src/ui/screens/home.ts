// Root screen: Linear-sidebar-style navigation.
//
//   Inbox  ·  2 waiting
//   My Issues
//   ★ Urgent bugs            <- favorited views/projects, straight in
//   Views…
//   Projects…
//
// Scroll = move selection (native), click = open, double-click = exit dialog.

import { fetchCustomViews, fetchFavorites, fetchProjects } from '../../linear/api'
import { state } from '../../state/appState'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createSessionInboxScreen, refreshSessions } from './sessionInbox'
import { createIssueListScreen } from './issueList'
import { createViewsListScreen } from './viewsList'
import { createProjectsListScreen } from './projectsList'

const MAX_FAVORITE_ROWS = 8

interface Row {
  label: string
  action: () => void | Promise<void>
}

function rows(): Row[] {
  const out: Row[] = [
    {
      label:
        state.awaitingSessions.length > 0
          ? `Inbox  ·  ${state.awaitingSessions.length} waiting on you`
          : 'Inbox',
      action: () => router.push(createSessionInboxScreen()),
    },
    {
      label: 'My Issues',
      action: () => router.push(createIssueListScreen({ source: 'my', title: 'My Issues' })),
    },
  ]

  const favoriteRows: Row[] = [
    ...state.customViews
      .filter(v => state.favorites.viewIds.has(v.id))
      .map(v => ({
        label: truncate(`★ ${v.name}`, 62),
        action: () =>
          router.push(createIssueListScreen({ source: 'view', sourceId: v.id, title: v.name })),
      })),
    ...state.projects
      .filter(p => state.favorites.projectIds.has(p.id))
      .map(p => ({
        label: truncate(`★ ${p.name}`, 62),
        action: () =>
          router.push(createIssueListScreen({ source: 'project', sourceId: p.id, title: p.name })),
      })),
  ]
  out.push(...favoriteRows.slice(0, MAX_FAVORITE_ROWS))

  out.push(
    { label: 'Views…', action: () => router.push(createViewsListScreen()) },
    { label: 'Projects…', action: () => router.push(createProjectsListScreen()) },
  )
  return out
}

export function createHomeScreen(): Screen {
  let lastRendered = ''

  const menu = createMenuScreen({
    id: 'home',
    header: () => 'AgentLens',
    items: () => {
      const r = rows()
      lastRendered = JSON.stringify(r.map(x => x.label))
      return r.map(x => x.label)
    },
    onPick: async index => {
      const r = rows()
      await r[index]?.action()
    },
    onShow: () => {
      scheduler.register({
        id: 'home:awaiting',
        intervalMs: 30_000,
        run: async () => {
          await refreshSessions()
          maybeRemount()
        },
      })
      scheduler.register({
        id: 'home:nav',
        intervalMs: 300_000,
        run: async () => {
          const [views, projects, favorites] = await Promise.all([
            fetchCustomViews(),
            fetchProjects(),
            fetchFavorites(),
          ])
          state.customViews = views
          state.projects = projects
          state.favorites = favorites
          maybeRemount()
        },
      })
      scheduler.kick('home:awaiting')
      scheduler.kick('home:nav')
    },
    onHide: () => {
      scheduler.unregister('home:awaiting')
      scheduler.unregister('home:nav')
    },
    serialize: () => ({ screen: 'home', params: {} }),
  })

  // Lists can't update in place; rebuild only when rows actually changed and
  // this screen is still on top (avoids flicker + stomping a pushed screen).
  function maybeRemount(): void {
    if (router.current !== menu) return
    if (JSON.stringify(rows().map(r => r.label)) !== lastRendered) void menu.remount()
  }

  return menu
}
