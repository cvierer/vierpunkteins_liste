// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Charakterisierungs-/Regressions-Wächter für das interaktive Verhalten von
// mountHeroExpandBlock (Etappe 4/Phase 2-Gate): Gauge-Live-Update bei LE-Eingabe
// und Persist (commit → applyHeroExpandFields → OBR updateItems) nach Blur.
// Diese Tests sichern das Verhalten ab, BEVOR die inneren Closures (Gauge/Persist)
// in eigene Module gezogen werden. Kein Pixel-Layout, nur beobachtbares Verhalten.

const obr = vi.hoisted(() => {
  const unsub = () => {}
  const items = []
  return {
    items,
    default: {
      scene: {
        items: {
          getItems: vi.fn(async () => items),
          onChange: vi.fn(() => unsub),
          updateItems: vi.fn(async () => {}),
        },
      },
      player: {
        id: 'player-1',
        onChange: vi.fn(() => unsub),
        getRole: vi.fn(async () => 'GM'),
        getSelection: vi.fn(async () => []),
        select: vi.fn(async () => {}),
      },
      action: {
        onOpenChange: vi.fn(() => unsub),
        isOpen: vi.fn(async () => false),
      },
    },
  }
})

vi.mock('@owlbear-rodeo/sdk', () => ({ default: obr.default }))

const { mountHeroExpandBlock } = await import('./iniModMeta.js')
const { HERO_EX_MODS } = await import('./heroExMods.js')

let rafSpy

beforeEach(() => {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    // @ts-ignore – happy-dom rAF kann nach Fake-Timer-Nutzung fehlen.
    globalThis.requestAnimationFrame = () => 0
  }
  // rAF synchron: Gauge-Refresh und Mount-Layout/Strip laufen deterministisch.
  rafSpy = vi
    .spyOn(globalThis, 'requestAnimationFrame')
    .mockImplementation((cb) => {
      cb(performance.now())
      return 0
    })
})

afterEach(() => {
  // Erst Real-Timer zurueck, dann rAF-Spy loesen (Reihenfolge vermeidet,
  // dass Fake-Timer den rAF-Spy ueberschreiben/entfernen).
  for (const node of document.body.querySelectorAll('*')) {
    const clear = node.__v4MalusPollClear
    if (typeof clear === 'function') clear()
  }
  vi.clearAllTimers()
  vi.useRealTimers()
  rafSpy?.mockRestore()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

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
    initiative: '15',
    ...overrides,
  }
}

function mountEdit(itemId, meta = makeMeta()) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  mountHeroExpandBlock(container, {
    itemId,
    meta,
    canEdit: true,
    displayName: 'Held',
  })
  return container
}

describe('mountHeroExpandBlock – interaktives Verhalten', () => {
  it('aktualisiert das LE-Gauge bei LE-Eingabe (neg-le ab LE≤0 mit gültigem KO)', () => {
    const itemId = 'gauge-1'
    const container = mountEdit(itemId)

    const leInp = container.querySelector(`#hero-ex-${itemId}-le`)
    const host = container.querySelector('.init-hero-ex__le-threshold')
    expect(leInp).toBeInstanceOf(HTMLInputElement)
    expect(host).not.toBeNull()

    // Ausgangslage 30/30 → kein Negativ-Band.
    expect(host.dataset.leBand).not.toBe('neg-le')

    leInp.value = '0'
    leInp.dispatchEvent(new Event('input', { bubbles: true }))

    expect(host.dataset.leBand).toBe('neg-le')
  })

  it('persistiert eine Feldänderung nach Blur (commit → applyHeroExpandFields → updateItems)', async () => {
    const itemId = 'persist-1'
    const container = mountEdit(itemId)
    const atInp = container.querySelector(`#hero-ex-${itemId}-at`)
    expect(atInp).toBeInstanceOf(HTMLInputElement)

    // Ab hier deterministische Zeit: großer Systemzeit-Offset, damit der
    // Blur-Commit-Guard (Date.now() - lastPointerDownInsideAt < 180) nicht greift.
    // Nur setTimeout/Date faken – requestAnimationFrame bleibt der synchrone Spy.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    atInp.value = '9'
    atInp.dispatchEvent(new Event('input', { bubbles: true }))
    atInp.dispatchEvent(new Event('blur', { bubbles: true }))

    // Blur: setTimeout(45) → commit → sofortiger Flush (getItems → updateItems).
    vi.advanceTimersByTime(60)

    // Async-IIFE in flushPersistHeroExpand (getItems → updateItems) abarbeiten.
    for (let i = 0; i < 12; i++) await Promise.resolve()

    expect(obr.default.scene.items.updateItems).toHaveBeenCalledWith(
      [itemId],
      expect.any(Function)
    )
  })

  it('persistiert IB schon während der Eingabe, ohne den Block zu verlassen', async () => {
    const itemId = 'persist-ib-live'
    const container = mountEdit(itemId)
    const ibInp = container.querySelector(`#hero-ex-${itemId}-ib`)
    expect(ibInp).toBeInstanceOf(HTMLInputElement)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    ibInp.value = '14'
    ibInp.dispatchEvent(new Event('input', { bubbles: true }))

    await vi.advanceTimersByTimeAsync(320)
    for (let i = 0; i < 12; i++) await Promise.resolve()

    expect(obr.default.scene.items.updateItems).toHaveBeenCalledWith(
      [itemId],
      expect.any(Function)
    )
  })

  it('schreibt W6 nach Feldwechsel in die Szene-Meta (nicht nur AT)', async () => {
    const itemId = 'persist-w6-blur'
    const meta = makeMeta({ heroExW6: '6', heroExAt: '12', heroExIb: '10', heroExBe: '0' })
    obr.items.length = 0
    obr.items.push({
      id: itemId,
      metadata: { 'vierpunkteins_kampf.tracker/metadata': { ...meta } },
    })
    obr.default.scene.items.updateItems.mockImplementation(async (_ids, fn) => {
      const drafts = obr.items.map((it) => structuredClone(it))
      fn(drafts)
      obr.items.length = 0
      obr.items.push(...drafts)
    })

    const container = mountEdit(itemId, meta)
    const w6Inp = container.querySelector(`#hero-ex-${itemId}-w6`)
    const atInp = container.querySelector(`#hero-ex-${itemId}-at`)
    expect(w6Inp).toBeInstanceOf(HTMLInputElement)
    expect(atInp).toBeInstanceOf(HTMLInputElement)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    w6Inp.focus()
    w6Inp.value = '3'
    w6Inp.dispatchEvent(new Event('input', { bubbles: true }))
    w6Inp.dispatchEvent(new FocusEvent('blur', { bubbles: true, relatedTarget: atInp }))
    atInp.focus()

    await vi.advanceTimersByTimeAsync(60)
    for (let i = 0; i < 20; i++) await Promise.resolve()

    const written = obr.items[0]?.metadata?.['vierpunkteins_kampf.tracker/metadata']
    expect(written?.heroExW6).toBe('3')
    expect(Number(written?.heroExRev)).toBeGreaterThan(0)
  })

  it('setzt Rüstungskästchen nach Persist nicht auf stale Remote-Meta zurück', async () => {
    const itemId = 'persist-rs-stale'
    const meta = makeMeta({ hzKopfRs: '2', heroExRev: 1 })
    obr.items.length = 0
    obr.items.push({
      id: itemId,
      metadata: { 'vierpunkteins_kampf.tracker/metadata': { ...meta } },
    })
    obr.default.scene.items.updateItems.mockImplementation(async (_ids, fn) => {
      const drafts = obr.items.map((it) => structuredClone(it))
      fn(drafts)
      obr.items.length = 0
      obr.items.push(...drafts)
    })
    obr.default.scene.items.getItems.mockImplementation(async () => obr.items)

    const container = mountEdit(itemId, meta)
    const rsInp = container.querySelector(`#hero-ex-${itemId}-hz-kopf-rs`)
    expect(rsInp).toBeInstanceOf(HTMLInputElement)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    rsInp.focus()
    rsInp.value = '4'
    rsInp.dispatchEvent(new Event('input', { bubbles: true }))
    rsInp.dispatchEvent(new Event('blur', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(60)
    for (let i = 0; i < 20; i++) await Promise.resolve()

    expect(rsInp.value).toBe('4')
    const { HERO_EXPAND_BODY_SYNC } = await import('./heroExMetaKeys.js')
    const sync = container[HERO_EXPAND_BODY_SYNC]
    expect(typeof sync).toBe('function')
    sync({ ...meta, hzKopfRs: '2', heroExRev: 1 }, true)
    expect(rsInp.value).toBe('4')
  })

  it('persistiert alle zentralen Heldenfelder nach Feldwechsel in die Szene-Meta', async () => {
    const itemId = 'persist-all-fields'
    const meta = makeMeta({
      heroExAt: '12',
      heroExPa: '10',
      heroExIb: '11',
      heroExBe: '1',
      heroExW6: '6',
      heroExMu: '13',
      heroExLe: '30',
      heroExGs: '8',
    })
    obr.items.length = 0
    obr.items.push({
      id: itemId,
      metadata: { 'vierpunkteins_kampf.tracker/metadata': { ...meta } },
    })
    obr.default.scene.items.updateItems.mockImplementation(async (_ids, fn) => {
      const drafts = obr.items.map((it) => structuredClone(it))
      fn(drafts)
      obr.items.length = 0
      obr.items.push(...drafts)
    })

    const container = mountEdit(itemId, meta)
    const cases = [
      ['at', 'heroExAt', '9'],
      ['pa', 'heroExPa', '8'],
      ['ib', 'heroExIb', '12'],
      ['be', 'heroExBe', '2'],
      ['w6', 'heroExW6', '3'],
      ['mu', 'heroExMu', '14'],
      ['le', 'heroExLe', '28'],
      ['gs', 'heroExGs', '7'],
    ]

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    for (const [suf, key, next] of cases) {
      const inp = container.querySelector(`#hero-ex-${itemId}-${suf}`)
      const other = container.querySelector(`#hero-ex-${itemId}-ws`)
      expect(inp).toBeInstanceOf(HTMLInputElement)
      inp.focus()
      inp.value = next
      inp.dispatchEvent(new Event('input', { bubbles: true }))
      inp.dispatchEvent(
        new FocusEvent('blur', { bubbles: true, relatedTarget: other })
      )
      other.focus()
      expect(inp.value, `${suf} input`).toBe(next)
      await vi.advanceTimersByTimeAsync(400)
      let written =
        obr.items[0]?.metadata?.['vierpunkteins_kampf.tracker/metadata']
      for (let i = 0; i < 40 && written?.[key] !== next; i++) {
        await Promise.resolve()
        await vi.advanceTimersByTimeAsync(20)
        written =
          obr.items[0]?.metadata?.['vierpunkteins_kampf.tracker/metadata']
      }
      expect(written?.[key], `${suf} -> ${key}`).toBe(next)
    }
  })

  it('lässt ungespeicherte IB-Eingaben bei Remote-Sync stehen, solange Persist pending ist', async () => {
    const itemId = 'persist-ib-remote'
    const container = mountEdit(itemId, makeMeta({ heroExIb: '' }))
    const ibInp = container.querySelector(`#hero-ex-${itemId}-ib`)
    expect(ibInp).toBeInstanceOf(HTMLInputElement)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    ibInp.value = '11'
    ibInp.dispatchEvent(new Event('input', { bubbles: true }))

    const { HERO_EXPAND_BODY_SYNC } = await import('./heroExMetaKeys.js')
    const sync = container[HERO_EXPAND_BODY_SYNC]
    expect(typeof sync).toBe('function')
    const kept = sync(makeMeta({ heroExIb: '' }), true)
    expect(kept).toBe(true)
    expect(ibInp.value).toBe('11')
  })

  it('rendert einen Mod-Chip mit Summe fuer einen aktiven Mod (Strip + Layout-Sync ohne Throw)', () => {
    const itemId = 'mods-1'
    const meta = makeMeta({
      [HERO_EX_MODS]: [
        {
          id: 'm1',
          field: 'at',
          delta: 2,
          duration: 1,
          permanent: true,
          addedRound: 1,
        },
      ],
    })

    // Mount triggert verschachtelte rAFs (syncHeroRowLayout + renderModBadgesAndStrip);
    // mit synchronem rAF-Spy laufen sie waehrend des Mounts ab.
    let container
    expect(() => {
      container = mountEdit(itemId, meta)
    }).not.toThrow()

    const chips = container.querySelectorAll('.init-hero-ex__mod-chip-card')
    expect(chips.length).toBeGreaterThanOrEqual(1)
    const text = Array.from(chips)
      .map((c) => c.textContent ?? '')
      .join(' ')
    expect(text).toMatch(/AT/)
    expect(text).toMatch(/2/)
  })

  it('oeffnet das Mod-Edit-Popover beim Klick auf einen editierbaren Chip', () => {
    const itemId = 'modclick-1'
    const meta = makeMeta({
      [HERO_EX_MODS]: [
        {
          id: 'm1',
          field: 'at',
          delta: 2,
          duration: 1,
          permanent: true,
          addedRound: 1,
        },
      ],
    })
    const container = mountEdit(itemId, meta)

    const pop = container.querySelector('.init-hero-ex__mod-pop')
    expect(pop).toBeInstanceOf(HTMLElement)
    // Ausgangslage: Popover ist ausgeblendet.
    expect(pop.style.display).toBe('none')

    const chip = container.querySelector('.init-hero-ex__mod-chip-card')
    expect(chip).toBeInstanceOf(HTMLElement)

    chip.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    // Edit-Klick -> openModPopoverForEdit -> positionModPopover macht es sichtbar.
    expect(pop.style.display).not.toBe('none')
    expect(
      pop.querySelectorAll('.init-hero-ex__mod-pop__rows > *').length
    ).toBeGreaterThan(0)
    const fieldSel = pop.querySelector('select.init-hero-ex__mod-pop__sel')
    expect(fieldSel).toBeInstanceOf(HTMLSelectElement)
    expect(fieldSel.value).toBe('at')
    expect(fieldSel.selectedOptions[0]?.textContent).toBe('AT')
    expect(
      fieldSel.closest('.init-hero-ex__mod-pop__pill-slot')?.classList.contains(
        'init-hero-ex__mod-pop__pill-slot--half'
      )
    ).toBe(false)
  })

  it('blendet abgeleitete Felder aus, wenn Werte ableiten aktiv ist', () => {
    const itemId = 'mod-derive-1'
    const container = mountEdit(itemId)
    const modBtn = container.querySelector('.init-hero-ex__mod-toggle')
    expect(modBtn).toBeInstanceOf(HTMLButtonElement)
    modBtn.click()

    const atCell = container.querySelector(`#hero-ex-${itemId}-at`)?.closest(
      '.init-hero-ex__mod-anchor'
    )
    expect(atCell).toBeInstanceOf(HTMLElement)
    atCell.dispatchEvent(new MouseEvent('click', { bubbles: true }))

    const pop = container.querySelector('.init-hero-ex__mod-pop')
    expect(pop.style.display).not.toBe('none')
    const fieldSel = pop.querySelector('select.init-hero-ex__mod-pop__sel')
    expect(fieldSel).toBeInstanceOf(HTMLSelectElement)
    expect(fieldSel.value).toBe('at')

    const deriveChk = pop.querySelector('.init-hero-ex__mod-pop__derived-chk')
    expect(deriveChk).toBeInstanceOf(HTMLInputElement)
    deriveChk.checked = true
    deriveChk.dispatchEvent(new Event('change', { bubbles: true }))

    const values = Array.from(fieldSel.options).map((o) => o.value)
    expect(values).toContain('mu')
    expect(values).not.toContain('at')
    expect(values).not.toContain('pa')
    expect(values).not.toContain('ib')
    expect(fieldSel.value).toBe('')
  })

  it('aktiviert den SP/TZ-Undo-Button nach einer TP-Aenderung + Commit (Blur)', () => {
    const itemId = 'undo-1'
    const container = mountEdit(itemId)

    const spInp = container.querySelector(`#hero-ex-${itemId}-sp`)
    expect(spInp).toBeInstanceOf(HTMLInputElement)

    const undoBtn = Array.from(
      container.querySelectorAll('.init-hero-ex__sp-tz-label-btn')
    ).find((b) => b.textContent === '<')
    expect(undoBtn).toBeInstanceOf(HTMLButtonElement)
    // Ausgangslage: kein Verlauf -> Undo deaktiviert.
    expect(undoBtn.disabled).toBe(true)

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))

    spInp.value = '7'
    spInp.dispatchEvent(new Event('input', { bubbles: true }))
    spInp.dispatchEvent(new Event('blur', { bubbles: true }))

    // Blur: setTimeout(45) -> commit() pusht den SP/TZ-Checkpoint und
    // ruft syncSpTzHistoryButtons() synchron auf.
    vi.advanceTimersByTime(60)

    expect(undoBtn.disabled).toBe(false)
  })
})
