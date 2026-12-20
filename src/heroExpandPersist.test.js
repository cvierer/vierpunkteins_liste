import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHeroExpandPersistController } from './heroExpandPersist.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('createHeroExpandPersistController', () => {
  it('hält pending, solange nach einem laufenden Flush ein neuer Snapshot wartet', async () => {
    vi.useFakeTimers()
    /** @type {boolean[]} */
    const pendingLog = []
    /** @type {(value?: unknown) => void} */
    let releaseFirst
    const firstGate = new Promise((resolve) => {
      releaseFirst = resolve
    })
    const flushed = []
    const ctrl = createHeroExpandPersistController({
      debounceMs: 50,
      onPending: (pending) => pendingLog.push(pending),
      onFlush: async (snapshot) => {
        flushed.push(snapshot)
        if (flushed.length === 1) await firstGate
      },
    })

    ctrl.schedule({ ib: '1' })
    await vi.advanceTimersByTimeAsync(50)
    expect(flushed).toEqual([{ ib: '1' }])

    ctrl.schedule({ ib: '12' })
    expect(pendingLog.at(-1)).toBe(true)

    releaseFirst()
    await Promise.resolve()
    await vi.runAllTimersAsync()
    expect(flushed).toEqual([{ ib: '1' }, { ib: '12' }])
    expect(pendingLog.at(-1)).toBe(false)
  })

  it('verwirft einen laufenden Flush nach bumpGeneration', async () => {
    vi.useFakeTimers()
    const flushed = []
    const ctrl = createHeroExpandPersistController({
      debounceMs: 20,
      onFlush: async (snapshot, gen) => {
        if (!ctrl.isCurrent(gen)) return
        flushed.push(snapshot)
      },
    })
    ctrl.schedule({ ib: '9' })
    ctrl.bumpGeneration()
    await vi.advanceTimersByTimeAsync(40)
    expect(flushed).toEqual([])
  })
})
