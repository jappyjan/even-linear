// Delegate the issue to an agent: pick an agent user (app === true), create
// the session via the [Internal] agentSessionCreate, and jump into its thread.

import { fetchAgentUsers } from '../../linear/api'
import { delegateToAgent } from '../../linear/promptWrite'
import { state } from '../../state/appState'
import { router } from '../router'
import { createMenuScreen } from './menuScreen'
import type { Screen } from './types'
import { createThreadViewScreen } from './threadView'

const AGENTS_TTL_MS = 3_600_000
let agentsFetchedAt = 0

export function createDelegateScreen(params: Record<string, unknown>): Screen {
  const issueId = String(params.issueId ?? '')
  let error = ''
  let busy = false

  async function ensureAgents(): Promise<void> {
    if (state.agentUsers.length === 0 || Date.now() - agentsFetchedAt > AGENTS_TTL_MS) {
      state.agentUsers = await fetchAgentUsers()
      agentsFetchedAt = Date.now()
    }
  }

  const menu = createMenuScreen({
    id: `delegate:${issueId}`,
    header: () => {
      if (error) return `! ${error}`
      if (busy) return 'Starting session…'
      return 'Delegate to agent  ·  double-tap to cancel'
    },
    items: () => {
      if (state.agentUsers.length === 0) return ['Loading agents…']
      return state.agentUsers.map(a => a.displayName ?? a.name)
    },
    onPick: async index => {
      if (busy) return
      const agent = state.agentUsers[index]
      if (!agent) return
      busy = true
      await menu.remount()
      try {
        const sessionId = await delegateToAgent(agent.id, issueId)
        await router.replace(createThreadViewScreen({ sessionId }))
      } catch (err) {
        busy = false
        error = (err as Error).message ?? 'Delegation failed'
        await menu.remount()
      }
    },
    onShow: () => {
      void ensureAgents()
        .then(() => menu.remount())
        .catch(err => {
          error = (err as Error).message ?? 'Could not load agents'
          void menu.remount()
        })
    },
    serialize: () => ({ screen: 'issueDetail', params: { issueId } }),
  })
  return menu
}
