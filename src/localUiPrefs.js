const SHOW_ACTION_STAMPS_KEY = 'vierp_show_action_stamps_v1'
const SHOW_HERO_ORIENTATION_RINGS_KEY = 'vierp_show_hero_orientation_rings_v1'
const NAV_BAR_COLLAPSED_KEY = 'vierp_nav_bar_collapsed_v1'

const listeners = new Set()
const orientationRingListeners = new Set()

export function getShowActionStamps() {
  try {
    const v = localStorage.getItem(SHOW_ACTION_STAMPS_KEY)
    if (v === null) return true
    return v !== '0'
  } catch {
    return true
  }
}

export function setShowActionStamps(show) {
  try {
    localStorage.setItem(SHOW_ACTION_STAMPS_KEY, show ? '1' : '0')
  } catch {
    /* ignore */
  }
  for (const fn of listeners) {
    try {
      fn()
    } catch {
      /* ignore */
    }
  }
}

export function onShowActionStampsChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function getShowHeroOrientationRings() {
  try {
    const v = localStorage.getItem(SHOW_HERO_ORIENTATION_RINGS_KEY)
    if (v === null) return true
    return v !== '0'
  } catch {
    return true
  }
}

export function setShowHeroOrientationRings(show) {
  try {
    localStorage.setItem(SHOW_HERO_ORIENTATION_RINGS_KEY, show ? '1' : '0')
  } catch {
    /* ignore */
  }
  for (const fn of orientationRingListeners) {
    try {
      fn()
    } catch {
      /* ignore */
    }
  }
}

export function onShowHeroOrientationRingsChange(fn) {
  orientationRingListeners.add(fn)
  return () => orientationRingListeners.delete(fn)
}

export function getNavBarCollapsed() {
  try {
    return localStorage.getItem(NAV_BAR_COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

export function setNavBarCollapsed(collapsed) {
  try {
    localStorage.setItem(NAV_BAR_COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    /* ignore */
  }
}
