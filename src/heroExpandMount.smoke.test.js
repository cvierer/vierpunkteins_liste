// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountHeroExpandBlock } from './iniModMeta.js'
import { patchHeroExModsWithAutoBundles, snapshotFromTrackerMeta } from './heroAutoMods.js'

// Smoke-/Regressions-Wächter: stellt sicher, dass der Heldenblock in einem
// DOM mountet, die erwartete Grundstruktur erzeugt und dabei nicht wirft.
// Verhaltensdetails werden bewusst NICHT geprüft (kein Pixel-Layout); Zweck ist
// ein schnelles Sicherheitsnetz für die spätere Zerlegung von mountHeroExpandBlock.

function makeMeta(overrides = {}) {
  return {
    heroExAt: '12',
    heroExPa: '10',
    heroExLe: '30',
    heroExLeMax: '30',
    heroExKo: '14',
    heroExWs: '7',
    heroExMu: '13',
    heroExGs: '8',
    ...overrides,
  }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('mountHeroExpandBlock (smoke)', () => {
  it('mountet im Viewer-Modus ohne Fehler und erzeugt die Wurzel', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)

    expect(() =>
      mountHeroExpandBlock(container, {
        itemId: 'item-1',
        meta: makeMeta(),
        canEdit: false,
        displayName: 'Held',
      })
    ).not.toThrow()

    expect(container.querySelector('.init-hero-ex')).not.toBeNull()
  })

  it('mountet im Edit-Modus ohne Fehler und erzeugt Eingabefelder', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)

    expect(() =>
      mountHeroExpandBlock(container, {
        itemId: 'item-2',
        meta: makeMeta(),
        canEdit: true,
        displayName: 'Held',
      })
    ).not.toThrow()

    expect(container.querySelector('.init-hero-ex')).not.toBeNull()
    expect(container.querySelectorAll('input').length).toBeGreaterThan(0)
  })

  it('ist robust gegen leere Meta', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    expect(() =>
      mountHeroExpandBlock(container, {
        itemId: 'item-3',
        meta: {},
        canEdit: true,
      })
    ).not.toThrow()
  })

  it('rendert Eigenschafts-Schwellen-Auto-Mod mit Zeile 1 (Code), Zeile 2 (Effekt) und Regel-Tooltip ohne 0-Badge', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const meta = makeMeta({ initiative: 12, heroExMu: '0', heroExGe: '4' })
    patchHeroExModsWithAutoBundles(meta, snapshotFromTrackerMeta(meta), {
      round: 1,
      navIni: 12,
    })

    mountHeroExpandBlock(container, {
      itemId: 'item-attr',
      meta,
      canEdit: true,
      displayName: 'Held',
    })

    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r))
    )

    const muChip = container.querySelector('[data-mod-bundle-id="auto-attr-mu"]')
    expect(muChip).not.toBeNull()
    expect(
      muChip?.querySelector('.init-hero-ex__mod-chip-card__sum-arrow--attr-code')
        ?.textContent
    ).toBe('MU ≤ 0')
    expect(
      muChip?.querySelector('.init-hero-ex__mod-chip-card__label-line')
        ?.textContent
    ).toBe('Panikstarre')
    expect(muChip?.getAttribute('title')).toBe(
      '„Bei MU ≤ 0 erleidet der Held einen vollständigen geistigen Zusammenbruch (totale Katatonie, Panikstarre oder Bewusstlosigkeit) und ist vollkommen handlungsunfähig.“'
    )

    const geChip = container.querySelector('[data-mod-bundle-id="auto-attr-ge"]')
    expect(geChip).not.toBeNull()
    expect(
      geChip?.querySelector('.init-hero-ex__mod-chip-card__sum-arrow--attr-code')
        ?.textContent
    ).toBe('GE ≤ 4')
    expect(
      geChip?.querySelector('.init-hero-ex__mod-chip-card__label-line')
        ?.textContent
    ).toBe('Gehunfähig')

    // delta: 0 darf kein Sub-Badge unter dem Eigenschaftsfeld erzeugen
    expect(container.querySelectorAll('.init-hero-ex__mod-badge').length).toBe(0)
  })
})
