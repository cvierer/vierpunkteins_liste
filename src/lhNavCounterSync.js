import { isLhActive, readLhState } from './lhMeta.js'

/**
 * Ob ein laufender L.H.-Counter das readOnly 1/x-Widget braucht (statt Setup-Feld).
 *
 * @param {unknown} trackerMeta
 * @param {boolean} hasReadOnlyCounter
 */
export function shouldRemountLhRunningCounter(trackerMeta, hasReadOnlyCounter) {
  const st = readLhState(trackerMeta)
  if (!(st.max > 0) || !isLhActive(trackerMeta)) return false
  return !hasReadOnlyCounter
}

/**
 * Entscheidet, ob `.init-col-lh` bei inkrementeller Navigation neu aufgebaut
 * (`syncLhAbwContainer`), nur gepatcht (`patchLhNavVisualsInRow`) oder
 * unverändert gelassen wird.
 *
 * Deckt neben laufender L.H. (`max > 0`) auch das Setup-Kästchen (`kind = 'lh'`,
 * `max === 0`) ab: fehlendes Kästchen mounten, Editierbarkeit/Play-Overlay bei
 * Nav-Wechsel auf/von der Heldenzeile aktualisieren, veraltete Widgets leeren.
 *
 * @param {{
 *   trackerMeta: unknown,
 *   isSetupKindLh: boolean,
 *   canEdit: boolean,
 *   primaryLadungAllowed: boolean,
 *   hasCounter: boolean,
 *   hasReadOnlyCounter: boolean,
 *   hasPlayBtn: boolean,
 *   hasAbortBtn: boolean,
 *   suppressedByLhEnd?: boolean,
 * }} state
 * @returns {'remount' | 'patch' | 'noop'}
 */
export function decideLhCounterNavAction(state) {
  const {
    trackerMeta,
    isSetupKindLh,
    canEdit,
    primaryLadungAllowed,
    hasCounter,
    hasReadOnlyCounter,
    hasPlayBtn,
    hasAbortBtn,
    suppressedByLhEnd = false,
  } = state
  const st = readLhState(trackerMeta)
  const lhActiveNow = st.max > 0 && isLhActive(trackerMeta)

  if (lhActiveNow) {
    if (suppressedByLhEnd) {
      return hasCounter ? 'remount' : 'patch'
    }
    if (shouldRemountLhRunningCounter(trackerMeta, hasReadOnlyCounter)) {
      return 'remount'
    }
    return 'patch'
  }

  if (isSetupKindLh) {
    const expectedReadOnly = !canEdit || !primaryLadungAllowed
    const expectedPlayBtn = Boolean(canEdit && primaryLadungAllowed)
    if (
      !hasCounter ||
      hasAbortBtn ||
      hasReadOnlyCounter !== expectedReadOnly ||
      hasPlayBtn !== expectedPlayBtn
    ) {
      return 'remount'
    }
    return 'noop'
  }

  if (hasCounter) {
    return 'remount'
  }

  return st.max > 0 ? 'patch' : 'noop'
}
