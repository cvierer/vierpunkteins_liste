import { getNavBarCollapsed, setNavBarCollapsed } from './localUiPrefs.js'

/**
 * Steuert das Ein-/Ausblenden der oberen Kampf-Navigation für den GM.
 * Für Spieler sind Navigationsleiste und Toggle-Button dauerhaft ausgeblendet.
 *
 * @param {{
 *   header: HTMLElement | null,
 *   toggleBtn: HTMLButtonElement | null,
 *   isGm: () => boolean,
 * }} opts
 */
export function setupNavBarCollapse({ header, toggleBtn, isGm }) {
  const triggerLayoutResize = () => {
    window.dispatchEvent(new Event('resize'))
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'))
      })
    }
  }

  const syncRole = () => {
    const gm = Boolean(isGm())
    document.documentElement.classList.toggle('v4-is-gm', gm)
    if (!gm) {
      document.documentElement.classList.remove('v4-nav-collapsed')
      if (header) header.hidden = true
      if (toggleBtn) {
        toggleBtn.hidden = true
        toggleBtn.setAttribute('aria-hidden', 'true')
        toggleBtn.classList.remove('init-row-expand-toggle--open')
        toggleBtn.setAttribute('aria-expanded', 'false')
      }
      triggerLayoutResize()
      return
    }

    const collapsed = getNavBarCollapsed()
    document.documentElement.classList.toggle('v4-nav-collapsed', collapsed)
    if (header) header.hidden = collapsed
    if (toggleBtn) {
      toggleBtn.hidden = false
      toggleBtn.removeAttribute('aria-hidden')
      toggleBtn.classList.toggle('init-row-expand-toggle--open', !collapsed)
      toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true')
      const label = collapsed
        ? 'Navigation einblenden'
        : 'Navigation ausblenden'
      toggleBtn.setAttribute('aria-label', label)
      toggleBtn.title = label
    }
    triggerLayoutResize()
  }

  const onToggleClick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isGm()) return
    setNavBarCollapsed(!getNavBarCollapsed())
    syncRole()
  }

  toggleBtn?.addEventListener('click', onToggleClick)
  syncRole()

  return {
    syncRole,
    cleanup: () => {
      toggleBtn?.removeEventListener('click', onToggleClick)
    },
  }
}
