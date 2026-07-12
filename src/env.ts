// Where are we running?
//   glasses  — inside the Even App with a bridge and a connected G2: run the
//              glasses UI (the phone screen shows a mirror + config).
//   phone    — inside the Even App (or a plain browser / simulator page)
//              without glasses rendering: show the config page only.
//
// The WebView always renders the DOM on the phone; "glasses mode" just means
// the bridge accepted our startup page. Both UIs coexist: config is always
// reachable on the phone screen.

import { waitForEvenAppBridge, type EvenAppBridge } from '@evenrealities/even_hub_sdk'

const BRIDGE_WAIT_MS = 3000

export async function detectBridge(): Promise<EvenAppBridge | null> {
  const result = await Promise.race([
    waitForEvenAppBridge(),
    new Promise<null>(r => setTimeout(() => r(null), BRIDGE_WAIT_MS)),
  ])
  return result
}
