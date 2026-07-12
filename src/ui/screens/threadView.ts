// The core screen: a live agent-session chat thread.
//
// Layout: body text (paginated activities) + status line.
// Scroll = page through history · click = reply menu · double-click = back.
// New activity while on the last page appends flicker-free (textContainerUpgrade);
// otherwise the status line shows "v new" until the user pages down.

import { fetchSession, fetchSessionActivitiesSince, fetchSessionStatus } from '../../linear/api'
import { getConfig } from '../../config/store'
import { reconcileOptimistic, getSendState } from '../../linear/sendQueue'
import { getOrCreateThread, state, upsertActivities, type ThreadCache } from '../../state/appState'
import { scheduler } from '../../poll/scheduler'
import { renderPage, textBox, upgradeText } from '../containers'
import { renderThread } from '../markdown'
import { paginate } from '../paginate'
import { router } from '../router'
import { oneLine, truncate } from '../../util/text'
import type { Screen } from './types'
import { createReplyMenuScreen } from './replyMenu'

const BODY_H = 250
const PAD = 4
const SPINNER = ['·', '•']

export function createThreadViewScreen(params: Record<string, unknown>): Screen {
  const sessionId = String(params.sessionId ?? '')
  let thread: ThreadCache | null = state.threads.get(sessionId) ?? null
  let pages: string[] = ['Loading thread…']
  let page = 0
  let hasUnseen = false
  let spinnerTick = 0
  let mounted = false

  function repaginate(): void {
    if (!thread) return
    const text = renderThread(thread.activities, { showThoughts: getConfig().showThoughts })
    const rendered = text || '(no messages yet)'
    const failed = thread.activities.some(a => getSendState(a.id) === 'failed')
    const withErrors = failed ? rendered + '\n\n! send failed — reply menu > Retry' : rendered
    pages = paginate(withErrors, { width: 576 - 2 * PAD, height: BODY_H - 2 * PAD })
  }

  function statusLine(): string {
    if (!thread) return 'Loading…'
    const s = thread.session
    const agent = s.appUser.displayName ?? s.appUser.name
    const spin = s.status === 'active' || s.status === 'pending' ? ` ${SPINNER[spinnerTick % 2]}` : ''
    const wait = s.status === 'awaitingInput' ? ' ? needs input' : ''
    const unseen = hasUnseen ? '  v new' : ''
    return truncate(
      `${oneLine(agent)} · ${s.status}${spin}${wait}${unseen} · ${page + 1}/${pages.length} · tap=reply`,
      78,
    )
  }

  async function paint(): Promise<void> {
    if (!mounted) return
    await upgradeText(1, 'body', pages[Math.min(page, pages.length - 1)] ?? ' ')
    await upgradeText(2, 'status', statusLine())
  }

  async function showPage(next: number): Promise<void> {
    const clamped = Math.max(0, Math.min(pages.length - 1, next))
    if (clamped === page) return
    page = clamped
    if (page === pages.length - 1) hasUnseen = false
    await paint()
  }

  async function initialLoad(): Promise<void> {
    const session = await fetchSession(sessionId)
    thread = getOrCreateThread(session)
    upsertActivities(thread, session.activities.nodes)
    // Backfill long threads (bounded to 3 extra pages to protect the budget).
    let pageInfo = session.activities.pageInfo
    let extra = 0
    while (pageInfo.hasNextPage && pageInfo.endCursor && extra < 3) {
      const more = await fetchSession(sessionId, pageInfo.endCursor)
      upsertActivities(thread, more.activities.nodes)
      pageInfo = more.activities.pageInfo
      extra++
    }
    repaginate()
    page = pages.length - 1
    hasUnseen = false
    await paint()
  }

  async function pollTick(): Promise<void> {
    if (!thread) return
    const [status, fresh] = await Promise.all([
      fetchSessionStatus(sessionId),
      fetchSessionActivitiesSince(sessionId, thread.cursor),
    ])
    const statusChanged =
      thread.session.status !== status.status || thread.session.summary !== status.summary
    thread.session = { ...thread.session, ...status }
    const changed = upsertActivities(thread, fresh)
    if (changed) reconcileOptimistic(sessionId)
    spinnerTick++

    if (changed) {
      const wasLast = page === pages.length - 1
      repaginate()
      if (wasLast) {
        page = pages.length - 1
      } else {
        hasUnseen = true
      }
      await paint()
    } else if (statusChanged || thread.session.status === 'active') {
      await upgradeText(2, 'status', statusLine())
    }

    if (state.awaitingSessions.some(s => s.id === sessionId) && status.status !== 'awaitingInput') {
      state.awaitingSessions = state.awaitingSessions.filter(s => s.id !== sessionId)
    }
  }

  const screen: Screen = {
    id: `thread:${sessionId}`,
    async mount() {
      if (thread) {
        repaginate()
        page = Math.min(page, pages.length - 1)
      }
      await renderPage({
        textObject: [
          textBox({
            id: 1,
            name: 'body',
            y: 0,
            h: BODY_H,
            content: pages[Math.min(page, pages.length - 1)] ?? ' ',
            capture: true,
            padding: PAD,
          }),
          textBox({ id: 2, name: 'status', y: BODY_H + 2, h: 288 - BODY_H - 2, content: statusLine(), padding: PAD }),
        ],
      })
      mounted = true
      if (!thread) {
        initialLoad().catch(async err => {
          console.warn('thread load failed:', err)
          pages = [`Could not load thread:\n${(err as Error).message}`]
          await paint()
        })
      }
    },
    async onClick() {
      if (!thread) return
      await router.push(createReplyMenuScreen({ sessionId }))
    },
    async onScroll(dir) {
      // Scrolling down past the end forces a refresh.
      if (dir === 'down' && page === pages.length - 1) {
        scheduler.kick(`thread:${sessionId}`)
        return
      }
      await showPage(dir === 'up' ? page - 1 : page + 1)
    },
    onShow() {
      mounted = true
      scheduler.register({ id: `thread:${sessionId}`, intervalMs: 4000, run: pollTick })
      scheduler.kick(`thread:${sessionId}`)
    },
    onHide() {
      mounted = false
      scheduler.unregister(`thread:${sessionId}`)
    },
    serialize: () => ({ screen: 'threadView', params: { sessionId } }),
  }
  return screen
}
