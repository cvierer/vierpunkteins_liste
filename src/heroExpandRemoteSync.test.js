// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildHeroSettingsPanelHtml } from './heroSettingsPanelDom.js'
import { hzWKey } from './hitZoneMeta.js'

const itemsChangeListeners = vi.hoisted(() => new Set())

const obr = vi.hoisted(() => {
  const unsub = () => {}
  const items = []
  return {
    items,
    default: {
      scene: {
        items: {
          getItems: vi.fn(async () => items),
          onChange: vi.fn((fn) => {
            itemsChangeListeners.add(fn)
            return () => itemsChangeListeners.delete(fn)
          }),
          updateItems: vi.fn(async () => {}),
        },
      },
      player: {
        id: 'gm-1',
        onChange: vi.fn(() => unsub),
        getRole: vi.fn(async () => 'GM'),
        getSelection: vi.fn(async () => []),
        select: vi.fn(async () => {}),
      },
      action: {
        onOpenChange: vi.fn(() => unsub),
        isOpen: vi.fn(async () => false),
      },
      room: {
        getMetadata: vi.fn(async () => ({})),
        setMetadata: vi.fn(async () => {}),
        onMetadataChange: vi.fn(() => unsub),
      },
    },
  }
})

vi.mock('@owlbear-rodeo/sdk', () => ({
  default: obr.default,
  isImage: () => false,
  isLabel: () => false,
}))

vi.mock('./editAccess.js', () => ({
  isGmSync: vi.fn(() => true),
  canEditSceneItem: vi.fn(() => true),
  getPlayerIdSync: vi.fn(() => 'gm-1'),
  initEditAccess: vi.fn(async () => {}),
}))

let rafSpy

async function flushPromises() {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function buildListScaffold() {
  const host = document.createElement('div')
  host.id = 'initiative-list-host'
  const scroll = document.createElement('div')
  scroll.className = 'initiative-list-scroll'
  const inner = document.createElement('div')
  inner.className = 'initiative-list-scroll-inner'
  const ul = document.createElement('ul')
  ul.className = 'initiative-list'
  inner.appendChild(ul)
  scroll.appendChild(inner)
  host.appendChild(scroll)
  document.body.appendChild(host)
  return ul
}

function countActiveWoundsForZone(row, zoneId) {
  const rsInp = row.querySelector(`input[id$="-hz-${zoneId}-rs"]`)
  const cell = rsInp?.closest('.init-hero-ex__micro-cell--wappen')
  if (!cell) return -1
  return cell.querySelectorAll('.init-hero-ex__wappen-dot--on').length
}

beforeEach(() => {
  itemsChangeListeners.clear()
  rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(performance.now())
    return 0
  })
})

afterEach(() => {
  rafSpy?.mockRestore()
  document.body.innerHTML = ''
  vi.clearAllMocks()
  obr.default.scene.items.getItems.mockImplementation(async () => obr.items)
  obr.default.scene.items.updateItems.mockImplementation(async () => {})
})

describe('Helden-Einstellungen Zusatzfeld-Label', () => {
  it('zeigt "Zusatzfeld links neben AE Astralenergie" statt "(zwischen AE und IB)"', () => {
    const html = buildHeroSettingsPanelHtml()
    expect(html).toContain('Zusatzfeld links neben AE Astralenergie')
    expect(html).not.toContain('Zusatzfeld (zwischen AE und IB)')
  })
})

describe('GM sieht Wunden-Klicks eines Spielers im Heldenblock', () => {
  it('synchronisiert Wunden (Setzen & Entfernen) und LE live in den beim GM offenen Heldenblock', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { setupInitiativeList } = await import('./initiativeList.js')

    const makeHero = (metaExtra = {}) => ({
      id: 'hero-player-1',
      name: 'Spielerheld',
      visible: true,
      createdUserId: 'player-a',
      metadata: {
        [TRACKER_ITEM_META_KEY]: {
          initiative: '14',
          phases: { links: [] },
          heroExLe: '30',
          heroExLeMax: '30',
          ...metaExtra,
        },
      },
    })

    obr.items.length = 0
    obr.items.push(makeHero())

    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)
    await flushPromises()

    // GM öffnet den Heldenblock des Spielerhelden
    const expandBtn = ul.querySelector(
      'li[data-item-id="hero-player-1"] .init-row-expand-toggle'
    )
    expect(expandBtn).not.toBeNull()
    expandBtn.click()
    await flushPromises()

    let row = ul.querySelector('li[data-item-id="hero-player-1"]')
    expect(countActiveWoundsForZone(row, 'kopf')).toBe(0)
    expect(countActiveWoundsForZone(row, 'brust')).toBe(0)

    // Spieler klickt 2 Wunden am Kopf und 1 Wunde an der Brust (Remote-Update über OBR)
    obr.items.length = 0
    obr.items.push(
      makeHero({
        [hzWKey('kopf')]: 2,
        [hzWKey('brust')]: 1,
        heroExLe: '22',
      })
    )
    for (const fn of itemsChangeListeners) fn(obr.items)
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-1"]')
    expect(countActiveWoundsForZone(row, 'kopf')).toBe(2)
    expect(countActiveWoundsForZone(row, 'brust')).toBe(1)
    const leInp = row.querySelector('#hero-ex-hero-player-1-le')
    expect(leInp?.value).toBe('22')

    // Spieler entfernt Kopf-Wunden wieder
    obr.items.length = 0
    obr.items.push(
      makeHero({
        [hzWKey('brust')]: 1,
        heroExLe: '22',
      })
    )
    for (const fn of itemsChangeListeners) fn(obr.items)
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-1"]')
    expect(countActiveWoundsForZone(row, 'kopf')).toBe(0)
    expect(countActiveWoundsForZone(row, 'brust')).toBe(1)

    // GM klappt zu, Spieler setzt 3. Kopf-Wunde, GM klappt wieder auf
    const toggleAgain = row.querySelector('.init-row-expand-toggle')
    toggleAgain.click()
    await flushPromises()

    obr.items.length = 0
    obr.items.push(
      makeHero({
        [hzWKey('kopf')]: 3,
        [hzWKey('brust')]: 1,
        heroExLe: '22',
      })
    )
    for (const fn of itemsChangeListeners) fn(obr.items)
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-1"]')
    row.querySelector('.init-row-expand-toggle').click()
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-1"]')
    expect(countActiveWoundsForZone(row, 'kopf')).toBe(3)
    expect(countActiveWoundsForZone(row, 'brust')).toBe(1)

    teardown()
  })

  it('übernimmt IB/BE/W6 eines Spielers live in den beim GM offenen Heldenblock', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { setupInitiativeList } = await import('./initiativeList.js')

    const makeHero = (metaExtra = {}) => ({
      id: 'hero-player-ib',
      name: 'Spielerheld',
      visible: true,
      createdUserId: 'player-a',
      metadata: {
        [TRACKER_ITEM_META_KEY]: {
          initiative: '14',
          phases: { links: [] },
          heroExLe: '30',
          heroExLeMax: '30',
          ...metaExtra,
        },
      },
    })

    obr.items.length = 0
    obr.items.push(makeHero())

    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)
    await flushPromises()

    const expandBtn = ul.querySelector(
      'li[data-item-id="hero-player-ib"] .init-row-expand-toggle'
    )
    expect(expandBtn).not.toBeNull()
    expandBtn.click()
    await flushPromises()

    let row = ul.querySelector('li[data-item-id="hero-player-ib"]')
    expect(row.querySelector('#hero-ex-hero-player-ib-ib')?.value).toBe('')
    expect(row.querySelector('#hero-ex-hero-player-ib-be')?.value).toBe('')
    expect(row.querySelector('#hero-ex-hero-player-ib-w6')?.value).toBe('')

    obr.items.length = 0
    obr.items.push(
      makeHero({
        heroExIb: '12',
        heroExBe: '2',
        heroExW6: '4',
      })
    )
    for (const fn of itemsChangeListeners) fn(obr.items)
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-ib"]')
    expect(row.querySelector('#hero-ex-hero-player-ib-ib')?.value).toBe('12')
    expect(row.querySelector('#hero-ex-hero-player-ib-be')?.value).toBe('2')
    expect(row.querySelector('#hero-ex-hero-player-ib-w6')?.value).toBe('4')

    teardown()
  })

  it('zeigt W6-Änderung des Spielers auch wenn der GM ein Feld im Heldenblock fokussiert hat', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { setupInitiativeList } = await import('./initiativeList.js')

    const makeHero = (metaExtra = {}) => ({
      id: 'hero-player-w6',
      name: 'Spielerheld',
      visible: true,
      createdUserId: 'player-a',
      metadata: {
        [TRACKER_ITEM_META_KEY]: {
          initiative: '14',
          phases: { links: [] },
          heroExLe: '30',
          heroExLeMax: '30',
          heroExW6: '6',
          heroExAt: '12',
          ...metaExtra,
        },
      },
    })

    obr.items.length = 0
    obr.items.push(makeHero())
    obr.default.scene.items.updateItems.mockImplementation(async (_ids, fn) => {
      const drafts = obr.items.map((it) => structuredClone(it))
      fn(drafts)
      obr.items.length = 0
      obr.items.push(...drafts)
    })

    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)
    await flushPromises()

    const expandBtn = ul.querySelector(
      'li[data-item-id="hero-player-w6"] .init-row-expand-toggle'
    )
    expandBtn.click()
    await flushPromises()

    let row = ul.querySelector('li[data-item-id="hero-player-w6"]')
    const gmAt = row.querySelector('#hero-ex-hero-player-w6-at')
    expect(gmAt).toBeInstanceOf(HTMLInputElement)
    gmAt.focus()
    expect(row.querySelector('#hero-ex-hero-player-w6-w6')?.value).toBe('6')

    obr.items.length = 0
    obr.items.push(makeHero({ heroExW6: '3' }))
    for (const fn of itemsChangeListeners) fn(obr.items)
    await flushPromises()
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-w6"]')
    expect(row.querySelector('#hero-ex-hero-player-w6-w6')?.value).toBe('3')
    expect(
      obr.items[0]?.metadata?.[TRACKER_ITEM_META_KEY]?.heroExW6
    ).toBe('3')

    const gmW6 = row.querySelector('#hero-ex-hero-player-w6-w6')
    expect(gmW6).toBeInstanceOf(HTMLInputElement)
    gmW6.focus()

    obr.items.length = 0
    obr.items.push(makeHero({ heroExW6: '5' }))
    for (const fn of itemsChangeListeners) fn(obr.items)
    await flushPromises()
    await flushPromises()

    row = ul.querySelector('li[data-item-id="hero-player-w6"]')
    expect(row.querySelector('#hero-ex-hero-player-w6-w6')?.value).toBe('5')
    expect(
      obr.items[0]?.metadata?.[TRACKER_ITEM_META_KEY]?.heroExW6
    ).toBe('5')

    teardown()
  })

  it('übernimmt PA/AW/IB/BE/W6/Eigenschaften trotz veraltetem getItems-Refetch', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { setupInitiativeList } = await import('./initiativeList.js')
    const { hzRsKey } = await import('./hitZoneMeta.js')

    const makeHero = (metaExtra = {}) => ({
      id: 'hero-player-fields',
      name: 'Spielerheld',
      visible: true,
      createdUserId: 'player-a',
      metadata: {
        [TRACKER_ITEM_META_KEY]: {
          initiative: '14',
          phases: { links: [] },
          heroExLe: '30',
          heroExLeMax: '30',
          heroExPa: '10',
          heroExA: '8',
          heroExIb: '11',
          heroExBe: '1',
          heroExW6: '6',
          heroExMu: '13',
          heroExKl: '12',
          heroExIn: '11',
          heroExCh: '10',
          heroExFf: '9',
          heroExGe: '12',
          heroExKo: '14',
          heroExKk: '13',
          heroExMr: '4',
          heroExWs: '7',
          [hzRsKey('kopf')]: '2',
          heroExRev: 1,
          ...metaExtra,
        },
      },
    })

    const stale = [makeHero()]
    obr.items.length = 0
    obr.items.push(...stale)
    obr.default.scene.items.getItems.mockImplementation(async () => stale)

    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)
    await flushPromises()

    ul.querySelector(
      'li[data-item-id="hero-player-fields"] .init-row-expand-toggle'
    ).click()
    await flushPromises()

    const fresh = [
      makeHero({
        heroExPa: '7',
        heroExA: '6',
        heroExIb: '12',
        heroExBe: '2',
        heroExW6: '3',
        heroExMu: '14',
        heroExKl: '13',
        heroExIn: '12',
        heroExCh: '11',
        heroExFf: '10',
        heroExGe: '13',
        heroExKo: '15',
        heroExKk: '14',
        heroExMr: '5',
        heroExWs: '6',
        [hzRsKey('kopf')]: '4',
        heroExRev: 2,
      }),
    ]
    for (const fn of itemsChangeListeners) fn(fresh)
    await flushPromises()
    await flushPromises()

    const row = ul.querySelector('li[data-item-id="hero-player-fields"]')
    const expectVal = (suf, val) => {
      const el = row?.querySelector(`#hero-ex-hero-player-fields-${suf}`)
      expect(el, `missing #hero-ex-hero-player-fields-${suf}`).toBeTruthy()
      expect(el?.value, suf).toBe(val)
    }
    expectVal('pa', '7')
    expectVal('a', '6')
    expectVal('ib', '12')
    expectVal('be', '2')
    expectVal('w6', '3')
    expectVal('mu', '14')
    expectVal('kl', '13')
    expectVal('inn', '12')
    expectVal('ch', '11')
    expectVal('ff', '10')
    expectVal('ge', '13')
    expectVal('ko', '15')
    expectVal('kk', '14')
    expectVal('mr', '5')
    expectVal('ws', '6')
    expect(
      row.querySelector('#hero-ex-hero-player-fields-hz-kopf-rs')?.value
    ).toBe('4')

    teardown()
  })
})
