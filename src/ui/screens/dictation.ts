// Voice dictation: record -> live interim transcript -> review -> send.
//
// Recording:  click = stop & review · double-tap = cancel
// Review:     click = SEND · scroll up = append more · scroll down = re-record
//             double-tap = cancel
//
// The draft is written through to persistent storage on every review entry so
// a WebView teardown can never lose a spoken reply.

import { saveDraft } from '../../config/store'
import { createComment } from '../../linear/api'
import { queueSend } from '../../linear/sendQueue'
import { abortDictation, startDictation, stopDictation } from '../../stt/mic'
import { state } from '../../state/appState'
import { renderPage, textBox, upgradeText } from '../containers'
import { router } from '../router'
import { truncate } from '../../util/text'
import type { Screen } from './types'
import { targetFor } from './replyMenu'

type Mode = 'prompt' | 'comment'
type Phase = 'recording' | 'review' | 'sending'

const BODY_H = 250
const PAD = 4

export function createDictationScreen(params: Record<string, unknown>): Screen {
  const mode = (params.mode as Mode) ?? 'prompt'
  const sessionId = String(params.sessionId ?? '')
  const issueId = String(params.issueId ?? '')
  const title = String(params.title ?? 'Dictate')

  let phase: Phase = 'recording'
  let finalText = ''
  let interimText = ''
  let errorLine = ''
  let mounted = false
  let renderTimer: number | null = null

  function bodyContent(): string {
    if (phase === 'recording') {
      const text = (finalText + ' ' + interimText).trim()
      // Rolling tail — the last ~500 chars fit the screen.
      const tail = text.length > 500 ? '…' + text.slice(-500) : text
      return tail || '(listening…)'
    }
    if (phase === 'sending') return 'Sending…'
    return truncate(finalText || '(empty)', 900)
  }

  function statusContent(): string {
    if (errorLine) return truncate(`! ${errorLine}`, 78)
    if (phase === 'recording') return `* REC  ${title}  ·  tap=done  ·  double-tap=cancel`
    if (phase === 'sending') return 'Sending…'
    return 'tap=SEND · up=append · down=redo · double-tap=cancel'
  }

  function scheduleRender(): void {
    if (!mounted || renderTimer !== null) return
    // Debounce display writes — the BLE render queue is slow.
    renderTimer = window.setTimeout(async () => {
      renderTimer = null
      await upgradeText(1, 'body', bodyContent())
      await upgradeText(2, 'status', statusContent())
    }, 150)
  }

  async function beginRecording(): Promise<void> {
    errorLine = ''
    try {
      await startDictation(
        snap => {
          finalText = snap.finalText
          interimText = snap.interimText
          scheduleRender()
        },
        err => {
          errorLine = (err as Error).message ?? 'STT error'
          scheduleRender()
        },
      )
    } catch (err) {
      errorLine = (err as Error).message ?? 'Could not start dictation'
      phase = 'review'
      scheduleRender()
    }
  }

  async function enterReview(): Promise<void> {
    phase = 'review'
    finalText = await stopDictation()
    interimText = ''
    await saveDraft(
      finalText.trim()
        ? { targetSessionId: sessionId, issueId, text: finalText.trim(), savedAt: Date.now() }
        : null,
    )
    scheduleRender()
  }

  async function send(): Promise<void> {
    const body = finalText.trim()
    if (!body) {
      errorLine = 'Nothing to send'
      scheduleRender()
      return
    }
    phase = 'sending'
    scheduleRender()
    try {
      if (mode === 'comment') {
        await createComment({ issueId, body })
      } else {
        const thread = state.threads.get(sessionId)
        const target = targetFor(sessionId)
        if (!thread || !target) throw new Error('Session not loaded')
        queueSend(thread.session, target, body, () => {})
      }
      await saveDraft(null)
      await router.back()
    } catch (err) {
      phase = 'review'
      errorLine = (err as Error).message ?? 'Send failed'
      scheduleRender()
    }
  }

  return {
    id: `dictate:${sessionId || issueId}`,
    async mount() {
      await renderPage({
        textObject: [
          textBox({ id: 1, name: 'body', y: 0, h: BODY_H, content: bodyContent(), capture: true, padding: PAD }),
          textBox({ id: 2, name: 'status', y: BODY_H + 2, h: 288 - BODY_H - 2, content: statusContent(), padding: PAD }),
        ],
      })
      mounted = true
      if (phase === 'recording' && !finalText) void beginRecording()
    },
    async onClick() {
      if (phase === 'recording') await enterReview()
      else if (phase === 'review') await send()
    },
    async onScroll(dir) {
      if (phase !== 'review') return
      if (dir === 'up') {
        // Append more speech to the existing draft.
        phase = 'recording'
        scheduleRender()
        await beginRecording()
      } else {
        // Redo from scratch.
        finalText = ''
        interimText = ''
        phase = 'recording'
        scheduleRender()
        await beginRecording()
      }
    },
    async onBack() {
      // double-tap = cancel: stop the mic, keep the persisted draft (it is
      // cleared only on successful send), and allow the pop.
      await abortDictation()
      return true
    },
    onHide() {
      mounted = false
      void abortDictation()
    },
    // Dictation is not restorable mid-flight; restore lands on the thread.
    serialize: () =>
      sessionId
        ? { screen: 'threadView', params: { sessionId } }
        : { screen: 'issueDetail', params: { issueId } },
  }
}
