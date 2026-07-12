// Read-only paginated text screen (issue descriptions etc.).
// Scroll pages, click = next page, double-click = back.

import { renderPage, textBox } from '../containers'
import { markdownToGlasses } from '../markdown'
import { paginate } from '../paginate'
import { upgradeText } from '../containers'
import type { Screen } from './types'

const BODY_H = 250
const PAD = 4

export function createTextPagesScreen(params: Record<string, unknown>): Screen {
  const title = String(params.title ?? '')
  const body = String(params.body ?? '')
  const backScreen = String(params.screen ?? 'inbox')
  const backParams = (params.params ?? {}) as Record<string, unknown>

  const pages = paginate(markdownToGlasses(body), { width: 576 - 2 * PAD, height: BODY_H - 2 * PAD })
  let page = 0
  let mounted = false

  const footer = () => `${title}  ·  ${page + 1}/${pages.length}`

  async function show(next: number): Promise<void> {
    if (next < 0 || next >= pages.length || next === page) return
    page = next
    await upgradeText(1, 'body', pages[page])
    await upgradeText(2, 'ftr', footer())
  }

  return {
    id: 'textPages',
    async mount() {
      await renderPage({
        textObject: [
          textBox({ id: 1, name: 'body', y: 0, h: BODY_H, content: pages[page], capture: true, padding: PAD }),
          textBox({ id: 2, name: 'ftr', y: BODY_H + 4, h: 288 - BODY_H - 4, content: footer(), padding: PAD }),
        ],
      })
      mounted = true
    },
    async onClick() {
      if (!mounted) return
      await show(page + 1 < pages.length ? page + 1 : 0)
    },
    async onScroll(dir) {
      await show(dir === 'up' ? page - 1 : page + 1)
    },
    serialize: () => ({
      screen: backScreen,
      params: backParams,
    }),
  }
}
