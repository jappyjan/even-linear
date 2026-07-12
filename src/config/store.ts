// Typed config persisted through the Even App's key-value store.
// Browser localStorage does NOT reliably survive Even App restarts (Flutter
// WebView), so bridge.setLocalStorage/getLocalStorage is the source of truth.
// Outside the Even App (plain browser / simulator dev), we fall back to
// window.localStorage so the phone config page works everywhere.

import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'

export interface AppConfig {
  linearApiKey: string
  sttProvider: 'deepgram'
  sttApiKey: string
  /** Restrict the inbox to one team (team id), empty = all teams. */
  teamId: string
  /** Also show unassigned issues that have agent sessions. */
  includeUnassignedWithSessions: boolean
  quickReplies: string[]
  /** Render agent "thought" activities in the thread view. */
  showThoughts: boolean
  /** battery-saver doubles all poll intervals. */
  pollProfile: 'normal' | 'battery-saver'
}

export const DEFAULT_CONFIG: AppConfig = {
  linearApiKey: '',
  sttProvider: 'deepgram',
  sttApiKey: '',
  teamId: '',
  includeUnassignedWithSessions: true,
  quickReplies: [
    'Yes, proceed.',
    'No.',
    'Looks good, continue.',
    'Stop and wait for me.',
    'Summarize the current status briefly.',
  ],
  showThoughts: false,
  pollProfile: 'normal',
}

const CONFIG_KEY = 'agentlens.config.v1'

let bridgeRef: EvenAppBridge | null = null
let cached: AppConfig | null = null

export function attachConfigBridge(bridge: EvenAppBridge): void {
  bridgeRef = bridge
}

async function readRaw(): Promise<string> {
  if (bridgeRef) {
    try {
      return await bridgeRef.getLocalStorage(CONFIG_KEY)
    } catch {
      // fall through to browser storage
    }
  }
  return window.localStorage.getItem(CONFIG_KEY) ?? ''
}

async function writeRaw(value: string): Promise<void> {
  // Write both: the bridge store is authoritative in the Even App; browser
  // storage keeps dev/simulator sessions working and acts as a warm cache.
  try {
    window.localStorage.setItem(CONFIG_KEY, value)
  } catch {
    // private mode etc. — ignore
  }
  if (bridgeRef) {
    await bridgeRef.setLocalStorage(CONFIG_KEY, value)
  }
}

export async function loadConfig(): Promise<AppConfig> {
  const raw = await readRaw()
  if (!raw) {
    cached = { ...DEFAULT_CONFIG }
    return cached
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AppConfig>
    cached = {
      ...DEFAULT_CONFIG,
      ...parsed,
      quickReplies:
        Array.isArray(parsed.quickReplies) && parsed.quickReplies.length > 0
          ? parsed.quickReplies.filter(q => typeof q === 'string' && q.trim().length > 0)
          : DEFAULT_CONFIG.quickReplies,
    }
  } catch {
    cached = { ...DEFAULT_CONFIG }
  }
  return cached
}

export function getConfig(): AppConfig {
  if (!cached) throw new Error('loadConfig() must run before getConfig()')
  return cached
}

export async function saveConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const next = { ...(cached ?? DEFAULT_CONFIG), ...patch }
  cached = next
  await writeRaw(JSON.stringify(next))
  return next
}

// Unsent dictation drafts get their own key so a WebView teardown mid-review
// can never cost the user a spoken reply.
const DRAFT_KEY = 'agentlens.draft.v1'

export interface Draft {
  targetSessionId: string
  issueId: string
  text: string
  savedAt: number
}

export async function saveDraft(draft: Draft | null): Promise<void> {
  const raw = draft ? JSON.stringify(draft) : ''
  try {
    if (draft) window.localStorage.setItem(DRAFT_KEY, raw)
    else window.localStorage.removeItem(DRAFT_KEY)
  } catch {
    // ignore
  }
  if (bridgeRef) await bridgeRef.setLocalStorage(DRAFT_KEY, raw)
}

export async function loadDraft(): Promise<Draft | null> {
  let raw = ''
  if (bridgeRef) {
    try {
      raw = await bridgeRef.getLocalStorage(DRAFT_KEY)
    } catch {
      raw = ''
    }
  }
  if (!raw) raw = window.localStorage.getItem(DRAFT_KEY) ?? ''
  if (!raw) return null
  try {
    return JSON.parse(raw) as Draft
  } catch {
    return null
  }
}
