import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { combatOverlayKey } from './krPrimaryKindIcons.js'
import { ROUND_START_STEP_ID } from './phaseLinks.js'
import { TRACKER_ITEM_META_KEY } from './participants.js'

const obrState = vi.hoisted(() => ({
  items: [] /** @type {any[]} */,
  boundsById: new Map() /** @type {Map<string, any>} */,
  itemsChangeListeners: new Set() /** @type {Set<(items: any[]) => void>} */,
  added: [] /** @type {any[]} */,
  updated: [] /** @type {any[]} */,
  deleted: [] /** @type {string[][]} */,
}))

const combatState = vi.hoisted(() => ({
  started: true,
  round: 1,
  roundIntroPending: false,
  currentItemId: 'hero-a',
  currentPhaseLinkId: null,
  currentTurnSubStep: 'action',
}))

vi.mock('@owlbear-rodeo/sdk', () => ({
  default: {
    isAvailable: true,
    scene: {
      grid: {
        getDpi: vi.fn(async () => 150),
      },
      items: {
        getItems: vi.fn(async () => obrState.items),
        getItemBounds: vi.fn(async (ids) => obrState.boundsById.get(ids[0]) ?? null),
        addItems: vi.fn(async (arr) => {
          obrState.added.push(...arr)
          obrState.items.push(...arr)
        }),
        deleteItems: vi.fn(async (ids) => {
          obrState.deleted.push(ids)
          obrState.items = obrState.items.filter((i) => !ids.includes(i.id))
        }),
        updateItems: vi.fn(async (ids, updater) => {
          const targets = obrState.items.filter((i) => ids.includes(i.id))
          updater(targets)
          obrState.updated.push(...targets.map((t) => structuredClone(t)))
        }),
        onChange: vi.fn((fn) => {
          obrState.itemsChangeListeners.add(fn)
          return () => obrState.itemsChangeListeners.delete(fn)
        }),
      },
    },
  },
  buildLabel: () => {
    const item = { text: { style: {} }, style: {} }
    const b = {
      id(v) { item.id = v; return b },
      plainText(v) { item.text.plainText = v; return b },
      position(v) { item.position = v; return b },
      attachedTo(v) { item.attachedTo = v; return b },
      disableAttachmentBehavior(v) { item.disableAttachmentBehavior = v; return b },
      fontSize(v) { item.text.style.fontSize = v; return b },
      fontWeight(v) { item.text.style.fontWeight = v; return b },
      textAlign(v) { item.text.style.textAlign = v; return b },
      textAlignVertical(v) { item.text.style.textAlignVertical = v; return b },
      fillColor(v) { item.text.style.fillColor = v; return b },
      backgroundColor(v) { item.style.backgroundColor = v; return b },
      backgroundOpacity(v) { item.style.backgroundOpacity = v; return b },
      cornerRadius(v) { item.style.cornerRadius = v; return b },
      padding(v) { item.text.style.padding = v; return b },
      layer(v) { item.layer = v; return b },
      rotation(v) { item.rotation = v; return b },
      locked(v) { item.locked = v; return b },
      disableHit(v) { item.disableHit = v; return b },
      visible(v) { item.visible = v; return b },
      name(v) { item.name = v; return b },
      metadata(v) { item.metadata = v; return b },
      build() { return item },
    }
    return b
  },
}))

vi.mock('./editAccess.js', () => ({
  isGmSync: vi.fn(() => true),
}))

vi.mock('./combatRoom.js', () => ({
  getCombat: vi.fn(() => ({ ...combatState })),
  onCombatChange: vi.fn(() => () => {}),
  onActionStampsChange: vi.fn(() => () => {}),
}))

import {
  buildTurnActionLabelItem,
  KIND_LABEL,
  labelPositionFromImageToken,
  resolveTurnActionLabelTarget,
  resolveTurnActionLabelText,
  setupHeroActionLabel,
  TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR,
  TURN_ACTION_LABEL_ID,
} from './heroActionLabel.js'

async function flushPromises() {
  for (let i = 0; i < 16; i++) await Promise.resolve()
}

beforeEach(() => {
  obrState.items = []
  obrState.boundsById.clear()
  obrState.itemsChangeListeners.clear()
  obrState.added = []
  obrState.updated = []
  obrState.deleted = []
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('resolveTurnActionLabelText', () => {
  it('Mutter: krFirstSlotKind ang', () => {
    expect(
      resolveTurnActionLabelText({ krFirstSlotKind: 'ang' }, null)
    ).toBe(KIND_LABEL.ang)
  })

  it('2.AO: Slot uo', () => {
    expect(
      resolveTurnActionLabelText(
        {
          phases: { links: [{ id: 'zao1', parentId: null }] },
          krZaoSlots: { zao1: { kind: 'uo', marks: 1 } },
        },
        'zao1'
      )
    ).toBe(KIND_LABEL.uo)
  })

  it('z.AT heroExtra ang', () => {
    expect(
      resolveTurnActionLabelText(
        {
          phases: {
            links: [{ id: 'zat1', parentId: null, heroExtra: 'ang' }],
          },
        },
        'zat1'
      )
    ).toBe(KIND_LABEL.ang)
  })
})

describe('resolveTurnActionLabelTarget', () => {
  it('null wenn Kampf nicht läuft', () => {
    expect(resolveTurnActionLabelTarget({ started: false })).toBeNull()
  })

  it('null an roundStart', () => {
    expect(
      resolveTurnActionLabelTarget({
        started: true,
        roundIntroPending: false,
        currentItemId: ROUND_START_STEP_ID,
        currentPhaseLinkId: null,
      })
    ).toBeNull()
  })

  it('liefert owner bei aktivem Token', () => {
    const t = resolveTurnActionLabelTarget({
      started: true,
      roundIntroPending: false,
      currentItemId: 'hero-a',
      currentPhaseLinkId: null,
      currentTurnSubStep: 'action',
    })
    expect(t).toMatchObject({ ownerId: 'hero-a', phaseLinkId: null })
  })
})

describe('combatOverlayKey (Nav-Refresh)', () => {
  it('unterscheidet Phase-Link', () => {
    const a = combatOverlayKey({
      currentItemId: 'h1',
      currentPhaseLinkId: 'z1',
      currentTurnSubStep: 'action',
    })
    const b = combatOverlayKey({
      currentItemId: 'h1',
      currentPhaseLinkId: 'z2',
      currentTurnSubStep: 'action',
    })
    expect(a).not.toBe(b)
  })
})

describe('Map-Sprechblase bewegt sich mit dem Charakter-Token', () => {
  it('berechnet Position direkt aus Image-Token-Geometrie (inkl. Grid-Offset & Scale)', () => {
    const pos = labelPositionFromImageToken(
      {
        position: { x: 300, y: 400 },
        image: { width: 256, height: 256 },
        grid: { dpi: 256, offset: { x: 128, y: 128 } },
        scale: { x: 1, y: 1 },
      },
      150
    )
    // Token 150x150 zentriert bei (300, 400) → Oberkante 325, -40 -10 = 275
    expect(pos).toEqual({ x: 300, y: 275 })
  })

  it('hängt das Label ungesperrt auf Layer ATTACHMENT an das Token (POSITION aktiv, ROTATION/SCALE entkoppelt)', () => {
    const label = buildTurnActionLabelItem(
      'ang',
      { id: 'hero-a', visible: true },
      { x: 100, y: 20 },
      '#2e7d32'
    )
    expect(label.id).toBe(TURN_ACTION_LABEL_ID)
    expect(label.layer).toBe('ATTACHMENT')
    expect(label.locked).toBe(false)
    expect(label.disableHit).toBe(true)
    expect(label.attachedTo).toBe('hero-a')
    expect(label.disableAttachmentBehavior).toEqual([
      ...TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR,
    ])
    expect(label.disableAttachmentBehavior).not.toContain('POSITION')
    expect(label.disableAttachmentBehavior).not.toContain('VISIBLE')
    expect(label.disableAttachmentBehavior).not.toContain('DELETE')
  })

  it('folgt bewegtem Image-Token auch wenn getItemBounds veraltet ist, ohne Update-Schleife', async () => {
    const heroToken = {
      id: 'hero-a',
      name: 'Alrik',
      visible: true,
      position: { x: 300, y: 400 },
      image: { width: 256, height: 256 },
      grid: { dpi: 256, offset: { x: 128, y: 128 } },
      scale: { x: 1, y: 1 },
      metadata: {
        [TRACKER_ITEM_META_KEY]: {
          initiative: '14',
          krFirstSlotKind: 'ang',
        },
      },
    }
    obrState.items = [heroToken]
    // Absichtlich veraltete Bounds — Image-Geometrie muss gewinnen!
    obrState.boundsById.set('hero-a', {
      center: { x: 300, y: 400 },
      height: 150,
    })

    const api = setupHeroActionLabel()
    await flushPromises()

    expect(obrState.added.length).toBe(1)
    expect(obrState.added[0].layer).toBe('ATTACHMENT')
    expect(obrState.added[0].locked).toBe(false)
    expect(obrState.added[0].attachedTo).toBe('hero-a')
    expect(obrState.added[0].position).toEqual({ x: 300, y: 275 })

    // Fall 1: Charakter bewegt sich nach (700, 600), aber Sprechblase hängt noch auf alter Position
    // (z. B. Spieler hat Token bewegt) — getItemBounds liefert sogar noch alten Wert!
    obrState.updated.length = 0
    heroToken.position = { x: 700, y: 600 }
    for (const fn of obrState.itemsChangeListeners) fn(obrState.items)
    await flushPromises()

    expect(obrState.updated.length).toBe(1)
    expect(obrState.updated[0].position).toEqual({ x: 700, y: 475 })
    expect(obrState.updated[0].attachedTo).toBe('hero-a')
    expect(obrState.updated[0].locked).toBe(false)

    // Fall 2: Folge-onChange mit bereits synchroner Position → kein weiteres updateItems (keine Schleife!)
    obrState.updated.length = 0
    for (const fn of obrState.itemsChangeListeners) fn(obrState.items)
    await flushPromises()
    expect(obrState.updated.length).toBe(0)

    api.cleanup()
  })
})
