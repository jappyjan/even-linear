// Linear custom views, favorites (★) first — picking one opens its issues.

import { fetchCustomViews, fetchFavorites } from '../../linear/api'
import { state } from '../../state/appState'
import type { ViewSummary } from '../../linear/types'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createIssueListScreen } from './issueList'

/** Favorites first (marked ★), then the rest in the API's alphabetical order. */
export function favoritesFirst<T extends { id: string }>(items: T[], favoriteIds: Set<string>): T[] {
  return [...items.filter(i => favoriteIds.has(i.id)), ...items.filter(i => !favoriteIds.has(i.id))]
}

export function createViewsListScreen(): Screen {
  let loaded = state.customViews.length > 0
  let lastRendered = ''

  function ordered(): ViewSummary[] {
    return favoritesFirst(state.customViews, state.favorites.viewIds)
  }

  function displayItems(): string[] {
    const rows = ordered().map(v =>
      truncate(`${state.favorites.viewIds.has(v.id) ? '★ ' : ''}${v.name}`, 62),
    )
    return rows.length ? rows : [loaded ? '(no views in this workspace)' : 'Loading…']
  }

  const menu = createMenuScreen({
    id: 'views',
    header: () => 'Views',
    items: () => {
      const rows = displayItems()
      lastRendered = JSON.stringify(rows)
      return rows
    },
    onPick: async index => {
      const view = ordered()[index]
      if (!view) return
      await router.push(
        createIssueListScreen({ source: 'view', sourceId: view.id, title: view.name }),
      )
    },
    onShow: () => {
      scheduler.register({
        id: 'views:list',
        intervalMs: 300_000,
        run: async () => {
          const [views, favorites] = await Promise.all([fetchCustomViews(), fetchFavorites()])
          state.customViews = views
          state.favorites = favorites
          loaded = true
          if (router.current !== menu) return
          if (JSON.stringify(displayItems()) !== lastRendered) void menu.remount()
        },
      })
      scheduler.kick('views:list')
    },
    onHide: () => scheduler.unregister('views:list'),
    serialize: () => ({ screen: 'views', params: {} }),
  })

  return menu
}
