// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROUND_START_STEP_ID } from './combatStepIds.js'

const combatState = vi.hoisted(() => ({
  started: true,
  round: 1,
  roundIntroPending: false,
  currentItemId: '',
  currentPhaseLinkId: null,
  currentTurnSubStep: 'action',
}))

const combatListeners = vi.hoisted(() => new Set())

const obr = vi.hoisted(() => {
  const unsub = () => {}
  const items = []
  return {
    items,
    default: {
      scene: {
        items: {
          getItems: vi.fn(async (filter) => {
            if (Array.isArray(filter)) {
              const idSet = new Set(filter)
              return items.filter((it) => idSet.has(it.id))
            }
            if (typeof filter === 'function') {
              return items.filter(filter)
            }
            return items
          }),
          onChange: vi.fn(() => unsub),
          updateItems: vi.fn(async (ids, updater) => {
            const idSet = new Set(ids)
            const drafts = items.filter((it) => idSet.has(it.id))
            updater(drafts)
          }),
        },
      },
      player: {
        id: 'player-gm',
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

vi.mock('./editAccess.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    isGmSync: vi.fn(() => true),
    canEditSceneItem: vi.fn(() => true),
  }
})

vi.mock('./combatRoom.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getCombat: vi.fn(() => ({ ...combatState })),
    getActionStamps: vi.fn(() => ({ entries: [] })),
    getIniTieOrder: vi.fn(() => []),
    onCombatChange: vi.fn((fn) => {
      combatListeners.add(fn)
      return () => combatListeners.delete(fn)
    }),
    onActionStampsChange: vi.fn(() => () => {}),
    onIniTieOrderChange: vi.fn(() => () => {}),
  }
})

let rafSpy
let flushPromises

beforeEach(() => {
  combatState.started = true
  combatState.round = 1
  combatState.roundIntroPending = false
  combatState.currentItemId = ROUND_START_STEP_ID
  combatState.currentPhaseLinkId = null
  combatState.currentTurnSubStep = 'action'
  combatListeners.clear()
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

function fireCombatChange() {
  for (const fn of combatListeners) fn()
}

describe('L.H.-Kästchen in der Heldenzeile (Switch + inkrementelle Nav)', () => {
  it('zeigt L.H.-Kästchen inkl. Play & Editierbarkeit nach Pfeil-Wechsel auf L.H. auch nach inkrementeller Nav', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { KR_FIRST_SLOT_KIND } = await import('./krMetaKeys.js')

    obr.items.length = 0
    obr.items.push(
      {
        id: 'hero-a',
        name: 'Alrik',
        visible: true,
        metadata: {
          [TRACKER_ITEM_META_KEY]: {
            initiative: '15',
            phases: { links: [] },
            [KR_FIRST_SLOT_KIND]: 'sra',
            krSra: 0,
            krAbw: 0,
          },
        },
      },
      {
        id: 'hero-b',
        name: 'Bardo',
        visible: true,
        metadata: {
          [TRACKER_ITEM_META_KEY]: {
            initiative: '10',
            phases: { links: [] },
            [KR_FIRST_SLOT_KIND]: 'ang',
            krAng: 0,
            krAbw: 0,
          },
        },
      }
    )

    const { setupInitiativeList } = await import('./initiativeList.js')
    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)

    await flushPromises()
    await flushPromises()

    // Initial auf ROUND_START_STEP_ID: hero-a steht auf SRA -> kein L.H.-Kästchen.
    expect(
      ul.querySelector('li[data-item-id="hero-a"] .init-col-lh .init-lh-counter')
    ).toBeNull()

    // Inkrementelle Navigation auf hero-a (kein Full-Render!).
    combatState.currentItemId = 'hero-a'
    combatState.currentTurnSubStep = 'action'
    fireCombatChange()
    await flushPromises()

    // Pfeil-Klick: SRA -> L.H.
    const nextBtn = ul.querySelector(
      'li[data-item-id="hero-a"] .init-kr-primary-switch__btn:last-of-type'
    )
    expect(nextBtn).toBeInstanceOf(HTMLButtonElement)
    nextBtn.click()
    await flushPromises()
    await flushPromises()

    const counter = ul.querySelector(
      'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter'
    )
    const input = ul.querySelector(
      'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__value'
    )
    const playBtn = ul.querySelector(
      'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__action-btn--play'
    )

    expect(counter, 'L.H.-Kästchen fehlt nach Pfeil-Wechsel').not.toBeNull()
    expect(input).toBeInstanceOf(HTMLInputElement)
    expect(input.readOnly).toBe(false)
    expect(playBtn, 'Play-Button am L.H.-Kästchen fehlt').not.toBeNull()

    teardown()
  })

  it('aktualisiert L.H.-Setup-Kästchen (Play + Editierbarkeit) bei inkrementeller Nav auf und weg von der Heldenzeile', async () => {
    const { TRACKER_ITEM_META_KEY } = await import('./participants.js')
    const { KR_FIRST_SLOT_KIND } = await import('./krMetaKeys.js')

    obr.items.length = 0
    obr.items.push(
      {
        id: 'hero-a',
        name: 'Alrik',
        visible: true,
        metadata: {
          [TRACKER_ITEM_META_KEY]: {
            initiative: '15',
            phases: { links: [] },
            [KR_FIRST_SLOT_KIND]: 'lh',
            krLhAction: 0,
            krAbw: 0,
          },
        },
      },
      {
        id: 'hero-b',
        name: 'Bardo',
        visible: true,
        metadata: {
          [TRACKER_ITEM_META_KEY]: {
            initiative: '10',
            phases: { links: [] },
            [KR_FIRST_SLOT_KIND]: 'ang',
            krAng: 0,
            krAbw: 0,
          },
        },
      }
    )

    const { setupInitiativeList } = await import('./initiativeList.js')
    const ul = buildListScaffold()
    const teardown = setupInitiativeList(ul)

    await flushPromises()
    await flushPromises()

    // Auf ROUND_START_STEP_ID: Kästchen vorhanden, aber readOnly & ohne Play.
    const inpBefore = ul.querySelector(
      'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__value'
    )
    expect(inpBefore).toBeInstanceOf(HTMLInputElement)
    expect(inpBefore.readOnly).toBe(true)
    expect(
      ul.querySelector(
        'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__action-btn--play'
      )
    ).toBeNull()

    // Inkrementelle Nav auf hero-a -> Kästchen wird editierbar + Play erscheint.
    combatState.currentItemId = 'hero-a'
    combatState.currentTurnSubStep = 'action'
    fireCombatChange()
    await flushPromises()

    const inpOnHero = ul.querySelector(
      'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__value'
    )
    expect(inpOnHero).toBeInstanceOf(HTMLInputElement)
    expect(inpOnHero.readOnly).toBe(false)
    expect(
      ul.querySelector(
        'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__action-btn--play'
      )
    ).not.toBeNull()

    // Inkrementelle Nav weiter auf hero-b -> Play verschwindet, Feld wieder readOnly.
    combatState.currentItemId = 'hero-b'
    combatState.currentTurnSubStep = 'action'
    fireCombatChange()
    await flushPromises()

    const inpAfterLeave = ul.querySelector(
      'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__value'
    )
    expect(inpAfterLeave).toBeInstanceOf(HTMLInputElement)
    expect(inpAfterLeave.readOnly).toBe(true)
    expect(
      ul.querySelector(
        'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__action-btn--play'
      )
    ).toBeNull()

    // Fehlendes DOM-Kästchen wird bei inkrementeller Nav wiederhergestellt.
    const lhCol = ul.querySelector('li[data-item-id="hero-a"] .init-col-lh')
    lhCol.replaceChildren()
    combatState.currentItemId = 'hero-a'
    combatState.currentTurnSubStep = 'action'
    fireCombatChange()
    await flushPromises()

    expect(
      ul.querySelector('li[data-item-id="hero-a"] .init-col-lh .init-lh-counter')
    ).not.toBeNull()
    expect(
      ul.querySelector(
        'li[data-item-id="hero-a"] .init-col-lh .init-lh-counter__action-btn--play'
      )
    ).not.toBeNull()

    teardown()
  })
})
