// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mutedHeroColor } from './heroColors.js'

const combatState = vi.hoisted(() => ({
  started: true,
  round: 1,
  roundIntroPending: false,
  currentItemId: 'hero-foreign',
  currentPhaseLinkId: null,
}))

const actionStampsState = vi.hoisted(() => ({
  entries: [] /** @type {object[]} */,
}))

const localAddedItems = vi.hoisted(() => [] /** @type {object[]} */)

const obr = vi.hoisted(() => {
  const unsub = () => {}
  const items = []
  return {
    items,
    default: {
      isAvailable: true,
      scene: {
        grid: {
          getDpi: vi.fn(async () => 150),
        },
        items: {
          getItems: vi.fn(async () => items),
          onChange: vi.fn(() => unsub),
          updateItems: vi.fn(async () => {}),
        },
        local: {
          getItems: vi.fn(async () => []),
          addItems: vi.fn(async (arr) => {
            localAddedItems.push(...arr)
          }),
          deleteItems: vi.fn(async () => {}),
        },
      },
      player: {
        id: 'player-viewer',
        onChange: vi.fn(() => unsub),
        getRole: vi.fn(async () => 'PLAYER'),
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
  isImage: (item) => item?.type === 'IMAGE',
  isLabel: () => false,
  buildShape: () => {
    const obj = { style: {} }
    const builder = {
      id(v) { obj.id = v; return builder },
      name(v) { obj.name = v; return builder },
      layer(v) { obj.layer = v; return builder },
      shapeType(v) { obj.shapeType = v; return builder },
      width(v) { obj.width = v; return builder },
      height(v) { obj.height = v; return builder },
      position(v) { obj.position = v; return builder },
      rotation(v) { obj.rotation = v; return builder },
      fillColor(v) { obj.style.fillColor = v; return builder },
      fillOpacity(v) { obj.style.fillOpacity = v; return builder },
      strokeColor(v) { obj.style.strokeColor = v; return builder },
      strokeOpacity(v) { obj.style.strokeOpacity = v; return builder },
      strokeWidth(v) { obj.style.strokeWidth = v; return builder },
      locked(v) { obj.locked = v; return builder },
      disableHit(v) { obj.disableHit = v; return builder },
      visible(v) { obj.visible = v; return builder },
      zIndex(v) { obj.zIndex = v; return builder },
      build() { return obj },
    }
    return builder
  },
}))

vi.mock('./editAccess.js', () => ({
  isGmSync: vi.fn(() => false),
  canEditSceneItem: vi.fn(() => false),
  getPlayerIdSync: vi.fn(() => 'player-viewer'),
  initEditAccess: vi.fn(async () => {}),
}))

vi.mock('./combatRoom.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getCombat: vi.fn(() => ({ ...combatState })),
    getActionStamps: vi.fn(() => ({ entries: [...actionStampsState.entries] })),
    getIniTieOrder: vi.fn(() => []),
    onCombatChange: vi.fn(() => () => {}),
    onActionStampsChange: vi.fn(() => () => {}),
    onIniTieOrderChange: vi.fn(() => () => {}),
  }
})

let rafSpy

function normalizeCssColor(color) {
  const probe = document.createElement('span')
  probe.style.color = color
  return probe.style.color
}

async function flushPromises() {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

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

beforeEach(() => {
  localAddedItems.length = 0
  actionStampsState.entries = []
  rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(performance.now())
    return 0
  })
})

afterEach(() => {
  rafSpy?.mockRestore()
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('Spielerfarben fuer alle wie beim GM', () => {
  it('zeigt fremde Heldenfarben inkl. Aktionsstempel auch fuer Nicht-GM-Spieler', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { HERO_BG_COLOR } = await import('./heroColors.js')
    const foreignColor = '#2e7d32'
    const expectedTint = normalizeCssColor(mutedHeroColor(foreignColor))

    obr.items.length = 0
    obr.items.push({
      id: 'hero-foreign',
      name: 'Fremder Held',
      visible: true,
      createdUserId: 'other-player',
      metadata: {
        [TRACKER_ITEM_META_KEY]: {
          initiative: '15',
          phases: { links: [] },
          [HERO_BG_COLOR]: foreignColor,
          krAng: 1,
          krAbw: 1,
          krFa: 2,
        },
      },
    })

    actionStampsState.entries = [
      {
        id: 'stamp-foreign-abw',
        itemId: 'hero-foreign',
        field: 'krAbw',
        anchorRowId: 'hero-foreign',
        anchorPhaseLinkId: null,
        ownerName: 'Fremder Held',
      },
    ]

    const { setupInitiativeList } = await import('./initiativeList.js')
    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)
    await flushPromises()

    const row = ul.querySelector('li[data-item-id="hero-foreign"]')
    expect(row).not.toBeNull()

    // 1. Name-Akzentfarbe
    const nameEl = row.querySelector('.init-row-name')
    expect(nameEl?.classList.contains('init-row-name--hero-color')).toBe(true)
    expect(nameEl?.style.color).toBe(normalizeCssColor(foreignColor))

    // 2. Primäraktions-Icon
    const primarySvg = row.querySelector('.init-kr-primary-kind__svg')
    expect(primarySvg?.style.color).toBe(expectedTint)

    // 3. Abwehr-Schilde
    const shields = row.querySelector('.init-kr-abw-shields')
    expect(shields?.style.color).toBe(expectedTint)

    // 4. Freie-Aktionen-Blitze
    const bolts = row.querySelector('.init-fa-cell__bolts')
    expect(bolts?.style.color).toBe(expectedTint)

    // 5. Aktionsstempel neben INI in Heldenfarbe (wie beim GM)
    const stampSvg = row.querySelector(
      '.init-col-abw-stamps .init-stamp-panel__seg--abw svg'
    )
    expect(stampSvg).not.toBeNull()
    expect(stampSvg?.style.color).toBe(expectedTint)

    teardown()
  })

  it('entfernt beide "Fremde Heldenfarben ausblenden"-Optionen aus den Einstellungen', async () => {
    const { setupSettingsPanel } = await import('./settingsPanel.js')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const teardown = setupSettingsPanel(host)

    expect(document.querySelector('[data-kampf-setting-hide-foreign-room]')).toBeNull()
    expect(document.querySelector('[data-kampf-setting-hide-foreign-hero-colors]')).toBeNull()
    expect(document.body.textContent).not.toMatch(/Fremde Heldenfarben ausblenden/i)

    teardown()
  })

  it('faerbt Orientierungsringe fuer Nicht-GM in der Heldenfarbe fremder Tokens', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { HERO_BG_COLOR } = await import('./heroColors.js')
    const { syncHeroOrientationRings } = await import('./heroOrientationRingsOverlay.js')
    const foreignColor = '#c62828'

    await syncHeroOrientationRings(
      [
        {
          id: 'tok-foreign',
          type: 'IMAGE',
          layer: 'CHARACTER',
          visible: true,
          position: { x: 100, y: 100 },
          rotation: 0,
          image: { width: 256, height: 256 },
          grid: { dpi: 150, offset: { x: 0, y: 0 } },
          metadata: {
            [TRACKER_ITEM_META_KEY]: {
              initiative: '10',
              [HERO_BG_COLOR]: foreignColor,
            },
          },
        },
      ],
      { show: true, isGm: false, sceneDpi: 150 }
    )

    expect(localAddedItems.length).toBe(6)
    const colorRing = localAddedItems.find(
      (it) => it.id === 'vierpunkteins/hero-orientation/ring/tok-foreign'
    )
    const colorMarker = localAddedItems.find(
      (it) => it.id === 'vierpunkteins/hero-orientation/marker/tok-foreign'
    )
    expect(colorRing?.style.strokeColor).toBe(foreignColor)
    expect(colorMarker?.style.fillColor).toBe(foreignColor)
    expect(
      localAddedItems.some(
        (it) => it.style.strokeColor === '#111111' || it.style.fillColor === '#111111'
      )
    ).toBe(true)
    expect(
      localAddedItems.some(
        (it) => it.style.strokeColor === '#ffffff' || it.style.fillColor === '#ffffff'
      )
    ).toBe(true)
  })
})
