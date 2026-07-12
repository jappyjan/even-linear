// Change the issue's workflow state. States load per team (cached).

import { fetchTeamStates, updateIssueState } from '../../linear/api'
import { state } from '../../state/appState'
import { router } from '../router'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'

export function createStatusChangeScreen(params: Record<string, unknown>): Screen {
  const issueId = String(params.issueId ?? '')
  const teamId = String(params.teamId ?? '')
  let error = ''

  async function ensureStates(): Promise<void> {
    if (!state.teamStates.has(teamId)) {
      state.teamStates.set(teamId, await fetchTeamStates(teamId))
    }
  }

  const menu = createMenuScreen({
    id: `status:${issueId}`,
    header: () => (error ? `! ${error}` : 'Set status  ·  double-tap to cancel'),
    items: () => {
      const states = state.teamStates.get(teamId)
      if (!states) return ['Loading…']
      const currentId = state.issueDetails.get(issueId)?.state.id
      return states.map(s => `${s.id === currentId ? '> ' : ''}${s.name}`)
    },
    onPick: async index => {
      const states = state.teamStates.get(teamId)
      const target = states?.[index]
      if (!target) return
      try {
        await updateIssueState(issueId, target.id)
        const detail = state.issueDetails.get(issueId)
        if (detail) detail.state = { id: target.id, name: target.name, type: target.type }
        await router.back()
      } catch (err) {
        error = (err as Error).message ?? 'Update failed'
        await menu.remount()
      }
    },
    onShow: () => {
      void ensureStates().then(() => menu.remount())
    },
    serialize: () => ({ screen: 'issueDetail', params: { issueId } }),
  })
  return menu
}
