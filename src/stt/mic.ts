// Glasses microphone → STT session plumbing.
// audioControl(true) starts the mic; PCM frames arrive as audioEvent on the
// app-wide onEvenHubEvent stream. main.ts routes frames here.

import { AudioInputSource, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { getConfig } from '../config/store'
import { createDeepgramEngine } from './deepgram'
import type { SttSession, SttSnapshot } from './engine'

let bridgeRef: EvenAppBridge | null = null
let active: SttSession | null = null

export function attachMicBridge(bridge: EvenAppBridge): void {
  bridgeRef = bridge
}

/** Called by main.ts for every audioEvent frame. */
export function feedPcm(chunk: Uint8Array): void {
  active?.sendPcm(chunk)
}

export function isDictating(): boolean {
  return active !== null
}

export async function startDictation(
  onSnapshot: (snap: SttSnapshot) => void,
  onError: (err: unknown) => void,
): Promise<void> {
  if (!bridgeRef) throw new Error('mic bridge not attached')
  if (active) throw new Error('dictation already running')
  const cfg = getConfig()
  const engine = createDeepgramEngine(cfg.sttApiKey)
  active = await engine.start(onSnapshot, err => {
    onError(err)
    void stopMicOnly()
    active = null
  })
  const ok = await bridgeRef.audioControl(true, AudioInputSource.Glasses)
  if (!ok) {
    active.abort()
    active = null
    throw new Error('Could not open the glasses microphone')
  }
}

async function stopMicOnly(): Promise<void> {
  try {
    await bridgeRef?.audioControl(false)
  } catch {
    // mic already off
  }
}

/** Stop recording and resolve the final transcript. */
export async function stopDictation(): Promise<string> {
  if (!active) return ''
  await stopMicOnly()
  const session = active
  active = null
  return session.stop()
}

export async function abortDictation(): Promise<void> {
  if (!active) return
  await stopMicOnly()
  active.abort()
  active = null
}
