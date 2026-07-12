// Background persistence across the Even App's headless-WebView migration.
//
// Host protocol (per the official background-state skill): before backgrounding
// the host calls window.__getStateSnapshot() and later replays it into the new
// WebView via window.__restoreState(snapshot). SDK 0.0.12 does not yet export
// setBackgroundState/onBackgroundRestore helpers, so we register the window
// hooks ourselves — chaining any pre-existing hook defensively in case a future
// SDK version installs its own.
//
// Policy: snapshot NAVIGATION + DRAFT only, never data. All entity data is
// refetchable; screens remount in loading state and the pollers backfill.

type Exporter = () => unknown
type Restorer = (saved: unknown) => void

const exporters = new Map<string, Exporter>()
const restorers = new Map<string, Restorer>()

export function registerSnapshotKey(key: string, exporter: Exporter, restorer: Restorer): void {
  exporters.set(key, exporter)
  restorers.set(key, restorer)
}

declare global {
  interface Window {
    __getStateSnapshot?: () => string
    __restoreState?: (snapshot: string) => void
  }
}

export function installSnapshotHooks(onRestored: () => void): void {
  const prevGet = window.__getStateSnapshot
  const prevRestore = window.__restoreState

  window.__getStateSnapshot = () => {
    const out: Record<string, unknown> = {}
    if (prevGet) {
      try {
        Object.assign(out, JSON.parse(prevGet()))
      } catch {
        // previous hook returned non-JSON — ignore
      }
    }
    for (const [key, exporter] of exporters) {
      try {
        out[key] = exporter()
      } catch (err) {
        console.warn(`snapshot exporter ${key} failed:`, err)
      }
    }
    return JSON.stringify(out)
  }

  window.__restoreState = (snapshot: string) => {
    prevRestore?.(snapshot)
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(snapshot)
    } catch {
      return
    }
    for (const [key, restorer] of restorers) {
      if (key in parsed) {
        try {
          restorer(parsed[key])
        } catch (err) {
          console.warn(`snapshot restorer ${key} failed:`, err)
        }
      }
    }
    onRestored()
  }
}
