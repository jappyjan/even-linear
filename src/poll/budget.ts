// Token bucket guarding Linear's 2,500 requests/hour API-key limit.
// Filled to 80% of the real limit so user-initiated actions always have room.

const HOURLY_LIMIT = 2500
const RESERVE_RATIO = 0.2

export class RequestBudget {
  private tokens: number
  private readonly capacity: number
  private readonly refillPerMs: number
  private lastRefill: number

  constructor() {
    this.capacity = HOURLY_LIMIT * (1 - RESERVE_RATIO)
    this.tokens = this.capacity
    this.refillPerMs = this.capacity / 3_600_000
    this.lastRefill = Date.now()
  }

  private refill(): void {
    const now = Date.now()
    this.tokens = Math.min(this.capacity, this.tokens + (now - this.lastRefill) * this.refillPerMs)
    this.lastRefill = now
  }

  /** Take a token for a background poll. Returns false when the bucket is dry. */
  tryTake(): boolean {
    this.refill()
    if (this.tokens < 1) return false
    this.tokens -= 1
    return true
  }
}
