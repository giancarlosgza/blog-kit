/**
 * Fixed-window counter kept in memory. The admin runs as one Node process (`node-server` preset
 * in one container), so there is no shared store to coordinate; a restart simply resets the windows.
 */
export function createRateLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const windows = new Map<string, { count: number, resetAt: number }>()
  const MAX_KEYS = 5000

  /** `true` while the key is within its limit; each call counts. */
  return function allow(key: string): boolean {
    const time = now()
    const current = windows.get(key)
    if (!current || current.resetAt <= time) {
      if (windows.size >= MAX_KEYS) {
        for (const [candidate, window] of windows) {
          if (window.resetAt <= time)
            windows.delete(candidate)
        }
        // Still full of live windows: drop the oldest key instead of growing without bound
        if (windows.size >= MAX_KEYS)
          windows.delete(windows.keys().next().value!)
      }
      windows.set(key, { count: 1, resetAt: time + windowMs })
      return true
    }
    current.count += 1
    return current.count <= limit
  }
}

export type RateLimiter = ReturnType<typeof createRateLimiter>
