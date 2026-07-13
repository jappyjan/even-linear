// AgentLens entry point.
// Boot order: bridge detect → config load → phone UI mount → (if bridged)
// glasses UI: startup page, event routing, pollers, snapshot hooks.

import { OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { detectBridge } from './env'
import { attachConfigBridge, getConfig, loadConfig, loadDraft } from './config/store'
import { mountPhoneUi } from './config/phoneUi'
import { setLinearApiKey } from './linear/gql'
import { fetchViewer } from './linear/api'
import { state } from './state/appState'
import { installSnapshotHooks, registerSnapshotKey } from './state/snapshot'
import { scheduler } from './poll/scheduler'
import { attachUiBridge, renderPage, textBox } from './ui/containers'
import { registerScreen, router } from './ui/router'
import { attachMicBridge, feedPcm, abortDictation } from './stt/mic'
import { createHomeScreen } from './ui/screens/home'
import { createSessionInboxScreen } from './ui/screens/sessionInbox'
import { createIssueListScreen } from './ui/screens/issueList'
import { createViewsListScreen } from './ui/screens/viewsList'
import { createProjectsListScreen } from './ui/screens/projectsList'
import { createIssueChatsScreen } from './ui/screens/issueChats'
import { createThreadViewScreen } from './ui/screens/threadView'

registerScreen('home', () => createHomeScreen())
registerScreen('inbox', () => createSessionInboxScreen())
registerScreen('issueList', p => createIssueListScreen(p))
registerScreen('views', () => createViewsListScreen())
registerScreen('projects', () => createProjectsListScreen())
// 'issueDetail' is the stable route name for the issue-chats screen (older
// snapshots and sub-screens serialize to it).
registerScreen('issueDetail', p => createIssueChatsScreen(p))
registerScreen('threadView', p => createThreadViewScreen(p))

async function main(): Promise<void> {
  const bridge = await detectBridge()
  if (bridge) {
    attachConfigBridge(bridge)
    attachUiBridge(bridge)
    attachMicBridge(bridge)
  }

  const cfg = await loadConfig()
  if (import.meta.env.DEV) {
    // Dev/simulator convenience: ?linearKey=...&sttKey=... prefill the config.
    const params = new URLSearchParams(window.location.search)
    const devKey = params.get('linearKey')
    const devStt = params.get('sttKey')
    if (devKey) cfg.linearApiKey = devKey
    if (devStt) cfg.sttApiKey = devStt
  }
  setLinearApiKey(cfg.linearApiKey)
  scheduler.profileFactor = cfg.pollProfile === 'battery-saver' ? 2 : 1

  const root = document.querySelector<HTMLDivElement>('#app')!
  mountPhoneUi(root, { glassesActive: !!bridge })

  if (!bridge) return // plain browser: config page only

  // ── Glasses UI boot ────────────────────────────────────────────────────

  // Snapshot policy: navigation + nothing else. Data refetches via cursors;
  // dictation drafts persist through their own storage key.
  let restoredRoutes: Array<{ screen: string; params: Record<string, unknown> }> | null = null
  registerSnapshotKey(
    'nav',
    () => router.serialize(),
    saved => {
      if (Array.isArray(saved)) {
        restoredRoutes = saved as Array<{ screen: string; params: Record<string, unknown> }>
      }
    },
  )
  installSnapshotHooks(() => {
    if (restoredRoutes && restoredRoutes.length > 0) {
      const screens = router.restore(restoredRoutes)
      restoredRoutes = null
      if (screens.length > 0) void router.reset(screens)
    }
  })

  router.attach(bridge, type => {
    switch (type) {
      case OsEventTypeList.FOREGROUND_ENTER_EVENT:
        scheduler.start()
        void router.refresh()
        break
      case OsEventTypeList.FOREGROUND_EXIT_EVENT:
        scheduler.pause()
        break
      case OsEventTypeList.ABNORMAL_EXIT_EVENT:
      case OsEventTypeList.SYSTEM_EXIT_EVENT:
        scheduler.pause()
        void abortDictation()
        router.detach()
        break
    }
  })

  // Audio frames flow to the active dictation session.
  bridge.onEvenHubEvent(event => {
    if (event.audioEvent?.audioPcm) feedPcm(event.audioEvent.audioPcm)
  })

  if (!getConfig().linearApiKey) {
    await renderPage({
      textObject: [
        textBox({
          id: 1,
          name: 'setup',
          content:
            'AgentLens\n\nNo Linear API key yet.\n\nOpen this app on your phone and paste your personal API key in the settings page, then reopen here.',
          capture: true,
        }),
      ],
    })
    return
  }

  // Warm the viewer name (used for optimistic prompts) — non-blocking.
  fetchViewer()
    .then(v => {
      state.viewerName = v.name
    })
    .catch(err => console.warn('viewer fetch failed:', err))

  // Recover an unsent dictation draft from a previous run, if any.
  loadDraft()
    .then(d => {
      if (d?.text) console.info('Recovered unsent draft for session', d.targetSessionId)
    })
    .catch(() => {})

  await router.reset([createHomeScreen()])
  scheduler.start()

  window.addEventListener('beforeunload', () => {
    scheduler.pause()
    void abortDictation()
  })
}

void main()
