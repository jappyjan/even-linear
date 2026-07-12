// Priority polling loop. Screens register tasks; the scheduler runs each at
// its interval while the app is foregrounded, inside the request budget, and
// doubles all intervals after a rate-limit response (exponential backoff,
// reset after an hour of good behavior).

import { getRateInfo } from '../linear/gql'
import { RequestBudget } from './budget'

export interface PollTask {
  id: string
  intervalMs: number
  run: () => Promise<void>
}

const TICK_MS = 1000
const BACKOFF_RESET_MS = 3_600_000

export class PollScheduler {
  private tasks = new Map<string, PollTask & { lastRun: number; running: boolean }>()
  private timer: number | null = null
  private budget = new RequestBudget()
  private backoffFactor = 1
  private backoffSince = 0
  /** battery-saver profile multiplies every interval. */
  profileFactor = 1
  /** Temporary fast-poll windows (e.g. right after sending a prompt): taskId -> expiry epoch-ms. */
  private tightUntil = new Map<string, number>()

  register(task: PollTask): void {
    this.tasks.set(task.id, { ...task, lastRun: 0, running: false })
  }

  unregister(id: string): void {
    this.tasks.delete(id)
    this.tightUntil.delete(id)
  }

  /** Poll `id` at `intervalMs` for the next `durationMs` regardless of its normal interval. */
  tighten(id: string, intervalMs: number, durationMs: number): void {
    this.tightUntil.set(id, Date.now() + durationMs)
    const t = this.tasks.get(id)
    if (t) t.lastRun = Math.min(t.lastRun, Date.now() - intervalMs)
  }

  /** Run a task immediately on the next tick. */
  kick(id: string): void {
    const t = this.tasks.get(id)
    if (t) t.lastRun = 0
  }

  start(): void {
    if (this.timer !== null) return
    this.timer = window.setInterval(() => this.tick(), TICK_MS)
  }

  pause(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private effectiveInterval(task: PollTask, now: number): number {
    const tight = this.tightUntil.get(task.id)
    if (tight !== undefined) {
      if (now < tight) return 2000 * this.backoffFactor
      this.tightUntil.delete(task.id)
    }
    return task.intervalMs * this.backoffFactor * this.profileFactor
  }

  private tick(): void {
    const now = Date.now()

    if (this.backoffFactor > 1 && now - this.backoffSince > BACKOFF_RESET_MS) {
      this.backoffFactor = 1
    }
    const rateInfo = getRateInfo()
    if (rateInfo.lastRatelimitedAt && now - rateInfo.lastRatelimitedAt < 60_000 && this.backoffFactor === 1) {
      this.backoffFactor = 2
      this.backoffSince = now
    }

    for (const task of this.tasks.values()) {
      if (task.running) continue
      if (now - task.lastRun < this.effectiveInterval(task, now)) continue
      if (!this.budget.tryTake()) return
      task.lastRun = now
      task.running = true
      task
        .run()
        .catch(err => {
          if ((err as { ratelimited?: boolean }).ratelimited) {
            this.backoffFactor = Math.min(8, this.backoffFactor * 2)
            this.backoffSince = Date.now()
          }
          console.warn(`poll task ${task.id} failed:`, err)
        })
        .finally(() => {
          task.running = false
        })
    }
  }
}

export const scheduler = new PollScheduler()
