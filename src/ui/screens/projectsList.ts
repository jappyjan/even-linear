// Active Linear projects, favorites (★) first — picking one opens its issues.

import { fetchFavorites, fetchProjects } from '../../linear/api'
import { state } from '../../state/appState'
import type { ProjectSummary } from '../../linear/types'
import { scheduler } from '../../poll/scheduler'
import { router } from '../router'
import { truncate } from '../../util/text'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createIssueListScreen } from './issueList'
import { favoritesFirst } from './viewsList'

export function createProjectsListScreen(): Screen {
  let loaded = state.projects.length > 0
  let lastRendered = ''

  function ordered(): ProjectSummary[] {
    return favoritesFirst(state.projects, state.favorites.projectIds)
  }

  function displayItems(): string[] {
    const rows = ordered().map(p =>
      truncate(`${state.favorites.projectIds.has(p.id) ? '★ ' : ''}${p.name}`, 62),
    )
    return rows.length ? rows : [loaded ? '(no active projects)' : 'Loading…']
  }

  const menu = createMenuScreen({
    id: 'projects',
    header: () => 'Projects',
    items: () => {
      const rows = displayItems()
      lastRendered = JSON.stringify(rows)
      return rows
    },
    onPick: async index => {
      const project = ordered()[index]
      if (!project) return
      await router.push(
        createIssueListScreen({ source: 'project', sourceId: project.id, title: project.name }),
      )
    },
    onShow: () => {
      scheduler.register({
        id: 'projects:list',
        intervalMs: 300_000,
        run: async () => {
          const [projects, favorites] = await Promise.all([fetchProjects(), fetchFavorites()])
          state.projects = projects
          state.favorites = favorites
          loaded = true
          if (router.current !== menu) return
          if (JSON.stringify(displayItems()) !== lastRendered) void menu.remount()
        },
      })
      scheduler.kick('projects:list')
    },
    onHide: () => scheduler.unregister('projects:list'),
    serialize: () => ({ screen: 'projects', params: {} }),
  })

  return menu
}
