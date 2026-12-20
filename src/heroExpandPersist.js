/**
 * Debounced Persist-Controller für mountHeroExpandBlock.
 * Flushes laufen nacheinander; ein neuer Schedule während eines laufenden
 * Schreibvorgangs bleibt pending und wird danach mit dem neuesten Snapshot
 * ausgeführt.
 */

/**
 * @param {{
 *   debounceMs?: number,
 *   onFlush: (snapshot: unknown, generation: number) => void | Promise<void>,
 *   onPending?: (pending: boolean) => void,
 * }} opts
 */
export function createHeroExpandPersistController(opts) {
  const debounceMs = opts.debounceMs ?? 320
  /** @type {ReturnType<typeof setTimeout> | null} */
  let persistTimer = null
  let persistQueued = false
  /** @type {unknown} */
  let persistNextSnapshot = null
  let persistGeneration = 0
  let persistInFlight = false

  const isPending = () =>
    persistQueued || persistInFlight || persistTimer != null

  const notifyPending = () => {
    opts.onPending?.(isPending())
  }

  const clearTimer = () => {
    if (persistTimer != null) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
  }

  const cancel = () => {
    clearTimer()
    persistQueued = false
    persistNextSnapshot = null
    notifyPending()
  }

  const runFlush = async () => {
    persistTimer = null
    if (persistInFlight) return
    if (!persistQueued || persistNextSnapshot == null) {
      notifyPending()
      return
    }
    const snapshot = persistNextSnapshot
    persistQueued = false
    persistNextSnapshot = null
    persistInFlight = true
    const gen = ++persistGeneration
    notifyPending()
    let flushFailed = false
    try {
      await opts.onFlush(snapshot, gen)
    } catch (_) {
      flushFailed = true
      if (!persistQueued) {
        persistQueued = true
        persistNextSnapshot = snapshot
      }
    } finally {
      persistInFlight = false
      if (persistQueued && persistNextSnapshot != null) {
        persistTimer = setTimeout(() => {
          void runFlush()
        }, flushFailed ? debounceMs : 0)
      }
      notifyPending()
    }
  }

  const flush = () => {
    clearTimer()
    void runFlush()
  }

  const schedule = (snapshot) => {
    persistNextSnapshot = snapshot
    persistQueued = true
    notifyPending()
    clearTimer()
    persistTimer = setTimeout(() => {
      void runFlush()
    }, debounceMs)
  }

  const bumpGeneration = () => {
    persistGeneration += 1
    cancel()
  }

  /** @param {number} gen */
  const isCurrent = (gen) => gen === persistGeneration

  return { schedule, flush, cancel, bumpGeneration, isCurrent }
}
