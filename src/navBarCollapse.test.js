// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setupNavBarCollapse } from './navBarCollapse.js'

function createDom() {
  document.body.innerHTML = `
    <header class="app-header" id="kampf-app-header"></header>
    <div class="kampf-list-section">
      <div class="kampf-list-head">
        <div class="kampf-h-spacer kampf-h-spacer--expand">
          <button
            type="button"
            class="init-row-expand-toggle kampf-nav-collapse-toggle init-row-expand-toggle--open"
            data-kampf-nav-toggle
            hidden
          >
            <span class="init-row-expand-chev" aria-hidden="true"></span>
          </button>
        </div>
      </div>
    </div>
  `
  return {
    header: document.querySelector('#kampf-app-header'),
    toggleBtn: document.querySelector('[data-kampf-nav-toggle]'),
  }
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.className = ''
})

afterEach(() => {
  document.body.innerHTML = ''
  document.documentElement.className = ''
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('setupNavBarCollapse', () => {
  it('blendet Navigation und Toggle-Button fuer Spieler dauerhaft aus', () => {
    const { header, toggleBtn } = createDom()
    const api = setupNavBarCollapse({
      header,
      toggleBtn,
      isGm: () => false,
    })

    expect(document.documentElement.classList.contains('v4-is-gm')).toBe(false)
    expect(header.hidden).toBe(true)
    expect(toggleBtn.hidden).toBe(true)
    expect(toggleBtn.getAttribute('aria-hidden')).toBe('true')

    toggleBtn.click()
    expect(header.hidden).toBe(true)
    expect(toggleBtn.hidden).toBe(true)

    api.cleanup()
  })

  it('erlaubt dem GM das Ein- und Ausblenden der oberen Navigation inkl. Resize-Sync', () => {
    const { header, toggleBtn } = createDom()
    const resizeSpy = vi.fn()
    window.addEventListener('resize', resizeSpy)

    const api = setupNavBarCollapse({
      header,
      toggleBtn,
      isGm: () => true,
    })

    expect(document.documentElement.classList.contains('v4-is-gm')).toBe(true)
    expect(header.hidden).toBe(false)
    expect(toggleBtn.hidden).toBe(false)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(toggleBtn.classList.contains('init-row-expand-toggle--open')).toBe(true)

    resizeSpy.mockClear()
    toggleBtn.click()

    expect(header.hidden).toBe(true)
    expect(document.documentElement.classList.contains('v4-nav-collapsed')).toBe(true)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(toggleBtn.classList.contains('init-row-expand-toggle--open')).toBe(false)
    expect(resizeSpy).toHaveBeenCalled()

    toggleBtn.click()

    expect(header.hidden).toBe(false)
    expect(document.documentElement.classList.contains('v4-nav-collapsed')).toBe(false)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(toggleBtn.classList.contains('init-row-expand-toggle--open')).toBe(true)

    window.removeEventListener('resize', resizeSpy)
    api.cleanup()
  })

  it('reagiert auf Rollenwechsel GM -> Spieler und blendet Leiste + Button aus', () => {
    const { header, toggleBtn } = createDom()
    let gm = true
    const api = setupNavBarCollapse({
      header,
      toggleBtn,
      isGm: () => gm,
    })

    expect(header.hidden).toBe(false)
    expect(toggleBtn.hidden).toBe(false)

    gm = false
    api.syncRole()

    expect(document.documentElement.classList.contains('v4-is-gm')).toBe(false)
    expect(header.hidden).toBe(true)
    expect(toggleBtn.hidden).toBe(true)

    api.cleanup()
  })
})
