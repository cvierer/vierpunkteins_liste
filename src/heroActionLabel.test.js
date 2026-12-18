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
    const item = { text: {}, style: {} }
    const b = {
      id(v) { item.id = v; return b },
      plainText(v) { item.text.plainText = v; return b },
      position(v) { item.position = v; return b },
      attachedTo(v) { item.attachedTo = v; return b },
      disableAttachmentBehavior(v) { item.disableAttachmentBehavior = v; return b },
      fontSize(v) { item.text.fontSize = v; return b },
      fontWeight(v) { item.text.fontWeight = v; return b },
      textAlign(v) { item.text.textAlign = v; return b },
      textAlignVertical(v) { item.text.textAlignVertical = v; return b },
      fillColor(v) { item.text.fillColor = v; return b },
      backgroundColor(v) { item.style.backgroundColor = v; return b },
      backgroundOpacity(v) { item.style.backgroundOpacity = v; return b },
      cornerRadius(v) { item.style.cornerRadius = v; return b },
      padding(v) { item.style.padding = v; return b },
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
  resolveTurnActionLabelTarget,
  resolveTurnActionLabelText,
  setupHeroActionLabel,
  TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR,
  TURN_ACTION_LABEL_ID,
} from './heroActionLabel.js'

async function flushPromises() {
  for (let i = 0; i < 12; i++) await Promise.resolve()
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
  it('hängt das Label über attachedTo an das Token (POSITION aktiv, ROTATION/SCALE entkoppelt)', () => {
    const label = buildTurnActionLabelItem(
      'ang',
      { id: 'hero-a', visible: true },
      { x: 100, y: 20 },
      '#2e7d32'
    )
    expect(label.id).toBe(TURN_ACTION_LABEL_ID)
    expect(label.attachedTo).toBe('hero-a')
    expect(label.disableAttachmentBehavior).toEqual([
      ...TURN_ACTION_DISABLED_ATTACHMENT_BEHAVIOR,
    ])
    expect(label.disableAttachmentBehavior).not.toContain('POSITION')
    expect(label.disableAttachmentBehavior).not.toContain('VISIBLE')
    expect(label.disableAttachmentBehavior).not.toContain('DELETE')
  })

  it('zieht Position + Attachment nach wenn Token bewegt wurde und vermeidet Update-Schleife wenn bereits synchron', async () => {
    obrState.items = [
      {
        id: 'hero-a',
        name: 'Alrik',
        visible: true,
        position: { x: 100, y: 100 },
        metadata: {
          [TRACKER_ITEM_META_KEY]: {
            initiative: '14',
            krFirstSlotKind: 'ang',
          },
        },
      },
    ]
    obrState.boundsById.set('hero-a', {
      center: { x: 100, y: 100 },
      height: 100,
    })

    const api = setupHeroActionLabel()
    await flushPromises()

    expect(obrState.added.length).toBe(1)
    expect(obrState.added[0].attachedTo).toBe('hero-a')
    expect(obrState.added[0].position).toEqual({ x: 100, y: 0 })

    // Fall 1: Token bewegt sich auf (400, 300), Owlbear bewegt das angehängte Label nativ mit
    obrState.updated.length = 0
    obrState.boundsById.set('hero-a', {
      center: { x: 400, y: 300 },
      height: 100,
    })
    const badge = obrState.items.find((i) => i.id === TURN_ACTION_LABEL_ID)
    badge.position = { x: 400, y: 200 }
    for (const fn of obrState.itemsChangeListeners) fn(obrState.items)
    await flushPromises()
    expect(obrState.updated.length).toBe(0)

    // Fall 2: Legacy/gedriftete Position oder fehlendes attachedTo → wird sauber nachgezogen
    badge.attachedTo = undefined
    badge.position = { x: 100, y: 0 }
    for (const fn of obrState.itemsChangeListeners) fn(obrState.items)
    await flushPromises()
    expect(obrState.updated.length).toBe(1)
    expect(obrState.updated[0].position).toEqual({ x: 400, y: 200 })
    expect(obrState.updated[0].attachedTo).toBe('hero-a')

    api.cleanup()
  })
})
