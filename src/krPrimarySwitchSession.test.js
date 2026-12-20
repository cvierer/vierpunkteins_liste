import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  KR_FIRST_SLOT_KIND,
  HERO_INI_NEG_ANG_MODE,
} from './krCounters.js'
import {
  clearKrPrimarySwitchSession,
  awaitKrPrimarySwitchIdle,
  enqueueKrPrimarySwitchStep,
  getKrPrimarySwitchSessionKey,
  hasActiveKrPrimarySwitchSessions,
  processKrPrimarySwitchQueue,
  registerKrPrimarySwitchComplete,
} from './krPrimarySwitchSession.js'
import {
  noteDeferredRenderListItems,
  registerKrSlotPatchRenderFlush,
} from './krSlotPatchGate.js'

describe('krPrimarySwitchSession', () => {
  const itemId = 'token-1'
  const key = getKrPrimarySwitchSessionKey(itemId, null)
  const baseMeta = { [KR_FIRST_SLOT_KIND]: 'ang' }

  beforeEach(() => {
    clearKrPrimarySwitchSession(key)
  })

  it('enqueueKrPrimarySwitchStep zyklisiert AN → S.R.A. → UO', () => {
    expect(
      enqueueKrPrimarySwitchStep(key, 'next', {
        itemId,
        linkId: null,
        startKind: 'ang',
        baseMeta,
        canConvertToUo: true,
      })?.targetKind
    ).toBe('sra')
    expect(
      enqueueKrPrimarySwitchStep(key, 'next', {
        itemId,
        linkId: null,
        startKind: 'ang',
        baseMeta,
        canConvertToUo: true,
      })?.targetKind
    ).toBe('uo')
    expect(
      enqueueKrPrimarySwitchStep(key, 'next', {
        itemId,
        linkId: null,
        startKind: 'ang',
        baseMeta,
        canConvertToUo: true,
      })?.targetKind
    ).toBe('ang')
    expect(hasActiveKrPrimarySwitchSessions()).toBe(true)
  })

  it('überspringt UO wenn canConvertToUo false (lh+next → ang)', () => {
    const step = enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'lh',
      baseMeta: { [KR_FIRST_SLOT_KIND]: 'lh' },
      canConvertToUo: false,
    })
    expect(step?.targetKind).toBe('ang')
    expect(hasActiveKrPrimarySwitchSessions()).toBe(true)
  })

  it('überspringt UO bei prev von ang wenn canConvertToUo false (ang+prev → sra)', () => {
    const step = enqueueKrPrimarySwitchStep(key, 'prev', {
      itemId,
      linkId: null,
      startKind: 'ang',
      baseMeta: { [KR_FIRST_SLOT_KIND]: 'ang' },
      canConvertToUo: false,
    })
    expect(step?.targetKind).toBe('sra')
  })

  it('plant über session.virtualKind statt frischem startKind bei pending dirs', () => {
    enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'ang',
      baseMeta: { [KR_FIRST_SLOT_KIND]: 'ang' },
      canConvertToUo: true,
    })

    const step = enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'sra',
      baseMeta: { [KR_FIRST_SLOT_KIND]: 'sra' },
      canConvertToUo: true,
    })

    expect(step?.targetKind).toBe('uo')
  })

  it('iniLocked überspringt AN im Zyklus', () => {
    const iniLockedMeta = {
      initiative: '-1',
      [HERO_INI_NEG_ANG_MODE]: 'no',
      [KR_FIRST_SLOT_KIND]: 'uo',
    }
    const step = enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'uo',
      baseMeta: iniLockedMeta,
      canConvertToUo: true,
    })
    expect(step?.targetKind).toBe('sra')
  })

  it('processKrPrimarySwitchQueue leert Session nach Erfolg', async () => {
    enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'ang',
      baseMeta,
      canConvertToUo: true,
    })

    const patchFn = vi.fn(async () => ({
      applied: true,
      nextKind: /** @type {const} */ ('sra'),
    }))

    await processKrPrimarySwitchQueue(key, { patchFn })

    expect(patchFn).toHaveBeenCalledOnce()
    expect(hasActiveKrPrimarySwitchSessions()).toBe(false)
  })

  it('processKrPrimarySwitchQueue ruft am Ende force-flush und Complete-Callback auf', async () => {
    const flushed = vi.fn()
    const completed = vi.fn()
    registerKrSlotPatchRenderFlush(flushed)
    registerKrPrimarySwitchComplete(completed)
    noteDeferredRenderListItems([{ id: 'flush-me' }])

    enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'ang',
      baseMeta,
      canConvertToUo: true,
    })

    const patchFn = vi.fn(async () => ({
      applied: true,
      nextKind: /** @type {const} */ ('sra'),
    }))

    await processKrPrimarySwitchQueue(key, { patchFn })

    expect(hasActiveKrPrimarySwitchSessions()).toBe(false)
    expect(flushed).toHaveBeenCalledOnce()
    expect(flushed.mock.calls[0][0]?.[0]?.id).toBe('flush-me')
    expect(completed).toHaveBeenCalledOnce()
  })

  it('awaitKrPrimarySwitchIdle wartet bis Queue leer', async () => {
    enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'ang',
      baseMeta,
      canConvertToUo: true,
    })

    const patchFn = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return {
        applied: true,
        nextKind: /** @type {const} */ ('sra'),
      }
    })

    void processKrPrimarySwitchQueue(key, { patchFn })
    expect(hasActiveKrPrimarySwitchSessions()).toBe(true)
    await awaitKrPrimarySwitchIdle(key)
    expect(hasActiveKrPrimarySwitchSessions()).toBe(false)
  })

  it('processKrPrimarySwitchQueue bei Fehler leert Session', async () => {
    enqueueKrPrimarySwitchStep(key, 'next', {
      itemId,
      linkId: null,
      startKind: 'ang',
      baseMeta,
      canConvertToUo: true,
    })
    const onFailure = vi.fn()
    const patchFn = vi.fn(async () => ({ applied: false, nextKind: 'ang' }))

    await processKrPrimarySwitchQueue(key, { patchFn, onFailure })

    expect(onFailure).toHaveBeenCalledOnce()
    expect(hasActiveKrPrimarySwitchSessions()).toBe(false)
  })
})
