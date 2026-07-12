// Navigation stack + the app's single onEvenHubEvent subscription.
//
// Event routing quirks (from the official handle-input skill):
//   - scroll gestures arrive via event.textEvent (types 1/2) when a text
//     container captures events; list scrolling is native and silent
//   - clicks + double-clicks + lifecycle arrive via event.sysEvent
//   - list item selection arrives via event.listEvent.currentSelectItemIndex
//   - protobuf omits zero values: CLICK_EVENT (0) and index 0 arrive as
//     undefined — always coalesce with ?? 0

import { OsEventTypeList, type EvenAppBridge } from '@evenrealities/even_hub_sdk'
import { exitApp } from './containers'
import type { Screen, ScreenFactory } from './screens/types'

const factories = new Map<string, ScreenFactory>()

export function registerScreen(name: string, factory: ScreenFactory): void {
  factories.set(name, factory)
}

class Router {
  private stack: Screen[] = []
  private unsubscribe: (() => void) | null = null
  private navigating = Promise.resolve()

  get current(): Screen | null {
    return this.stack[this.stack.length - 1] ?? null
  }

  get depth(): number {
    return this.stack.length
  }

  attach(bridge: EvenAppBridge, onLifecycle: (type: OsEventTypeList) => void): void {
    this.unsubscribe?.()
    this.unsubscribe = bridge.onEvenHubEvent(event => {
      // Audio frames are handled by the STT engine via its own subscription.
      if (event.audioEvent) return

      if (event.listEvent) {
        const idx = event.listEvent.currentSelectItemIndex ?? 0
        const name = event.listEvent.currentSelectItemName
        const type = event.listEvent.eventType ?? 0
        if (type === OsEventTypeList.CLICK_EVENT) {
          void this.current?.onSelect?.(idx, name)
        }
        return
      }

      if (event.textEvent) {
        const type = event.textEvent.eventType ?? 0
        if (type === OsEventTypeList.SCROLL_TOP_EVENT) void this.current?.onScroll?.('up')
        else if (type === OsEventTypeList.SCROLL_BOTTOM_EVENT) void this.current?.onScroll?.('down')
        else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) void this.back()
        return
      }

      if (event.sysEvent) {
        const type = event.sysEvent.eventType ?? 0
        switch (type) {
          case OsEventTypeList.CLICK_EVENT:
            void this.current?.onClick?.()
            break
          case OsEventTypeList.DOUBLE_CLICK_EVENT:
            void this.back()
            break
          case OsEventTypeList.FOREGROUND_ENTER_EVENT:
          case OsEventTypeList.FOREGROUND_EXIT_EVENT:
          case OsEventTypeList.ABNORMAL_EXIT_EVENT:
          case OsEventTypeList.SYSTEM_EXIT_EVENT:
            onLifecycle(type)
            break
        }
      }
    })
  }

  detach(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  private enqueueNav(job: () => Promise<void>): Promise<void> {
    this.navigating = this.navigating.then(job, job)
    return this.navigating
  }

  push(screen: Screen): Promise<void> {
    return this.enqueueNav(async () => {
      this.current?.onHide?.()
      this.stack.push(screen)
      await screen.mount()
      screen.onShow?.()
    })
  }

  /** Replace the top screen without growing the stack. */
  replace(screen: Screen): Promise<void> {
    return this.enqueueNav(async () => {
      const top = this.stack.pop()
      top?.onHide?.()
      this.stack.push(screen)
      await screen.mount()
      screen.onShow?.()
    })
  }

  back(): Promise<void> {
    return this.enqueueNav(async () => {
      const top = this.current
      if (top?.onBack) {
        const handled = !(await top.onBack())
        if (handled) return
      }
      if (this.stack.length <= 1) {
        // Root screen: double-tap opens the system exit dialog. Don't clean
        // up here — the user may cancel; SYSTEM_EXIT_EVENT does the cleanup.
        await exitApp(true)
        return
      }
      const popped = this.stack.pop()
      popped?.onHide?.()
      const revealed = this.current
      if (revealed) {
        await revealed.mount()
        revealed.onShow?.()
      }
    })
  }

  /** Re-render the top screen (e.g. after foreground re-entry). */
  refresh(): Promise<void> {
    return this.enqueueNav(async () => {
      await this.current?.mount()
    })
  }

  /** Reset to a fresh stack (startup / snapshot restore). */
  async reset(screens: Screen[]): Promise<void> {
    return this.enqueueNav(async () => {
      for (const s of this.stack) s.onHide?.()
      this.stack = screens
      const top = this.current
      if (top) {
        await top.mount()
        top.onShow?.()
      }
    })
  }

  serialize(): Array<{ screen: string; params: Record<string, unknown> }> {
    return this.stack.map(s => s.serialize())
  }

  restore(routes: Array<{ screen: string; params: Record<string, unknown> }>): Screen[] {
    const screens: Screen[] = []
    for (const r of routes) {
      const factory = factories.get(r.screen)
      if (factory) screens.push(factory(r.params))
    }
    return screens
  }
}

export const router = new Router()
