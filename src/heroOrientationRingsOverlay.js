import OBR, { buildShape, isImage } from '@owlbear-rodeo/sdk'
import { isGmSync } from './editAccess.js'
import { readHeroBgColor } from './heroColors.js'
import {
  getShowHeroOrientationRings,
  onShowHeroOrientationRingsChange,
} from './localUiPrefs.js'
import {
  filterItemsForListViewer,
  isSceneItemVisibleOnMap,
  TRACKER_ITEM_META_KEY,
} from './participants.js'

const ORIENTATION_ID_PREFIX = 'vierpunkteins/hero-orientation/'
export const ORIENTATION_RING_COLOR_FALLBACK = '#9e9e9e'

export const MARKER_W = 54
export const MARKER_H = 68
const RING_DIAMETER_PAD = 1.04
export const RING_STROKE_WIDTH = 6
export const RING_HALO_LIGHT_STROKE = 8
export const RING_HALO_DARK_STROKE = 10
export const RING_HALO_LIGHT = '#b8b8b8'
export const RING_HALO_DARK = '#4a4a4a'
/** Dreieck-Kontur: gleiche Stroke-Staerken wie der Orientierungsring. */
export const MARKER_HALO_LIGHT_STROKE = RING_HALO_LIGHT_STROKE
export const MARKER_HALO_DARK_STROKE = RING_HALO_DARK_STROKE
export const MARKER_STROKE_WIDTH = RING_STROKE_WIDTH
/** Wie weit die Dreieck-Basis in den Ring ragt, damit beide eine Form bilden. */
export const MARKER_RING_OVERLAP = 10
/** DRAWING unter CHARACTER — Name (item.text) bleibt im Vordergrund. */
const RING_HALO_DARK_Z = -1006
const MARKER_HALO_DARK_Z = -1005
const RING_HALO_LIGHT_Z = -1004
const MARKER_HALO_LIGHT_Z = -1003
const RING_Z_INDEX = -1002
const MARKER_Z_INDEX = -1001

/** @type {Set<string>} */
const lastTokenIds = new Set()

/** @type {Map<string, { x: number, y: number }>} */
const lastOrientationCenterByTokenId = new Map()

/**
 * @param {string} tokenId
 * @returns {{ x: number, y: number } | null}
 */
export function getOrientationRingDrawCenter(tokenId) {
  const c = lastOrientationCenterByTokenId.get(tokenId)
  return c ? { x: c.x, y: c.y } : null
}

/**
 * @param {string} tokenId
 * @param {{ x: number, y: number }} tokenCenter
 * @param {number} [epsilon]
 */
export function areOrientationRingsAtTokenCenter(tokenId, tokenCenter, epsilon = 1) {
  const draw = lastOrientationCenterByTokenId.get(tokenId)
  if (!draw || !tokenCenter) return false
  return (
    Math.hypot(draw.x - tokenCenter.x, draw.y - tokenCenter.y) <= epsilon
  )
}

/** @internal Vitest */
export function setOrientationRingCenterForTests(tokenId, center) {
  if (center) {
    lastOrientationCenterByTokenId.set(tokenId, { x: center.x, y: center.y })
  } else {
    lastOrientationCenterByTokenId.delete(tokenId)
  }
}

/** @internal Vitest */
export function clearOrientationRingCentersForTests() {
  lastOrientationCenterByTokenId.clear()
}

/**
 * @param {string} tokenId
 */
export function orientationRingIds(tokenId) {
  return {
    ringHaloDark: `${ORIENTATION_ID_PREFIX}ring-halo-dark/${tokenId}`,
    ringHaloLight: `${ORIENTATION_ID_PREFIX}ring-halo-light/${tokenId}`,
    ring: `${ORIENTATION_ID_PREFIX}ring/${tokenId}`,
    markerHaloDark: `${ORIENTATION_ID_PREFIX}marker-halo-dark/${tokenId}`,
    markerHaloLight: `${ORIENTATION_ID_PREFIX}marker-halo-light/${tokenId}`,
    marker: `${ORIENTATION_ID_PREFIX}marker/${tokenId}`,
  }
}

/** @param {string} tokenId */
export function orientationOverlayItemIds(tokenId) {
  return Object.values(orientationRingIds(tokenId))
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {number} sceneDpi
 */
export function imageRenderSize(item, sceneDpi) {
  const imgW = Number(item?.image?.width) || Number(item?.width) || 100
  const imgH = Number(item?.image?.height) || Number(item?.height) || 100
  const gridDpi = Number(item?.grid?.dpi) || sceneDpi || 100
  const dpiScale = sceneDpi / gridDpi
  const sx = Number(item?.scale?.x) || 1
  const sy = Number(item?.scale?.y) || 1
  const width = imgW * dpiScale * sx
  const height = imgH * dpiScale * sy
  const offsetX = ((Number(item?.grid?.offset?.x) || 0) / imgW) * width
  const offsetY = ((Number(item?.grid?.offset?.y) || 0) / imgH) * height
  return { width, height, offsetX, offsetY }
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {number} sceneDpi
 */
export function tokenCenterScene(item, sceneDpi) {
  const { width, height, offsetX, offsetY } = imageRenderSize(item, sceneDpi)
  const px = Number(item?.position?.x) || 0
  const py = Number(item?.position?.y) || 0
  return {
    x: px - offsetX + width / 2,
    y: py - offsetY + height / 2,
  }
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {number} sceneDpi
 */
export function ringDiameter(item, sceneDpi) {
  const { width, height } = imageRenderSize(item, sceneDpi)
  return Math.max(40, Math.min(width, height) * RING_DIAMETER_PAD)
}

/**
 * Abstand Ringradius → Dreieck-Mitte. Die Basis ragt in den Ring,
 * damit Ring und Dreieck eine gemeinsame Aussenkontur bilden.
 * @param {number} [markerHeight]
 * @param {number} [overlap]
 */
export function markerOutsideOffset(
  markerHeight = MARKER_H,
  overlap = MARKER_RING_OVERLAP
) {
  return markerHeight / 2 - overlap
}

/**
 * @param {{ x: number, y: number }} center
 * @param {number} radius Ringradius (ohne Stroke)
 * @param {number} rotationDeg
 * @param {number} [outsideOffset] Abstand Ringmitte → Dreieck-Mitte (0 = am Ringrand)
 */
export function markerScenePosition(center, radius, rotationDeg, outsideOffset = 0) {
  const dist = radius + outsideOffset
  const rad = (Number(rotationDeg) || 0) * (Math.PI / 180)
  return {
    x: center.x + Math.sin(rad) * dist,
    y: center.y - Math.cos(rad) * dist,
  }
}

/**
 * @param {unknown} meta
 */
export function resolveRingStrokeColor(meta) {
  return readHeroBgColor(meta) ?? ORIENTATION_RING_COLOR_FALLBACK
}

/**
 * @param {string} hex
 * @param {number} [factor]
 */
export function darkenHexColor(hex, factor = 0.72) {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return '#3e2723'
  const n = parseInt(m[1], 16)
  const r = Math.round(((n >> 16) & 255) * factor)
  const g = Math.round(((n >> 8) & 255) * factor)
  const b = Math.round((n & 255) * factor)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {{ x: number, y: number }} center
 * @param {number} diameter
 * @param {string} color
 */
function buildOrientationCircle(
  item,
  center,
  diameter,
  id,
  strokeColor,
  strokeWidth,
  zIndex,
  name
) {
  return buildShape()
    .id(id)
    .shapeType('CIRCLE')
    .width(diameter)
    .height(diameter)
    .position(center)
    .strokeColor(strokeColor)
    .strokeOpacity(1)
    .strokeWidth(strokeWidth)
    .fillColor(strokeColor)
    .fillOpacity(0)
    .layer('DRAWING')
    .zIndex(zIndex)
    .locked(true)
    .disableHit(true)
    .visible(item.visible !== false)
    .name(name)
    .build()
}

function buildOrientationRing(item, center, diameter, color) {
  const ids = orientationRingIds(item.id)
  return [
    buildOrientationCircle(
      item,
      center,
      diameter,
      ids.ringHaloDark,
      RING_HALO_DARK,
      RING_HALO_DARK_STROKE,
      RING_HALO_DARK_Z,
      'Orientierungsring-Kontur'
    ),
    buildOrientationCircle(
      item,
      center,
      diameter,
      ids.ringHaloLight,
      RING_HALO_LIGHT,
      RING_HALO_LIGHT_STROKE,
      RING_HALO_LIGHT_Z,
      'Orientierungsring-Kontur hell'
    ),
    buildOrientationCircle(
      item,
      center,
      diameter,
      ids.ring,
      color,
      RING_STROKE_WIDTH,
      RING_Z_INDEX,
      'Orientierungsring'
    ),
  ]
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item} item
 * @param {{ x: number, y: number }} center
 * @param {number} diameter
 * @param {string} color
 */
function buildOrientationTriangle(
  item,
  pos,
  rotation,
  id,
  width,
  height,
  fillColor,
  strokeColor,
  strokeWidth,
  zIndex,
  name
) {
  return buildShape()
    .id(id)
    .shapeType('TRIANGLE')
    .width(width)
    .height(height)
    .position(pos)
    .rotation(rotation)
    .fillColor(fillColor)
    .fillOpacity(1)
    .strokeColor(strokeColor)
    .strokeOpacity(strokeWidth > 0 ? 1 : 0)
    .strokeWidth(strokeWidth)
    .layer('DRAWING')
    .zIndex(zIndex)
    .locked(true)
    .disableHit(true)
    .visible(item.visible !== false)
    .name(name)
    .build()
}

function buildOrientationMarker(item, center, diameter, color) {
  const ids = orientationRingIds(item.id)
  const radius = diameter / 2
  const rotation = Number(item.rotation) || 0
  const pos = markerScenePosition(
    center,
    radius,
    rotation,
    markerOutsideOffset()
  )
  return [
    buildOrientationTriangle(
      item,
      pos,
      rotation,
      ids.markerHaloDark,
      MARKER_W,
      MARKER_H,
      RING_HALO_DARK,
      RING_HALO_DARK,
      MARKER_HALO_DARK_STROKE,
      MARKER_HALO_DARK_Z,
      'Blickrichtung-Kontur'
    ),
    buildOrientationTriangle(
      item,
      pos,
      rotation,
      ids.markerHaloLight,
      MARKER_W,
      MARKER_H,
      RING_HALO_LIGHT,
      RING_HALO_LIGHT,
      MARKER_HALO_LIGHT_STROKE,
      MARKER_HALO_LIGHT_Z,
      'Blickrichtung-Kontur hell'
    ),
    buildOrientationTriangle(
      item,
      pos,
      rotation,
      ids.marker,
      MARKER_W,
      MARKER_H,
      color,
      color,
      MARKER_STROKE_WIDTH,
      MARKER_Z_INDEX,
      'Blickrichtung'
    ),
  ]
}

/**
 * @param {import('@owlbear-rodeo/sdk').Item[]} items
 * @param {{
 *   show?: boolean,
 *   isGm?: boolean,
 *   sceneDpi?: number,
 * }} [options]
 */
export async function syncHeroOrientationRings(items, options = {}) {
  const show = options.show ?? getShowHeroOrientationRings()
  if (!show) {
    await hideHeroOrientationRings()
    return
  }
  await hideHeroOrientationRings()
  const isGm = options.isGm ?? isGmSync()
  const listItems = isGm ? items : filterItemsForListViewer(items, false)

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
  lastTokenIds.clear()

  for (const item of listItems) {
    if (!item?.id) continue
    if (!isImage(item)) continue
    if (item.layer !== 'CHARACTER') continue
    const meta = item.metadata?.[TRACKER_ITEM_META_KEY]
    if (!meta) continue
    if (!isSceneItemVisibleOnMap(item)) continue

    const center = tokenCenterScene(item, sceneDpi)
    const diameter = ringDiameter(item, sceneDpi)
    const color = resolveRingStrokeColor(meta)
    const ringItems = buildOrientationRing(item, center, diameter, color)
    const markerItems = buildOrientationMarker(item, center, diameter, color)
    overlayItems.push(
      ringItems[0],
      markerItems[0],
      ringItems[1],
      markerItems[1],
      ringItems[2],
      markerItems[2]
    )
    lastTokenIds.add(item.id)
    lastOrientationCenterByTokenId.set(item.id, { x: center.x, y: center.y })
  }

  if (overlayItems.length === 0) return
  await OBR.scene.local.addItems(overlayItems)
}

export async function hideHeroOrientationRings() {
  const ids = new Set()
  for (const tokenId of lastTokenIds) {
    for (const id of orientationOverlayItemIds(tokenId)) ids.add(id)
  }
  lastTokenIds.clear()
  lastOrientationCenterByTokenId.clear()
  if (OBR.isAvailable) {
    try {
      const local = await OBR.scene.local.getItems()
      for (const it of local ?? []) {
        if (typeof it?.id === 'string' && it.id.startsWith(ORIENTATION_ID_PREFIX)) {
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

export function setupHeroOrientationRings() {
  /** @type {import('@owlbear-rodeo/sdk').Item[]} */
  let lastItems = []
  const refresh = (items) => {
    if (items) lastItems = items
    void syncHeroOrientationRings(lastItems).catch((err) => {
      console.warn('[vierpunkteins_kampf] Orientierungsringe', err)
    })
  }
  const unsubPref = onShowHeroOrientationRingsChange(() => refresh())
  let itemsChangeUnsub = () => {}
  if (OBR.isAvailable) {
    itemsChangeUnsub = OBR.scene.items.onChange((items) => refresh(items))
    void OBR.scene.items.getItems().then((items) => refresh(items))
  }
  return {
    refresh,
    cleanup: () => {
      unsubPref()
      itemsChangeUnsub()
      void hideHeroOrientationRings()
    },
  }
}
