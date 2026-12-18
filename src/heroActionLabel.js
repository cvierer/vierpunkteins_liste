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
const TURN_ACTION_LAYER = 'ATTACHMENT'
/**
 * Attachment-Verhalten fuer die Sprechblase: POSITION, VISIBLE und DELETE
 * folgen dem Token nativ in Echtzeit; Rotation, Skalierung, Sperrstatus und
 * Duplizieren bleiben entkoppelt. `locked(false)` + `disableHit(true)` sorgen
 * dafuer, dass Owlbear die Sprechblase beim Ziehen des Tokens mitbewegt, sie
 * aber nicht versehentlich angeklickt werden kann.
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
const DEFAULT_SCENE_DPI = 150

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
  const tokenHalfH = Math.abs(Number(bounds.height) || 0) / 2
  return {
    x: bounds.center.x,
    y: bounds.center.y - tokenHalfH - LABEL_EST_HEIGHT - LABEL_GAP,
  }
}

/**
 * Berechnet die Sprechblasen-Position direkt aus den Geometriedaten eines
 * Image-Tokens (ohne asynchrones `getItemBounds`, das Attachments mit einrechnen
 * oder nach einem Drag veraltet sein kann).
 *
 * @param {any} tokenItem
 * @param {number} sceneDpi
 * @returns {{ x: number, y: number } | null}
 */
export function labelPositionFromImageToken(tokenItem, sceneDpi = DEFAULT_SCENE_DPI) {
  const imgW = Number(tokenItem?.image?.width)
  const imgH = Number(tokenItem?.image?.height)
  if (!(imgW > 0) || !(imgH > 0)) return null
  const dpi = Number(sceneDpi) > 0 ? Number(sceneDpi) : DEFAULT_SCENE_DPI
  const gridDpi = Number(tokenItem?.grid?.dpi) || dpi
  const dpiScale = dpi / gridDpi
  const sx = Number(tokenItem?.scale?.x) || 1
  const sy = Number(tokenItem?.scale?.y) || 1
  const width = imgW * dpiScale * sx
  const height = imgH * dpiScale * sy
  const offsetX = ((Number(tokenItem?.grid?.offset?.x) || 0) / imgW) * width
  const offsetY = ((Number(tokenItem?.grid?.offset?.y) || 0) / imgH) * height
  const px = Number(tokenItem?.position?.x) || 0
  const py = Number(tokenItem?.position?.y) || 0
  const center = {
    x: px - offsetX + width / 2,
    y: py - offsetY + height / 2,
  }
  return labelPositionAboveToken({ center, height })
}

let cachedSceneDpi = DEFAULT_SCENE_DPI

async function readSceneDpi() {
  if (OBR.isAvailable && OBR.scene?.grid?.getDpi) {
    try {
      const dpi = await OBR.scene.grid.getDpi()
      if (Number.isFinite(dpi) && dpi > 0) cachedSceneDpi = dpi
    } catch {
      /* fallback */
    }
  }
  return cachedSceneDpi
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} tokenItem
 * @returns {Promise<{ x: number, y: number } | null>}
 */
async function resolveLabelPosition(tokenItem) {
  const sceneDpi = await readSceneDpi()
  const fromImage = labelPositionFromImageToken(tokenItem, sceneDpi)
  if (fromImage) return fromImage
  try {
    const bounds = await OBR.scene.items.getItemBounds([tokenItem.id])
    if (bounds?.center) return labelPositionAboveToken(bounds)
  } catch {
    /* fallback */
  }
  if (tokenItem?.position) {
    return {
      x: Number(tokenItem.position.x) || 0,
      y: (Number(tokenItem.position.y) || 0) - LABEL_EST_HEIGHT - LABEL_GAP,
    }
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
    .layer(TURN_ACTION_LAYER)
    .rotation(0)
    .locked(false)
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

function badgeMatchesDesired(existing, desired) {
  if (!existing || !desired) return false
  const exTextStyle = existing.text?.style
  const desTextStyle = desired.text?.style
  return (
    existing.layer === desired.layer &&
    existing.attachedTo === desired.attachedTo &&
    existing.locked === desired.locked &&
    existing.disableHit === desired.disableHit &&
    existing.visible === desired.visible &&
    (existing.rotation ?? 0) === 0 &&
    existing.name === desired.name &&
    hasExpectedAttachmentBehavior(existing) &&
    isSamePosition(existing.position, desired.position) &&
    existing.metadata?.turnActionOwnerId === desired.metadata?.turnActionOwnerId &&
    existing.metadata?.turnActionKind === desired.metadata?.turnActionKind &&
    existing.text?.plainText === desired.text?.plainText &&
    exTextStyle?.fillColor === desTextStyle?.fillColor &&
    exTextStyle?.fontSize === desTextStyle?.fontSize &&
    exTextStyle?.fontWeight === desTextStyle?.fontWeight &&
    existing.style?.backgroundColor === desired.style?.backgroundColor &&
    existing.style?.backgroundOpacity === desired.style?.backgroundOpacity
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

let refreshInFlight = false
let refreshQueued = false
/** @type {import('@owlbear-rodeo/sdk').Item[] | null} */
let queuedItems = null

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
    queuedItems = Array.isArray(itemsIn) ? itemsIn : null
    return
  }
  refreshInFlight = true
  try {
    await refreshTurnActionLabelInner(itemsIn)
  } finally {
    refreshInFlight = false
    if (refreshQueued) {
      const nextItems = queuedItems
      refreshQueued = false
      queuedItems = null
      void refreshTurnActionLabel(nextItems ?? undefined)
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
    (await resolveLabelPosition(tokenItem)) ??
    tokenItem.position ??
    { x: 0, y: 0 }
  const labelItem = buildTurnActionLabelItem(kind, tokenItem, position, heroColor)
  const existingBadge = items.find((i) => i.id === TURN_ACTION_LABEL_ID)
  const existingGlyph = items.find((i) => i.id === TURN_ACTION_GLYPH_ID)
  const ownerChanged =
    lastOverlayOwnerId !== '' && lastOverlayOwnerId !== target.ownerId
  const keyChanged = lastOverlayKey !== '' && lastOverlayKey !== overlayKey
  const layerChanged =
    existingBadge != null && existingBadge.layer !== TURN_ACTION_LAYER
  const needsRecreate =
    existingGlyph != null ||
    ownerChanged ||
    keyChanged ||
    layerChanged ||
    !existingBadge

  try {
    if (needsRecreate) {
      await OBR.scene.items.deleteItems(TURN_ACTION_OVERLAY_IDS)
      await OBR.scene.items.addItems([labelItem])
    } else if (!badgeMatchesDesired(existingBadge, labelItem)) {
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
          d.layer = TURN_ACTION_LAYER
          d.locked = false
          d.disableHit = true
          d.visible = labelItem.visible
          d.name = labelItem.name
          d.metadata = labelItem.metadata
          d.rotation = 0
          if (d.text) {
            d.text.plainText = symbol
            if (d.text.style) {
              d.text.style.fillColor = style.fillColor
              d.text.style.fontSize = fontSize
              d.text.style.fontWeight = fontWeight
            }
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
  const unsubCombat = onCombatChange(() => {
    void refreshTurnActionLabel()
  })
  const unsubStamps = onActionStampsChange(() => {
    void refreshTurnActionLabel()
  })
  if (OBR.isAvailable) {
    itemsChangeUnsub = OBR.scene.items.onChange((items) => {
      void refreshTurnActionLabel(items)
    })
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
      queuedItems = null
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
