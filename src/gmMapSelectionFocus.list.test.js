// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const obr = vi.hoisted(() => {
  const unsub = () => {}
  const items = []
  const playerListeners = new Set()
  let selection = []
  return {
    items,
    playerListeners,
    getSelection: () => selection,
    setSelection: (ids) => {
      selection = ids
    },
    default: {
      scene: {
        items: {
          getItems: vi.fn(async () => items),
          onChange: vi.fn(() => unsub),
          updateItems: vi.fn(async () => {}),
        },
      },
      player: {
        id: 'player-gm',
        onChange: vi.fn((fn) => {
          playerListeners.add(fn)
          return () => playerListeners.delete(fn)
        }),
        getRole: vi.fn(async () => 'GM'),
        getSelection: vi.fn(async () => selection),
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

vi.mock('./editAccess.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    isGmSync: vi.fn(() => true),
    canEditSceneItem: vi.fn(() => true),
  }
})

let rafSpy
let flushPromises

beforeEach(() => {
  obr.items.length = 0
  obr.setSelection([])
  obr.playerListeners.clear()
  rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(performance.now())
    return 0
  })
  flushPromises = async () => {
    for (let i = 0; i < 16; i++) await Promise.resolve()
  }
})

afterEach(() => {
  rafSpy?.mockRestore()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

function buildListScaffold() {
  const scroll = document.createElement('div')
  scroll.className = 'initiative-list-scroll'
  const inner = document.createElement('div')
  inner.className = 'initiative-list-scroll-inner'
  const ul = document.createElement('ul')
  ul.className = 'initiative-list'
  inner.appendChild(ul)
  scroll.appendChild(inner)
  document.body.appendChild(scroll)
  return ul
}

describe('GM-Kartenauswahl springt zur Heldenzeile', () => {
  it('klappt die Werte des auf der Karte gewählten Helden auf', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    obr.items.push(
      {
        id: 'hero-a',
        name: 'Alrik',
        visible: true,
        metadata: {
          [TRACKER_ITEM_META_KEY]: { initiative: '14', phases: { links: [] } },
        },
      },
      {
        id: 'hero-b',
        name: 'Berta',
        visible: true,
        metadata: {
          [TRACKER_ITEM_META_KEY]: { initiative: '11', phases: { links: [] } },
        },
      }
    )

    const { setupInitiativeList } = await import('./initiativeList.js')
    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)
    await flushPromises()
    await flushPromises()
    await flushPromises()

    expect(
      ul.querySelector('li[data-item-id="hero-b"].init-row--extras-open')
    ).toBeNull()

    const expandA = ul.querySelector(
      'li[data-item-id="hero-a"] .init-row-expand-toggle'
    )
    expect(expandA).toBeInstanceOf(HTMLButtonElement)
    expandA.click()
    await flushPromises()
    expect(
      ul.querySelector('li[data-item-id="hero-a"].init-row--extras-open')
    ).not.toBeNull()

    obr.setSelection(['hero-b'])
    for (const fn of obr.playerListeners) fn()
    await flushPromises()
    await flushPromises()

    const row = ul.querySelector('li[data-item-id="hero-b"]')
    expect(row).toBeInstanceOf(HTMLElement)
    expect(row.classList.contains('init-row--extras-open')).toBe(true)
    const panel = row.querySelector('.init-row-extra-panel')
    expect(panel).toBeInstanceOf(HTMLElement)
    expect(panel.hidden).toBe(false)

    const rowA = ul.querySelector('li[data-item-id="hero-a"]')
    expect(rowA).toBeInstanceOf(HTMLElement)
    expect(rowA.classList.contains('init-row--extras-open')).toBe(false)
    const panelA = rowA.querySelector('.init-row-extra-panel')
    if (panelA) expect(panelA.hidden).toBe(true)

    teardown()
  })
})
