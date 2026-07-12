// Helpers over the SDK's container API.
//
// Platform rules baked in here (from the official glasses-ui skill):
//   - 576x288 canvas, max 12 containers/page, max 8 text/list, max 4 image
//   - exactly ONE container per page with isEventCapture: 1
//   - containerName <= 16 chars, unique per page
//   - content <= 1000 chars on create/rebuild, <= 2000 on upgrade
//   - all bridge calls serialized + wrapped in a timeout (BLE can hang ~30s)

import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { createSerialQueue, withTimeout } from '../util/async'

export const SCREEN_W = 576
export const SCREEN_H = 288
export const CREATE_CONTENT_MAX = 1000
export const UPGRADE_CONTENT_MAX = 2000
export const LIST_MAX_ITEMS = 20
export const LIST_ITEM_MAX_CHARS = 64

const BLE_CALL_TIMEOUT_MS = 8000

let bridgeRef: EvenAppBridge | null = null
const enqueue = createSerialQueue()

export function attachUiBridge(bridge: EvenAppBridge): void {
  bridgeRef = bridge
}

function bridge(): EvenAppBridge {
  if (!bridgeRef) throw new Error('UI bridge not attached')
  return bridgeRef
}

export interface PageSpec {
  textObject?: TextContainerProperty[]
  listObject?: ListContainerProperty[]
}

function countContainers(page: PageSpec): number {
  return (page.textObject?.length ?? 0) + (page.listObject?.length ?? 0)
}

function clampContents(page: PageSpec): void {
  for (const t of page.textObject ?? []) {
    if (t.content && t.content.length > CREATE_CONTENT_MAX) {
      t.content = t.content.slice(0, CREATE_CONTENT_MAX - 1) + '…'
    }
    if (!t.content) t.content = ' ' // empty content is rejected by the firmware
  }
}

let startupDone = false

/** First render must use createStartUpPageContainer; everything after rebuilds. */
export async function renderPage(page: PageSpec): Promise<void> {
  clampContents(page)
  const total = countContainers(page)
  await enqueue(async () => {
    if (!startupDone) {
      const result = await withTimeout(
        bridge().createStartUpPageContainer(
          new CreateStartUpPageContainer({ containerTotalNum: total, ...page }),
        ),
        BLE_CALL_TIMEOUT_MS,
        'createStartUpPageContainer',
      )
      if (result !== 0) throw new Error(`createStartUpPageContainer failed: ${result}`)
      startupDone = true
      return
    }
    const ok = await withTimeout(
      bridge().rebuildPageContainer(
        new RebuildPageContainer({ containerTotalNum: total, ...page }),
      ),
      BLE_CALL_TIMEOUT_MS,
      'rebuildPageContainer',
    )
    if (!ok) throw new Error('rebuildPageContainer failed')
  })
}

/** Flicker-free in-place text update. containerID/Name must match exactly. */
export async function upgradeText(
  containerID: number,
  containerName: string,
  content: string,
): Promise<void> {
  const clamped =
    content.length > UPGRADE_CONTENT_MAX
      ? content.slice(0, UPGRADE_CONTENT_MAX - 1) + '…'
      : content || ' '
  await enqueue(() =>
    withTimeout(
      bridge().textContainerUpgrade(
        new TextContainerUpgrade({ containerID, containerName, content: clamped }),
      ),
      BLE_CALL_TIMEOUT_MS,
      'textContainerUpgrade',
    ),
  )
}

export async function exitApp(confirm: boolean): Promise<void> {
  await enqueue(() =>
    withTimeout(bridge().shutDownPageContainer(confirm ? 1 : 0), BLE_CALL_TIMEOUT_MS, 'shutDown'),
  )
}

// ── Building blocks ─────────────────────────────────────────────────────────

export function textBox(opts: {
  id: number
  name: string
  x?: number
  y?: number
  w?: number
  h?: number
  content: string
  capture?: boolean
  border?: number
  padding?: number
}): TextContainerProperty {
  return new TextContainerProperty({
    xPosition: opts.x ?? 0,
    yPosition: opts.y ?? 0,
    width: opts.w ?? SCREEN_W,
    height: opts.h ?? SCREEN_H,
    borderWidth: opts.border ?? 0,
    borderColor: 8,
    borderRadius: 0,
    paddingLength: opts.padding ?? 4,
    containerID: opts.id,
    containerName: opts.name.slice(0, 16),
    content: opts.content || ' ',
    isEventCapture: opts.capture ? 1 : 0,
  })
}

export function listBox(opts: {
  id: number
  name: string
  x?: number
  y?: number
  w?: number
  h?: number
  items: string[]
  capture?: boolean
}): ListContainerProperty {
  const items = opts.items
    .slice(0, LIST_MAX_ITEMS)
    .map(i => (i.length > LIST_ITEM_MAX_CHARS ? i.slice(0, LIST_ITEM_MAX_CHARS - 1) + '…' : i))
  return new ListContainerProperty({
    xPosition: opts.x ?? 0,
    yPosition: opts.y ?? 0,
    width: opts.w ?? SCREEN_W,
    height: opts.h ?? SCREEN_H,
    borderWidth: 0,
    borderColor: 8,
    borderRadius: 0,
    paddingLength: 2,
    containerID: opts.id,
    containerName: opts.name.slice(0, 16),
    isEventCapture: opts.capture ? 1 : 0,
    itemContainer: new ListItemContainerProperty({
      itemCount: items.length,
      itemWidth: 0, // auto-fill container width
      isItemSelectBorderEn: 1,
      itemName: items,
    }),
  })
}
