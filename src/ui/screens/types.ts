// Screen contract for the glasses navigation stack.
//
// Gesture convention across the whole app:
//   scroll        -> move list selection (native) / page text
//   click         -> confirm / open selected
//   double-click  -> back; at stack root -> system exit dialog

export interface Screen {
  readonly id: string
  /** Full page render (rebuild — the one allowed flicker, on transitions). */
  mount(): Promise<void>
  /** List item chosen (click on a list container). */
  onSelect?(index: number, name: string | undefined): void | Promise<void>
  /** Click while a text container captures events. */
  onClick?(): void | Promise<void>
  /** Scroll while a text container captures events. */
  onScroll?(direction: 'up' | 'down'): void | Promise<void>
  /** Called before pop/push away. Return false to swallow the back gesture. */
  onBack?(): boolean | Promise<boolean>
  /** Periodic data refresh hook — register/unregister poll tasks here. */
  onShow?(): void
  onHide?(): void
  /** Serializable route state for background snapshot/restore. */
  serialize(): { screen: string; params: Record<string, unknown> }
}

export type ScreenFactory = (params: Record<string, unknown>) => Screen
