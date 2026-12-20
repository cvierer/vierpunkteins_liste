/**
 * Lokale LE/KE/AE-Balken über Charakter-Tokens.
 * SL sieht alle Helden, Spieler nur zugeordnete (eigene) Tokens.
 */
import OBR, { buildShape, isImage } from '@owlbear-rodeo/sdk'
import { canEditSceneItem, isGmSync } from './editAccess.js'
import {
  HERO_EX_AE,
  HERO_EX_AE_MAX,
  HERO_EX_KE,
  HERO_EX_KE_MAX,
  HERO_EX_LE,
  HERO_EX_LE_MAX,
} from './heroExMetaKeys.js'
import {
  imageRenderSize,
  tokenCenterScene,
} from './heroOrientationRingsOverlay.js'
import {
  isSceneItemVisibleOnMap,
  TRACKER_ITEM_META_KEY,
} from './participants.js'

export const VITAL_BAR_ID_PREFIX = 'vierpunkteins/hero-vital/'
export const VITAL_BAR_W = 112
export const BAR_H = 8
const BAR_GAP = 2
export const BAR_ABOVE = 9
export const BAR_INSET = 1
const ATTACHMENT_BEHAVIOR = Object.freeze([
  'ROTATION',
  'SCALE',
  'LOCKED',
  'COPY',
])

/** @type {Set<string>} */
const lastOverlayIds = new Set()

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
 * @param {'bg' | 'fill'} part
 */
export function vitalBarItemId(tokenId, kind, part) {
  return `${VITAL_BAR_ID_PREFIX}${tokenId}/${kind}/${part}`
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
  return {
    y,
    bgX,
    bgW: layout.barW,
    fillX: bgX + BAR_INSET,
    fillY: y + (BAR_H - fillH) / 2,
    fillW,
    fillH,
    showFill: fillW > 0.05,
  }
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} token
 * @param {{ kind: 'le' | 'ae' | 'ke', ratio: number }} bar
 * @param {number} stackIndexFromToken
 * @param {{ center: { x: number, y: number }, barW: number, tokenTop: number }} layout
 */
function buildVitalBarPair(token, bar, stackIndexFromToken, layout) {
  const geo = vitalBarGeometry(layout, stackIndexFromToken, bar.ratio)
  const bgId = vitalBarItemId(token.id, bar.kind, 'bg')
  const fillId = vitalBarItemId(token.id, bar.kind, 'fill')
  const common = (id, name) =>
    buildShape()
      .id(id)
      .shapeType('RECTANGLE')
      .height(BAR_H)
      .position({ x: geo.bgX, y: geo.y })
      .attachedTo(token.id)
      .disableAttachmentBehavior([...ATTACHMENT_BEHAVIOR])
      .layer('ATTACHMENT')
      .locked(false)
      .disableHit(true)
      .visible(token.visible !== false)
      .name(name)
      .strokeWidth(1)
      .strokeOpacity(0.85)

  const bg = common(bgId, `${bar.kind.toUpperCase()}-Balken`)
    .width(geo.bgW)
    .fillColor('#1a1a1a')
    .fillOpacity(0.55)
    .strokeColor('#212121')
    .build()

  if (!geo.showFill) return [bg]

  const fill = common(fillId, `${bar.kind.toUpperCase()}-Füllung`)
    .width(geo.fillW)
    .height(geo.fillH)
    .position({ x: geo.fillX, y: geo.fillY })
    .fillColor(vitalBarFillColor(bar.kind, bar.ratio))
    .fillOpacity(0.92)
    .strokeOpacity(0)
    .build()

  return [bg, fill]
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
 * @param {import('@owlbear-rodeo/sdk').Item[]} items
 * @param {{ sceneDpi?: number, isGm?: boolean }} [options]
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

  /** @type {import('@owlbear-rodeo/sdk').Item[]} */
  const overlayItems = []
  for (const item of items ?? []) {
    if (!shouldShowVitalBarsForItem(item, { isGm: options.isGm })) continue
    const meta = item.metadata?.[TRACKER_ITEM_META_KEY]
    const bars = readHeroVitalBars(meta)
    if (bars.length === 0) continue
    const layout = await resolveVitalBarLayout(item, sceneDpi)
    bars.forEach((bar, idx) => {
      overlayItems.push(...buildVitalBarPair(item, bar, idx, layout))
    })
  }

  lastOverlayIds.clear()
  for (const it of overlayItems) lastOverlayIds.add(it.id)
  if (overlayItems.length === 0) return
  await OBR.scene.local.addItems(overlayItems)
}

export async function hideHeroVitalBars() {
  const ids = [...lastOverlayIds]
  lastOverlayIds.clear()
  if (ids.length === 0) return
  try {
    await OBR.scene.local.deleteItems(ids)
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
  if (OBR.isAvailable) {
    itemsChangeUnsub = OBR.scene.items.onChange((items) => refresh(items))
    playerUnsub = OBR.player.onChange(() => refresh())
    void OBR.scene.items.getItems().then((items) => refresh(items))
  }
  return {
    refresh,
    cleanup: () => {
      itemsChangeUnsub()
      playerUnsub()
      void hideHeroVitalBars()
    },
  }
}
