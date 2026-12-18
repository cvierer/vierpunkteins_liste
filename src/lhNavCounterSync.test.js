import { describe, expect, it } from 'vitest'
import { LH_MAX, LH_REM } from './lhMeta.js'
import {
  decideLhCounterNavAction,
  shouldRemountLhRunningCounter,
} from './lhNavCounterSync.js'

describe('shouldRemountLhRunningCounter', () => {
  it('false ohne laufende L.H.', () => {
    expect(
      shouldRemountLhRunningCounter(
        { [LH_MAX]: 3, [LH_REM]: 0 },
        false
      )
    ).toBe(false)
  })

  it('false wenn readOnly-Counter bereits aktiv', () => {
    expect(
      shouldRemountLhRunningCounter(
        { [LH_MAX]: 3, [LH_REM]: 2 },
        true
      )
    ).toBe(false)
  })

  it('true nach L.H.-Start ohne readOnly-Counter (Setup-Feld)', () => {
    expect(
      shouldRemountLhRunningCounter(
        { [LH_MAX]: 3, [LH_REM]: 3 },
        false
      )
    ).toBe(true)
  })

  it('false bei max=0 auch mit rem>0', () => {
    expect(
      shouldRemountLhRunningCounter({ [LH_MAX]: 0, [LH_REM]: 1 }, false)
    ).toBe(false)
  })
})

describe('decideLhCounterNavAction', () => {
  const setupMeta = { [LH_MAX]: 0, [LH_REM]: 0 }
  const runningMeta = { [LH_MAX]: 4, [LH_REM]: 3 }

  it('Setup-L.H.: fehlendes Kästchen → remount', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: setupMeta,
        isSetupKindLh: true,
        canEdit: true,
        primaryLadungAllowed: false,
        hasCounter: false,
        hasReadOnlyCounter: false,
        hasPlayBtn: false,
        hasAbortBtn: false,
      })
    ).toBe('remount')
  })

  it('Setup-L.H.: Nav wechselt auf Heldenzeile (readOnly→editierbar + Play) → remount', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: setupMeta,
        isSetupKindLh: true,
        canEdit: true,
        primaryLadungAllowed: true,
        hasCounter: true,
        hasReadOnlyCounter: true,
        hasPlayBtn: false,
        hasAbortBtn: false,
      })
    ).toBe('remount')
  })

  it('Setup-L.H.: bereits editierbar + Play auf aktiver Zeile → noop (kein Fokusverlust)', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: setupMeta,
        isSetupKindLh: true,
        canEdit: true,
        primaryLadungAllowed: true,
        hasCounter: true,
        hasReadOnlyCounter: false,
        hasPlayBtn: true,
        hasAbortBtn: false,
      })
    ).toBe('noop')
  })

  it('Setup-L.H.: Nav verlässt Heldenzeile (editierbar+Play → readOnly) → remount', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: setupMeta,
        isSetupKindLh: true,
        canEdit: true,
        primaryLadungAllowed: false,
        hasCounter: true,
        hasReadOnlyCounter: false,
        hasPlayBtn: true,
        hasAbortBtn: false,
      })
    ).toBe('remount')
  })

  it('laufende L.H.: readOnly-Widget aktiv → patch', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: runningMeta,
        isSetupKindLh: true,
        canEdit: true,
        primaryLadungAllowed: true,
        hasCounter: true,
        hasReadOnlyCounter: true,
        hasPlayBtn: false,
        hasAbortBtn: true,
      })
    ).toBe('patch')
  })

  it('laufende L.H.: suppressedByLhEnd mit vorhandenem Kästchen → remount (leeren)', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: runningMeta,
        isSetupKindLh: true,
        canEdit: true,
        primaryLadungAllowed: true,
        hasCounter: true,
        hasReadOnlyCounter: true,
        hasPlayBtn: false,
        hasAbortBtn: true,
        suppressedByLhEnd: true,
      })
    ).toBe('remount')
  })

  it('kein L.H.: veraltetes Kästchen im DOM → remount (aufräumen)', () => {
    expect(
      decideLhCounterNavAction({
        trackerMeta: setupMeta,
        isSetupKindLh: false,
        canEdit: true,
        primaryLadungAllowed: false,
        hasCounter: true,
        hasReadOnlyCounter: true,
        hasPlayBtn: false,
        hasAbortBtn: false,
      })
    ).toBe('remount')
  })
})
