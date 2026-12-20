import { TRACKER_ITEM_META_KEY } from './participants.js'

/**
 * Erste ausgewählte Kartenfigur, die in der Kampfliste als Held steht.
 *
 * @param {unknown} selectionIds
 * @param {unknown} items
 * @returns {string | null}
 */
export function resolveGmSelectedListHeroId(selectionIds, items) {
  if (!Array.isArray(selectionIds) || selectionIds.length === 0) return null
  if (!Array.isArray(items) || items.length === 0) return null
  /** @type {Map<string, { metadata?: Record<string, unknown> }>} */
  const byId = new Map()
  for (const item of items) {
    if (item && typeof item === 'object' && typeof item.id === 'string') {
      byId.set(item.id, item)
    }
  }
  for (const id of selectionIds) {
    if (typeof id !== 'string' || !id) continue
    const item = byId.get(id)
    if (item?.metadata?.[TRACKER_ITEM_META_KEY]) return id
  }
  return null
}

/**
 * @param {unknown} selectionIds
 * @returns {string}
 */
export function gmSelectionKey(selectionIds) {
  if (!Array.isArray(selectionIds) || selectionIds.length === 0) return ''
  return selectionIds.filter((id) => typeof id === 'string' && id).join('\0')
}
