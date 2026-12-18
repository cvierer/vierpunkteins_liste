import OBR, { buildLabel } from '@owlbear-rodeo/sdk'
import { getCombat, onActionStampsChange, onCombatChange } from './combatRoom.js'
import { isGmSync } from './editAccess.js'
import {
  combatOverlayKey,
  KIND_LABEL,
  primaryKindMapStyle,
  primaryKindMapSymbol,
  primaryKindMapFontWeight,
  primaryKindMapFontSize,
  resolvePrimaryKindForNav,
  shouldShowTurnActionMapBadge,
} from './krPrimaryKindIcons.js'
import {
  LH_DONE_STEP_ID,
  ROUND_END_STEP_ID,
  ROUND_START_STEP_ID,
} from './phaseLinks.js'
import { TRACKER_ITEM_META_KEY } from './participants.js'
import { readHeroBgColor } from './heroColors.js'

export const TURN_ACTION_LABEL_ID = 'vierpunkteins/turn-action-label'
/** Legacy split-overlay; beim Refresh mit entfernen. */
export const TURN_ACTION_GLYPH_ID = 'vierpunkteins/turn-action-glyph'
const TURN_ACTION_LABEL_META = 'vierpunkteins_kampf.turnActionLabel'
const TURN_ACTION_OVERLAY_IDS = [TURN_ACTION_LABEL_ID, TURN_ACTION_GLYPH_ID]
/**
 * Attachment-Verhalten fuer die Sprechblase: POSITION, VISIBLE und DELETE
 * folgen dem Token nativ in Echtzeit (auch waehrend Spieler ziehen); Rotation,
 * Skalierung, Sperrstatus und Duplizieren bleiben entkoppelt.
 * @type {readonly import('@owlbear-rodeo/sdk').AttachmentBehavior[]}
 */
export const TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR = Object.freeze([
  'ROTATION',
  'SCALE',
  'LOCKED',
  'COPY',
])

const LABEL_EST_HEIGHT = 40
const LABEL_GAP = 10
const POSITION_EPSILON_PX = 1

export { KIND_LABEL }

/**
 * @param {unknown} meta
 * @param {string | null | undefined} phaseLinkId
 * @returns {string | null}
 */
export function resolveTurnActionLabelText(meta, phaseLinkId) {
  const kind = resolvePrimaryKindForNav(meta, phaseLinkId)
  if (!kind) return null
  return KIND_LABEL[kind] ?? 'Aktion'
}

/**
 * @param {import('./combatRoom.js').ReturnType<typeof getCombat>} combat
 * @returns {{ ownerId: string, phaseLinkId: string | null } | null}
 */
export function resolveTurnActionLabelTarget(combat) {
  if (!combat?.started || combat.roundIntroPending) return null
  const rid = combat.currentItemId
  if (typeof rid !== 'string') return null
  if (rid === ROUND_START_STEP_ID || rid === ROUND_END_STEP_ID) return null
  if (rid === LH_DONE_STEP_ID) return null
  const phaseLinkId =
    typeof combat.currentPhaseLinkId === 'string'
      ? combat.currentPhaseLinkId
      : null
  return { ownerId: rid, phaseLinkId }
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item[]} items
 * @param {{ ownerId: string }} target
 */
function tokenItemForLabel(items, target) {
  return items.find((i) => i.id === target.ownerId) ?? null
}

/**
 * @param {{ center: { x: number, y: number }, height?: number }} bounds
 */
function labelPositionAboveToken(bounds) {
  const tokenHalfH = (bounds.height ?? 0) / 2
  return {
    x: bounds.center.x,
    y: bounds.center.y - tokenHalfH - LABEL_EST_HEIGHT - LABEL_GAP,
  }
}

/**
 * @param {string} tokenId
 * @returns {Promise<{ x: number, y: number } | null>}
 */
async function resolveLabelPosition(tokenId) {
  try {
    const bounds = await OBR.scene.items.getItemBounds([tokenId])
    if (bounds?.center) return labelPositionAboveToken(bounds)
  } catch {
    /* fallback */
  }
  return null
}

/**
 * @param {'ang' | 'sra' | 'lh' | 'uo' | 'par'} kind
 * @param {import('@owlbear-rodeo/sdk').Item} tokenItem
 * @param {{ x: number, y: number }} position
 * @param {string | null} [heroColor]
 */
export function buildTurnActionLabelItem(kind, tokenItem, position, heroColor) {
  const style = primaryKindMapStyle(kind, heroColor)
  const ariaName = KIND_LABEL[kind] ?? 'Aktion'
  return buildLabel()
    .id(TURN_ACTION_LABEL_ID)
    .plainText(primaryKindMapSymbol(kind))
    .position(position)
    .attachedTo(tokenItem.id)
    .disableAttachmentBehavior([...TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR])
    .fontSize(primaryKindMapFontSize(kind))
    .fontWeight(primaryKindMapFontWeight(kind))
    .textAlign('CENTER')
    .textAlignVertical('MIDDLE')
    .fillColor(style.fillColor)
    .backgroundColor(style.backgroundColor)
    .backgroundOpacity(style.backgroundOpacity)
    .cornerRadius(6)
    .padding(4)
    .layer('TEXT')
    .rotation(0)
    .locked(true)
    .disableHit(true)
    .visible(tokenItem.visible !== false)
    .name(ariaName)
    .metadata({
      [TURN_ACTION_LABEL_META]: true,
      turnActionOwnerId: tokenItem.id,
      turnActionKind: kind,
    })
    .build()
}

function hasExpectedAttachmentBehavior(item) {
  const cur = item?.disableAttachmentBehavior
  if (!Array.isArray(cur)) return false
  if (cur.length !== TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR.length) {
    return false
  }
  return TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR.every((b) => cur.includes(b))
}

function isSamePosition(a, b) {
  if (!a || !b) return false
  return (
    Math.abs(Number(a.x) - Number(b.x)) <= POSITION_EPSILON_PX &&
    Math.abs(Number(a.y) - Number(b.y)) <= POSITION_EPSILON_PX
  )
}

let lastOverlayKey = ''
let lastOverlayOwnerId = ''

async function deleteTurnActionLabelIfPresent(items) {
  const existing = TURN_ACTION_OVERLAY_IDS.some((id) =>
    items.some((i) => i.id === id)
  )
  if (!existing) return
  try {
    await OBR.scene.items.deleteItems(TURN_ACTION_OVERLAY_IDS)
  } catch (e) {
    console.warn('[vierpunkteins_kampf] Aktions-Symbol entfernen', e)
  }
  lastOverlayKey = ''
  lastOverlayOwnerId = ''
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item[]} items
 * @param {{ ownerId: string, phaseLinkId?: string | null }} target
 */
async function updateTurnActionLabelPositionOnly(items, target) {
  if (!isGmSync()) return
  const existingBadge = items.find((i) => i.id === TURN_ACTION_LABEL_ID)
  if (!existingBadge) return
  const tokenItem = tokenItemForLabel(items, target)
  if (!tokenItem) return
  const meta = tokenItem.metadata?.[TRACKER_ITEM_META_KEY]
  const kind = resolvePrimaryKindForNav(meta, target.phaseLinkId ?? null)
  if (!kind || !shouldShowTurnActionMapBadge(kind)) {
    await refreshTurnActionLabel(items)
    return
  }
  const heroColor = readHeroBgColor(meta)
  const style = primaryKindMapStyle(kind, heroColor)
  const needsVisualRefresh =
    existingBadge.metadata?.turnActionKind !== kind ||
    existingBadge.style?.backgroundColor !== style.backgroundColor ||
    existingBadge.text?.fillColor !== style.fillColor
  if (needsVisualRefresh) {
    await refreshTurnActionLabel(items)
    return
  }
  const position = await resolveLabelPosition(target.ownerId)
  if (!position) return
  const wantVisible = tokenItem.visible !== false
  if (
    existingBadge.attachedTo === tokenItem.id &&
    hasExpectedAttachmentBehavior(existingBadge) &&
    isSamePosition(existingBadge.position, position) &&
    existingBadge.visible === wantVisible &&
    (existingBadge.rotation ?? 0) === 0
  ) {
    return
  }
  try {
    await OBR.scene.items.updateItems([TURN_ACTION_LABEL_ID], (drafts) => {
      for (const d of drafts) {
        d.position = position
        d.attachedTo = tokenItem.id
        d.disableAttachmentBehavior = [
          ...TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR,
        ]
        d.rotation = 0
        d.visible = wantVisible
      }
    })
  } catch (e) {
    console.warn('[vierpunkteins_kampf] Aktions-Symbol Position', e)
  }
}

let refreshInFlight = false
let refreshQueued = false

/**
 * Serialisiert die Map-Badge-Aktualisierung. Ohne diese Sperre wuerden
 * gleichzeitige Ausloeser (onCombatChange + scheduleTurnActionMapRefresh +
 * items.onChange) parallel `deleteItems`+`addItems` auf dieselbe Overlay-ID
 * ausfuehren — das frisch hinzugefuegte Label wird vom konkurrierenden Lauf
 * wieder geloescht, sodass „bei jedem zweiten Helden" nichts erscheint. Laeuft
 * bereits ein Refresh, wird nur ein erneuter Lauf mit frischem Szenen-Stand
 * vorgemerkt.
 *
 * @param {import('@owlbear-rodeo/sdk').Item[]} [itemsIn]
 */
async function refreshTurnActionLabel(itemsIn) {
  if (refreshInFlight) {
    refreshQueued = true
    return
  }
  refreshInFlight = true
  try {
    await refreshTurnActionLabelInner(itemsIn)
  } finally {
    refreshInFlight = false
    if (refreshQueued) {
      refreshQueued = false
      void refreshTurnActionLabel()
    }
  }
}

async function refreshTurnActionLabelInner(itemsIn) {
  if (!isGmSync()) return
  const items =
    itemsIn ?? (await OBR.scene.items.getItems().catch(() => []))
  const combat = getCombat()
  const overlayKey = combatOverlayKey(combat)
  const target = resolveTurnActionLabelTarget(combat)
  if (!target) {
    await deleteTurnActionLabelIfPresent(items)
    return
  }
  const tokenItem = tokenItemForLabel(items, target)
  if (!tokenItem) {
    await deleteTurnActionLabelIfPresent(items)
    return
  }
  const meta = tokenItem.metadata?.[TRACKER_ITEM_META_KEY]
  const phaseLinkId =
    typeof combat.currentPhaseLinkId === 'string'
      ? combat.currentPhaseLinkId
      : null
  const kind = resolvePrimaryKindForNav(meta, phaseLinkId)
  if (!kind || !shouldShowTurnActionMapBadge(kind)) {
    await deleteTurnActionLabelIfPresent(items)
    return
  }
  const heroColor = readHeroBgColor(meta)
  const position =
    (await resolveLabelPosition(target.ownerId)) ??
    tokenItem.position ??
    { x: 0, y: 0 }
  const labelItem = buildTurnActionLabelItem(kind, tokenItem, position, heroColor)
  const existingBadge = items.find((i) => i.id === TURN_ACTION_LABEL_ID)
  const existingGlyph = items.find((i) => i.id === TURN_ACTION_GLYPH_ID)
  const ownerChanged =
    lastOverlayOwnerId !== '' && lastOverlayOwnerId !== target.ownerId
  const keyChanged = lastOverlayKey !== '' && lastOverlayKey !== overlayKey
  const needsRecreate =
    existingGlyph != null || ownerChanged || keyChanged || !existingBadge

  try {
    if (needsRecreate) {
      await OBR.scene.items.deleteItems(TURN_ACTION_OVERLAY_IDS)
      await OBR.scene.items.addItems([labelItem])
    } else {
      const style = primaryKindMapStyle(kind, heroColor)
      const fontSize = primaryKindMapFontSize(kind)
      const fontWeight = primaryKindMapFontWeight(kind)
      const symbol = primaryKindMapSymbol(kind)
      await OBR.scene.items.updateItems([TURN_ACTION_LABEL_ID], (drafts) => {
        for (const d of drafts) {
          d.position = labelItem.position
          d.attachedTo = tokenItem.id
          d.disableAttachmentBehavior = [
            ...TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR,
          ]
          d.visible = labelItem.visible
          d.name = labelItem.name
          d.metadata = labelItem.metadata
          d.rotation = 0
          if (d.text) {
            d.text.plainText = symbol
            d.text.fillColor = style.fillColor
            d.text.fontSize = fontSize
            d.text.fontWeight = fontWeight
          }
          if (d.style) {
            d.style.backgroundColor = style.backgroundColor
            d.style.backgroundOpacity = style.backgroundOpacity
          }
        }
      })
    }
    lastOverlayKey = overlayKey
    lastOverlayOwnerId = target.ownerId
  } catch (e) {
    console.warn('[vierpunkteins_kampf] Aktions-Symbol aktualisieren', e)
  }
}

/** GM-Refresh nach Kampf-Navigation (unabhängig von onChange-Races). */
export function scheduleTurnActionMapRefresh() {
  void refreshTurnActionLabel()
}

export function setupHeroActionLabel() {
  let itemsChangeUnsub = () => {}
  const scheduleRefresh = (items) => {
    const combat = getCombat()
    const key = combatOverlayKey(combat)
    if (
      items &&
      key !== '' &&
      key === lastOverlayKey &&
      resolveTurnActionLabelTarget(combat)
    ) {
      const target = resolveTurnActionLabelTarget(combat)
      if (target) {
        void updateTurnActionLabelPositionOnly(items, target)
        return
      }
    }
    void refreshTurnActionLabel(items)
  }
  const unsubCombat = onCombatChange(() => {
    void refreshTurnActionLabel()
  })
  const unsubStamps = onActionStampsChange(() => {
    void refreshTurnActionLabel()
  })
  if (OBR.isAvailable) {
    itemsChangeUnsub = OBR.scene.items.onChange((items) => scheduleRefresh(items))
  }
  void refreshTurnActionLabel()
  return {
    cleanup: () => {
      unsubCombat()
      unsubStamps()
      itemsChangeUnsub()
      lastOverlayKey = ''
      lastOverlayOwnerId = ''
      refreshQueued = false
      void (async () => {
        if (!isGmSync()) return
        try {
          await OBR.scene.items.deleteItems(TURN_ACTION_OVERLAY_IDS)
        } catch {
          /* ignore */
        }
      })()
    },
  }
}
