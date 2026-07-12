// Generic list-menu screen: a header line + a native list container.
// Native lists scroll in firmware; click reports the selected index.
// Lists can't update in place — content changes require a full mount().

import { listBox, textBox, renderPage } from '../containers'
import type { Screen } from './types'

export interface MenuScreenOpts {
  id: string
  header: () => string
  items: () => string[]
  onPick: (index: number, name: string | undefined) => void | Promise<void>
  onShow?: () => void
  onHide?: () => void
  serialize: () => { screen: string; params: Record<string, unknown> }
  /** Extra footer line under the list (status/hints). */
  footer?: () => string
}

const HEADER_H = 34
const FOOTER_H = 30

export function createMenuScreen(opts: MenuScreenOpts): Screen & { remount(): Promise<void> } {
  const hasFooter = !!opts.footer
  const listH = 288 - HEADER_H - (hasFooter ? FOOTER_H : 0)

  const screen = {
    id: opts.id,

    async mount() {
      const items = opts.items()
      const page = {
        textObject: [
          textBox({ id: 1, name: 'hdr', y: 0, h: HEADER_H, content: opts.header(), padding: 4 }),
          ...(hasFooter
            ? [textBox({ id: 3, name: 'ftr', y: 288 - FOOTER_H, h: FOOTER_H, content: opts.footer!(), padding: 4 })]
            : []),
        ],
        listObject: [
          listBox({
            id: 2,
            name: 'menu',
            y: HEADER_H,
            h: listH,
            items: items.length ? items : ['(empty)'],
            capture: true,
          }),
        ],
      }
      await renderPage(page)
    },

    async remount() {
      await this.mount()
    },

    async onSelect(index: number, name: string | undefined) {
      const items = opts.items()
      if (!items.length) return
      if (index < 0 || index >= items.length) return
      await opts.onPick(index, name)
    },

    onShow: opts.onShow,
    onHide: opts.onHide,
    serialize: opts.serialize,
  }
  return screen
}
