/**
 * Lokale LE/KE/AE-Balken über Charakter-Tokens.
 * SL sieht alle Helden, Spieler nur zugeordnete (eigene) Tokens.
 */
import OBR, { buildLabel, buildShape, isImage } from '@owlbear-rodeo/sdk'
import { getCombat, onCombatChange } from './combatRoom.js'
import { canEditSceneItem, isGmSync } from './editAccess.js'
import {
  HERO_EX_AE,
  HERO_EX_AE_MAX,
  HERO_EX_KE,
  HERO_EX_KE_MAX,
  HERO_EX_LE,
  HERO_EX_LE_MAX,
  HERO_EX_REV,
} from './heroExMetaKeys.js'
import {
  imageRenderSize,
  tokenCenterScene,
} from './heroOrientationRingsOverlay.js'
import {
  isSceneItemVisibleOnMap,
  TRACKER_ITEM_META_KEY,
} from './participants.js'
import { patchHeroExpandMeta } from './trackerWrites.js'

export const VITAL_BAR_ID_PREFIX = 'vierpunkteins/hero-vital/'
export const VITAL_BAR_W = 112
export const BAR_H = 12
const BAR_GAP = 3
const BAR_ABOVE = 5
export const BAR_INSET = 1
const BTN_GAP = 3
const ATTACHMENT_BEHAVIOR = Object.freeze([
  'ROTATION',
  'SCALE',
  'LOCKED',
  'COPY',
])

/** @type {Set<string>} */
const lastOverlayIds = new Set()
let adjustInFlight = false

/**
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseVitalNumber(raw) {
  const t = String(raw ?? '').trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

/**
 * @param {number | null} value
 * @param {number | null} max
 * @returns {number}
 */
export function vitalFillRatio(value, max) {
  if (value == null) return 0
  if (max == null || max <= 0) return value > 0 ? 1 : 0
  return Math.max(0, Math.min(1, value / max))
}

/**
 * @param {'le' | 'ae' | 'ke'} kind
 * @returns {string}
 */
export function vitalMetaKeyForKind(kind) {
  if (kind === 'ae') return HERO_EX_AE
  if (kind === 'ke') return HERO_EX_KE
  return HERO_EX_LE
}

/**
 * @param {number | null} current
 * @param {number} delta
 * @param {'le' | 'ae' | 'ke'} kind
 * @returns {number}
 */
export function nextVitalValue(current, delta, kind) {
  const base = current == null || !Number.isFinite(current) ? 0 : current
  const next = base + delta
  if (kind === 'le') return next
  return Math.max(0, next)
}

/**
 * @param {Record<string, unknown> | null | undefined} meta
 * @returns {{ kind: 'le' | 'ae' | 'ke', value: number | null, max: number | null, ratio: number }[]}
 */
export function readHeroVitalBars(meta) {
  if (!meta || typeof meta !== 'object') return []
  /** @type {{ kind: 'le' | 'ae' | 'ke', value: number | null, max: number | null, ratio: number }[]} */
  const bars = []
  const le = parseVitalNumber(meta[HERO_EX_LE])
  const leMax = parseVitalNumber(meta[HERO_EX_LE_MAX])
  if (le != null) {
    bars.push({
      kind: 'le',
      value: le,
      max: leMax,
      ratio: vitalFillRatio(le, leMax),
    })
  }
  const ae = parseVitalNumber(meta[HERO_EX_AE])
  const aeMax = parseVitalNumber(meta[HERO_EX_AE_MAX])
  if (ae != null) {
    bars.push({
      kind: 'ae',
      value: ae,
      max: aeMax,
      ratio: vitalFillRatio(ae, aeMax),
    })
  }
  const ke = parseVitalNumber(meta[HERO_EX_KE])
  const keMax = parseVitalNumber(meta[HERO_EX_KE_MAX])
  if (ke != null) {
    bars.push({
      kind: 'ke',
      value: ke,
      max: keMax,
      ratio: vitalFillRatio(ke, keMax),
    })
  }
  return bars
}

/**
 * @param {'le' | 'ae' | 'ke'} kind
 * @param {number} ratio
 */
export function vitalBarFillColor(kind, ratio) {
  if (kind === 'ae' || kind === 'ke') return '#1e88e5'
  if (ratio > 0.5) return '#43a047'
  if (ratio > 0.25) return '#f9a825'
  return '#c62828'
}

/**
 * @param {string} tokenId
 * @param {'le' | 'ae' | 'ke'} kind
 * @param {'bg' | 'fill' | 'value' | 'minus' | 'plus' | 'minus-label' | 'plus-label'} part
 */
export function vitalBarItemId(tokenId, kind, part) {
  return `${VITAL_BAR_ID_PREFIX}${tokenId}/${kind}/${part}`
}

/**
 * @param {string} id
 * @returns {{ tokenId: string, kind: 'le' | 'ae' | 'ke', delta: number } | null}
 */
export function parseVitalButtonId(id) {
  if (typeof id !== 'string' || !id.startsWith(VITAL_BAR_ID_PREFIX)) return null
  const rest = id.slice(VITAL_BAR_ID_PREFIX.length)
  const parts = rest.split('/')
  if (parts.length !== 3) return null
  const [tokenId, kind, part] = parts
  if (!tokenId || (kind !== 'le' && kind !== 'ae' && kind !== 'ke')) return null
  if (part === 'minus') return { tokenId, kind, delta: -1 }
  if (part === 'plus') return { tokenId, kind, delta: 1 }
  return null
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {{ isGm?: boolean }} [opts]
 */
export function shouldShowVitalBarsForItem(item, opts = {}) {
  if (!item?.id || !isImage(item)) return false
  if (item.layer !== 'CHARACTER') return false
  if (!item.metadata?.[TRACKER_ITEM_META_KEY]) return false
  const isGm = opts.isGm ?? isGmSync()
  if (!isGm && !isSceneItemVisibleOnMap(item)) return false
  return canEditSceneItem(item)
}

/**
 * @param {{ combatStarted?: boolean, canEdit?: boolean }} [opts]
 */
export function shouldShowVitalAdjustButtons(opts = {}) {
  return Boolean(opts.combatStarted) && Boolean(opts.canEdit)
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {number} sceneDpi
 */
export function vitalBarLayout(item, sceneDpi) {
  const { height } = imageRenderSize(item, sceneDpi)
  const center = tokenCenterScene(item, sceneDpi)
  const top = center.y - height / 2
  return { center, barW: VITAL_BAR_W, tokenTop: top }
}

/**
 * Geometrie eines zentrierten Balkens inkl. Innenfüllung.
 * Owlbear-RECTANGLE: `position` ist die obere linke Ecke (wie Distanz-Ringe).
 * CIRCLE/HEXAGON nutzen dagegen den Mittelpunkt.
 *
 * @param {{ center: { x: number, y: number }, barW: number, tokenTop: number }} layout
 * @param {number} stackIndexFromToken
 * @param {number} ratio
 */
export function vitalBarGeometry(layout, stackIndexFromToken, ratio) {
  const y =
    layout.tokenTop -
    BAR_ABOVE -
    BAR_H -
    stackIndexFromToken * (BAR_H + BAR_GAP)
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0))
  const innerW = Math.max(0, layout.barW - BAR_INSET * 2)
  const fillW = innerW * clamped
  const bgX = layout.center.x - layout.barW / 2
  const fillH = Math.max(2, BAR_H - BAR_INSET * 2)
  const btn = BAR_H
  return {
    y,
    bgX,
    bgW: layout.barW,
    fillX: bgX + BAR_INSET,
    fillY: y + (BAR_H - fillH) / 2,
    fillW,
    fillH,
    showFill: fillW > 0.05,
    valueX: layout.center.x,
    valueY: y + BAR_H / 2,
    minusX: bgX - BTN_GAP - btn,
    plusX: bgX + layout.barW + BTN_GAP,
    btn,
    minusLabelX: bgX - BTN_GAP - btn / 2,
    plusLabelX: bgX + layout.barW + BTN_GAP + btn / 2,
    btnLabelY: y + BAR_H / 2,
  }
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} token
 * @param {string} id
 * @param {string} name
 * @param {{ x: number, y: number }} position
 * @param {boolean} hittable
 */
function baseShape(token, id, name, position, hittable) {
  return buildShape()
    .id(id)
    .shapeType('RECTANGLE')
    .height(BAR_H)
    .position(position)
    .attachedTo(token.id)
    .disableAttachmentBehavior([...ATTACHMENT_BEHAVIOR])
    .layer('ATTACHMENT')
    .locked(false)
    .disableHit(!hittable)
    .visible(token.visible !== false)
    .name(name)
    .strokeWidth(1)
    .strokeOpacity(0.85)
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} token
 * @param {string} id
 * @param {string} text
 * @param {{ x: number, y: number }} position
 * @param {{ fill?: string, background?: string, backgroundOpacity?: number, fontSize?: number }} [style]
 */
function buildVitalLabel(token, id, text, position, style = {}) {
  return buildLabel()
    .id(id)
    .plainText(text)
    .position(position)
    .attachedTo(token.id)
    .disableAttachmentBehavior([...ATTACHMENT_BEHAVIOR])
    .fontSize(style.fontSize ?? 11)
    .fontWeight(700)
    .textAlign('CENTER')
    .textAlignVertical('MIDDLE')
    .fillColor(style.fill ?? '#ffffff')
    .strokeColor('#111111')
    .strokeWidth(2)
    .strokeOpacity(1)
    .backgroundColor(style.background ?? '#111111')
    .backgroundOpacity(style.backgroundOpacity ?? 0.55)
    .cornerRadius(3)
    .padding(1)
    .layer('ATTACHMENT')
    .rotation(0)
    .locked(true)
    .disableHit(true)
    .visible(token.visible !== false)
    .name(text)
    .build()
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} token
 * @param {{ kind: 'le' | 'ae' | 'ke', value: number | null, ratio: number }} bar
 * @param {number} stackIndexFromToken
 * @param {{ center: { x: number, y: number }, barW: number, tokenTop: number }} layout
 * @param {boolean} showButtons
 */
function buildVitalBarPair(token, bar, stackIndexFromToken, layout, showButtons) {
  const geo = vitalBarGeometry(layout, stackIndexFromToken, bar.ratio)
  const items = []

  const bg = baseShape(
    token,
    vitalBarItemId(token.id, bar.kind, 'bg'),
    `${bar.kind.toUpperCase()}-Balken`,
    { x: geo.bgX, y: geo.y },
    false
  )
    .width(geo.bgW)
    .fillColor('#1a1a1a')
    .fillOpacity(0.55)
    .strokeColor('#212121')
    .build()
  items.push(bg)

  if (geo.showFill) {
    const fill = baseShape(
      token,
      vitalBarItemId(token.id, bar.kind, 'fill'),
      `${bar.kind.toUpperCase()}-Füllung`,
      { x: geo.fillX, y: geo.fillY },
      false
    )
      .width(geo.fillW)
      .height(geo.fillH)
      .fillColor(vitalBarFillColor(bar.kind, bar.ratio))
      .fillOpacity(0.92)
      .strokeOpacity(0)
      .build()
    items.push(fill)
  }

  const valueText =
    bar.value == null ? '' : String(Math.round(bar.value * 1000) / 1000)
  items.push(
    buildVitalLabel(
      token,
      vitalBarItemId(token.id, bar.kind, 'value'),
      valueText,
      { x: geo.valueX, y: geo.valueY },
      { fontSize: 11, backgroundOpacity: 0.62 }
    )
  )

  if (!showButtons) return items

  const minus = baseShape(
    token,
    vitalBarItemId(token.id, bar.kind, 'minus'),
    `${bar.kind.toUpperCase()} verringern`,
    { x: geo.minusX, y: geo.y },
    true
  )
    .width(geo.btn)
    .fillColor('#3e2723')
    .fillOpacity(0.92)
    .strokeColor('#efebe9')
    .build()
  const plus = baseShape(
    token,
    vitalBarItemId(token.id, bar.kind, 'plus'),
    `${bar.kind.toUpperCase()} erhöhen`,
    { x: geo.plusX, y: geo.y },
    true
  )
    .width(geo.btn)
    .fillColor('#1b5e20')
    .fillOpacity(0.92)
    .strokeColor('#efebe9')
    .build()
  items.push(minus, plus)
  items.push(
    buildVitalLabel(
      token,
      vitalBarItemId(token.id, bar.kind, 'minus-label'),
      '–',
      { x: geo.minusLabelX, y: geo.btnLabelY },
      { fontSize: 12, backgroundOpacity: 0 }
    ),
    buildVitalLabel(
      token,
      vitalBarItemId(token.id, bar.kind, 'plus-label'),
      '+',
      { x: geo.plusLabelX, y: geo.btnLabelY },
      { fontSize: 12, backgroundOpacity: 0 }
    )
  )
  return items
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {number} sceneDpi
 */
async function resolveVitalBarLayout(item, sceneDpi) {
  const fromImage = vitalBarLayout(item, sceneDpi)
  const imgW = Number(item?.image?.width)
  const imgH = Number(item?.image?.height)
  if (imgW > 0 && imgH > 0) return fromImage
  if (!OBR.isAvailable) return fromImage
  try {
    const bounds = await OBR.scene.items.getItemBounds([item.id])
    if (bounds?.center && bounds?.min) {
      return {
        center: { x: bounds.center.x, y: bounds.center.y },
        barW: VITAL_BAR_W,
        tokenTop: bounds.min.y,
      }
    }
  } catch {
    /* fallback */
  }
  return fromImage
}

/**
 * @param {string} tokenId
 * @param {'le' | 'ae' | 'ke'} kind
 * @param {number} delta
 */
export async function applyVitalBarDelta(tokenId, kind, delta) {
  if (!tokenId || !Number.isFinite(delta) || delta === 0) return
  const items = await OBR.scene.items.getItems([tokenId])
  const token = items?.[0]
  if (!token || !canEditSceneItem(token)) return
  if (!getCombat()?.started) return
  const meta = token.metadata?.[TRACKER_ITEM_META_KEY]
  const key = vitalMetaKeyForKind(kind)
  const current = parseVitalNumber(meta?.[key])
  const next = nextVitalValue(current, delta, kind)
  await patchHeroExpandMeta(tokenId, (m) => {
    m[key] = String(next)
    const rev = Number(m[HERO_EX_REV])
    m[HERO_EX_REV] = Number.isFinite(rev) ? rev + 1 : 1
  })
}

/**
 * @param {string[]} selection
 */
async function handleVitalButtonSelection(selection) {
  if (adjustInFlight || !Array.isArray(selection) || selection.length === 0) {
    return
  }
  const hitId = selection.find((id) => parseVitalButtonId(id))
  if (!hitId) return
  const parsed = parseVitalButtonId(hitId)
  if (!parsed) return
  adjustInFlight = true
  try {
    await OBR.player.deselect([hitId])
    await applyVitalBarDelta(parsed.tokenId, parsed.kind, parsed.delta)
  } catch (err) {
    console.warn('[vierpunkteins_kampf] Vitalbalken +/-', err)
  } finally {
    adjustInFlight = false
  }
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item[]} items
 * @param {{ sceneDpi?: number, isGm?: boolean, combatStarted?: boolean }} [options]
 */
export async function syncHeroVitalBars(items, options = {}) {
  await hideHeroVitalBars()
  let sceneDpi = options.sceneDpi ?? 100
  if (options.sceneDpi == null && OBR.isAvailable) {
    try {
      sceneDpi = await OBR.scene.grid.getDpi()
    } catch {
      /* fallback */
    }
  }

  const combatStarted =
    options.combatStarted ?? Boolean(getCombat()?.started)

  /** @type {import('@owlbear-rodeo/sdk').Item[]} */
  const overlayItems = []
  for (const item of items ?? []) {
    if (!shouldShowVitalBarsForItem(item, { isGm: options.isGm })) continue
    const meta = item.metadata?.[TRACKER_ITEM_META_KEY]
    const bars = readHeroVitalBars(meta)
    if (bars.length === 0) continue
    const layout = await resolveVitalBarLayout(item, sceneDpi)
    const showButtons = shouldShowVitalAdjustButtons({
      combatStarted,
      canEdit: canEditSceneItem(item),
    })
    bars.forEach((bar, idx) => {
      overlayItems.push(
        ...buildVitalBarPair(item, bar, idx, layout, showButtons)
      )
    })
  }

  lastOverlayIds.clear()
  for (const it of overlayItems) lastOverlayIds.add(it.id)
  if (overlayItems.length === 0) return
  await OBR.scene.local.addItems(overlayItems)
}

export async function hideHeroVitalBars() {
  const ids = new Set(lastOverlayIds)
  lastOverlayIds.clear()
  if (OBR.isAvailable) {
    try {
      const local = await OBR.scene.local.getItems()
      for (const it of local ?? []) {
        if (
          typeof it?.id === 'string' &&
          it.id.startsWith(VITAL_BAR_ID_PREFIX)
        ) {
          ids.add(it.id)
        }
      }
    } catch {
      /* ignore */
    }
  }
  if (ids.size === 0) return
  try {
    await OBR.scene.local.deleteItems([...ids])
  } catch {
    /* ignore */
  }
}

export function setupHeroVitalBars() {
  /** @type {import('@owlbear-rodeo/sdk').Item[]} */
  let lastItems = []
  const refresh = (items) => {
    if (items) lastItems = items
    void syncHeroVitalBars(lastItems).catch((err) => {
      console.warn('[vierpunkteins_kampf] Helden-Vitalbalken', err)
    })
  }
  let itemsChangeUnsub = () => {}
  let playerUnsub = () => {}
  let combatUnsub = () => {}
  if (OBR.isAvailable) {
    itemsChangeUnsub = OBR.scene.items.onChange((items) => refresh(items))
    playerUnsub = OBR.player.onChange((player) => {
      const sel = player?.selection ?? []
      if (sel.some((id) => parseVitalButtonId(id))) {
        void handleVitalButtonSelection(sel)
        return
      }
      refresh()
    })
    combatUnsub = onCombatChange(() => refresh())
    void OBR.scene.items.getItems().then((items) => refresh(items))
  }
  return {
    refresh,
    cleanup: () => {
      itemsChangeUnsub()
      playerUnsub()
      combatUnsub()
      void hideHeroVitalBars()
    },
  }
}
