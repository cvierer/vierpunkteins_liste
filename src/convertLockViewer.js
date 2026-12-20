import { isGmSync } from './editAccess.js'
import {
  ROUND_END_STEP_ID,
  ROUND_START_STEP_ID,
} from './combatStepIds.js'
import { getRoomSettings } from './roomSettings.js'
import { readEffectiveZaoSlotKind, readZaoSlot } from './krCounters.js'

export function isHeroConvertAnytimeMode(m) {
  if (!m || typeof m !== 'object') return false
  return m.convertAllowEntireRound === true || m.convertAnytimeEnabled === true
}

/**
 * Entscheidet, ob der aktuelle Betrachter (kein SL) bei diesem Token die
 * Umwandlungs-Pfeile nutzen darf. Die Owner-Berechtigung (`canEdit`) wird hier
 * nicht geprüft — sie ist Voraussetzung und wird vom Aufrufer kombiniert.
 *
 * Regelwerk:
 * - SL: immer erlaubt (das Schloss gilt nur für Spieler).
 * - Schloss „offen“: immer erlaubt.
 * - Schloss „geschlossen“: nie erlaubt.
 * - Schloss „Automatik“:
 *   - Heldenmodus „Gesamte Kampfrunde“ (inkl. Legacy `convertAnytimeEnabled`) → erlaubt.
 *   - Navigation steht auf Beginn/Ende der Kampfrunde → erlaubt.
 *   - Sonst greifen die Helden-Ansageoptionen:
 *     · `convertAllowEntireRound` → erlaubt (gesamte KR).
 *     · `convertAllowFirstPhase`  → erlaubt bis einschließlich Mutter-Zug in der
 *       globalen Zugreihenfolge (nicht nur gleiche INI-Zahl).
 *     · andernfalls → nicht erlaubt.
 */

/**
 * @param {string} ownerId
 * @param {ReturnType<typeof buildConvertListVisibilityCtx>} ctx
 */
export function hasPassedHeroMotherTurnStep(ownerId, ctx) {
  if (!ownerId || !ctx?.turnSteps) return false
  const idx = ctx.combatStepIndex
  if (idx == null || idx < 0) return false
  let motherEndIdx = -1
  for (let i = 0; i < ctx.turnSteps.length; i++) {
    const s = ctx.turnSteps[i]
    if (s.kind === 'token' && s.id === ownerId) motherEndIdx = i
  }
  if (motherEndIdx < 0) return false
  return idx > motherEndIdx
}

function isFirstPhaseConvertAllowed(
  trackerMeta,
  ownerItemId,
  visibilityCtx,
  currentNavIni
) {
  if (ownerItemId && visibilityCtx?.turnSteps && visibilityCtx.combatStepIndex != null) {
    return !hasPassedHeroMotherTurnStep(ownerItemId, visibilityCtx)
  }
  if (currentNavIni == null) return true
  const heroIni = Number(
    String(trackerMeta.initiative ?? '').trim().replace(',', '.')
  )
  if (!Number.isFinite(heroIni)) return false
  return currentNavIni >= heroIni
}

/**
 * Ansage-Fenster des Helden, unabhängig von Schloss und Rolle.
 * Außerhalb dieses Fensters „kann der Held eigentlich nicht mehr umwandeln“.
 *
 * @param {unknown} trackerMeta
 * @param {string | null | undefined} rowActiveId
 * @param {string | null | undefined} rowActivePhaseLinkId
 * @param {number | null | undefined} currentNavIni
 * @param {{ ownerItemId?: string | null, visibilityCtx?: ReturnType<typeof buildConvertListVisibilityCtx> | null } | null | undefined} [options]
 */
export function isHeroConvertWindowOpen(
  trackerMeta,
  rowActiveId,
  rowActivePhaseLinkId,
  currentNavIni,
  options = null
) {
  if (isHeroConvertAnytimeMode(trackerMeta)) return true
  const atRoundBoundary =
    !rowActivePhaseLinkId &&
    (rowActiveId === ROUND_START_STEP_ID || rowActiveId === ROUND_END_STEP_ID)
  if (atRoundBoundary) return true
  if (!trackerMeta || typeof trackerMeta !== 'object') return false
  if (trackerMeta.convertAllowEntireRound) return true
  if (trackerMeta.convertAllowFirstPhase) {
    const ownerItemId = options?.ownerItemId ?? null
    const visibilityCtx = options?.visibilityCtx ?? null
    return isFirstPhaseConvertAllowed(
      trackerMeta,
      ownerItemId,
      visibilityCtx,
      currentNavIni
    )
  }
  return false
}

/**
 * @param {unknown} trackerMeta
 * @param {string | null | undefined} rowActiveId
 * @param {string | null | undefined} rowActivePhaseLinkId
 * @param {number | null | undefined} currentNavIni
 * @param {{ ownerItemId?: string | null, visibilityCtx?: ReturnType<typeof buildConvertListVisibilityCtx> | null } | null | undefined} [options]
 */
export function isHeroConvertAllowedForViewer(
  trackerMeta,
  rowActiveId,
  rowActivePhaseLinkId,
  currentNavIni,
  options = null
) {
  if (isGmSync()) return true
  const lock = getRoomSettings().convertLockState
  if (lock === 'closed') return false
  if (lock === 'open') return true
  return isHeroConvertWindowOpen(
    trackerMeta,
    rowActiveId,
    rowActivePhaseLinkId,
    currentNavIni,
    options
  )
}

/**
 * Hinweis-Cursor/Tooltip: Held kann nach der Ansage-Regel nicht mehr umwandeln,
 * oder der Spieler darf wegen geschlossenem Schloss nicht umwandeln.
 *
 * @param {unknown} trackerMeta
 * @param {string | null | undefined} rowActiveId
 * @param {string | null | undefined} rowActivePhaseLinkId
 * @param {number | null | undefined} currentNavIni
 * @param {{ ownerItemId?: string | null, visibilityCtx?: ReturnType<typeof buildConvertListVisibilityCtx> | null } | null | undefined} [options]
 */
export function shouldShowHeroConvertHint(
  trackerMeta,
  rowActiveId,
  rowActivePhaseLinkId,
  currentNavIni,
  options = null
) {
  if (
    !isHeroConvertWindowOpen(
      trackerMeta,
      rowActiveId,
      rowActivePhaseLinkId,
      currentNavIni,
      options
    )
  ) {
    return true
  }
  if (isGmSync()) return false
  return getRoomSettings().convertLockState === 'closed'
}

/**
 * @param {boolean} convertHint
 * @param {boolean} convertAllowed
 */
export function heroConvertHintTooltip(convertHint, convertAllowed) {
  if (!convertHint) return ''
  if (convertAllowed) {
    return 'Hinweis: Dieser Held kann nach der Ansage-Regel nicht mehr umwandeln.'
  }
  return 'Dieser Held kann nicht mehr umwandeln.'
}

/** Primär-Umtauschpfeile anzeigen (nicht nur klickbar). */
export function shouldShowKrPrimaryConvertSwitch(
  convertAllowedByLock,
  switchLocked
) {
  return convertAllowedByLock && !switchLocked
}

/** Reguläre 2.AO-Wurzel (kein z.AT, kein L.H.-Ende). */
export function isRegularZaoRootLink(link) {
  return (
    link != null &&
    link.parentId === null &&
    !link.heroExtra &&
    link.lhEnd !== true
  )
}

/**
 * Keine Aktion im 2.AO-Primärfeld: Slot fehlt oder effektiver Typ UO.
 * @param {unknown} meta
 * @param {{ id?: string, parentId?: string | null, heroExtra?: string, lhEnd?: boolean }} link
 */
export function isRegularZaoUnset(meta, link) {
  if (!isRegularZaoRootLink(link)) return false
  const linkId = link.id
  if (typeof linkId !== 'string') return false
  const slot = readZaoSlot(meta, linkId)
  if (!slot) return true
  return readEffectiveZaoSlotKind(slot) === 'uo'
}

/**
 * @param {{
 *   combatStarted?: boolean
 *   roundIntroPending?: boolean
 *   rowActiveId?: string | null
 *   rowActivePhaseLinkId?: string | null
 *   roundStartStepId?: string
 *   roundEndStepId?: string
 * } | null | undefined} ctx
 */
export function isConvertListAtRoundBoundary(ctx) {
  if (!ctx) return false
  if (ctx.roundIntroPending) return true
  if (!ctx.combatStarted) return true
  if (!ctx.rowActivePhaseLinkId) {
    const id = ctx.rowActiveId
    const startId = ctx.roundStartStepId ?? ROUND_START_STEP_ID
    const endId = ctx.roundEndStepId ?? ROUND_END_STEP_ID
    if (id === startId || id === endId) return true
  }
  return false
}

/**
 * Weitere Aktionszeilen bleiben für Spieler und SL sichtbar, auch wenn der
 * Primärslot leer ist. Das Schloss steuert nur die Umwandlung, nicht die Anzeige.
 *
 * @param {unknown} _meta
 * @param {{ id?: string, parentId?: string | null, heroExtra?: string, lhEnd?: boolean }} _link
 * @param {ReturnType<typeof buildConvertListVisibilityCtx> | null | undefined} _ctx
 * @param {string | null | undefined} [_ownerItemId]
 */
export function shouldHideEmptySecondActionRow(
  _meta,
  _link,
  _ctx,
  _ownerItemId = null
) {
  return false
}

/**
 * @param {{
 *   combatStarted?: boolean
 *   roundIntroPending?: boolean
 *   rowActiveId?: string | null
 *   rowActivePhaseLinkId?: string | null
 *   currentNavIni?: number | null
 *   roundStartStepId?: string
 *   roundEndStepId?: string
 *   turnSteps?: Array<{ kind: string, id?: string, ownerId?: string, linkId?: string }>
 *   combatStepIndex?: number | null
 * }} params
 */
export function buildConvertListVisibilityCtx(params) {
  const p = params ?? {}
  const stepIdx = p.combatStepIndex
  return {
    combatStarted: Boolean(p.combatStarted),
    roundIntroPending: Boolean(p.roundIntroPending),
    rowActiveId: p.rowActiveId ?? null,
    rowActivePhaseLinkId: p.rowActivePhaseLinkId ?? null,
    currentNavIni: p.currentNavIni ?? null,
    roundStartStepId: p.roundStartStepId ?? ROUND_START_STEP_ID,
    roundEndStepId: p.roundEndStepId ?? ROUND_END_STEP_ID,
    turnSteps: Array.isArray(p.turnSteps) ? p.turnSteps : null,
    combatStepIndex:
      stepIdx != null && Number.isFinite(Number(stepIdx)) ? Number(stepIdx) : null,
  }
}
