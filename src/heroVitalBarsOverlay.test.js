import { describe, expect, it, vi } from 'vitest'

vi.mock('@owlbear-rodeo/sdk', () => ({
  default: {},
  buildShape: vi.fn(() => ({})),
  buildLabel: vi.fn(() => ({})),
  isImage: (item) => item?.type === 'IMAGE' || Boolean(item?.image),
}))

vi.mock('./editAccess.js', () => ({
  isGmSync: vi.fn(() => true),
  canEditSceneItem: vi.fn(() => true),
}))

vi.mock('./combatRoom.js', () => ({
  getCombat: vi.fn(() => ({ started: false })),
  onCombatChange: vi.fn(() => () => {}),
}))

vi.mock('./trackerWrites.js', () => ({
  patchHeroExpandMeta: vi.fn(async () => {}),
}))

const {
  BAR_H,
  BAR_INSET,
  nextVitalValue,
  parseVitalButtonId,
  parseVitalNumber,
  readHeroVitalBars,
  shouldShowVitalAdjustButtons,
  shouldShowVitalBarsForItem,
  vitalBarFillColor,
  vitalBarGeometry,
  vitalBarItemId,
  vitalFillRatio,
  VITAL_BAR_W,
} = await import('./heroVitalBarsOverlay.js')

describe('readHeroVitalBars', () => {
  it('zeigt einen Balken nur wenn der aktuelle Wert eingetragen ist', () => {
    expect(
      readHeroVitalBars({
        heroExLe: '20',
        heroExLeMax: '30',
        heroExAe: '12',
        heroExAeMax: '18',
        heroExKe: '5',
        heroExKeMax: '10',
      }).map((b) => b.kind)
    ).toEqual(['le', 'ae', 'ke'])

    expect(
      readHeroVitalBars({
        heroExLe: '10',
        heroExLeMax: '10',
        heroExAeMax: '18',
        heroExKeMax: '10',
      }).map((b) => b.kind)
    ).toEqual(['le'])
  })

  it('rechnet den Füllstand aus Wert/Max', () => {
    expect(vitalFillRatio(15, 30)).toBe(0.5)
    expect(parseVitalNumber('12')).toBe(12)
    expect(vitalBarFillColor('ae', 0.2)).toBe('#1e88e5')
    expect(vitalBarFillColor('le', 0.2)).toBe('#c62828')
  })
})

describe('shouldShowVitalBarsForItem', () => {
  const hero = {
    id: 'h1',
    type: 'IMAGE',
    image: { width: 100, height: 100 },
    layer: 'CHARACTER',
    visible: true,
    createdUserId: 'p1',
    metadata: { 'vierpunkteins_kampf.tracker/metadata': { heroExLe: '10' } },
  }

  it('zeigt Balken für GM und zugeordnete Spieler-Helden', async () => {
    const { canEditSceneItem } = await import('./editAccess.js')
    vi.mocked(canEditSceneItem).mockReturnValue(true)
    expect(shouldShowVitalBarsForItem(hero, { isGm: true })).toBe(true)
    expect(shouldShowVitalBarsForItem(hero, { isGm: false })).toBe(true)
    vi.mocked(canEditSceneItem).mockReturnValue(false)
    expect(shouldShowVitalBarsForItem(hero, { isGm: false })).toBe(false)
  })

  it('baut stabile Overlay-IDs', () => {
    expect(vitalBarItemId('h1', 'le', 'fill')).toBe(
      'vierpunkteins/hero-vital/h1/le/fill'
    )
    expect(vitalBarItemId('h1', 'ae', 'plus')).toBe(
      'vierpunkteins/hero-vital/h1/ae/plus'
    )
  })

  it('zeichnet die Map-Balken 112 px breit und 12 px hoch', () => {
    expect(VITAL_BAR_W).toBe(112)
    expect(BAR_H).toBe(12)
  })

  it('setzt RECTANGLE-Top-Left so, dass der Balken mittig über dem Token sitzt', () => {
    const layout = {
      center: { x: 100, y: 200 },
      barW: VITAL_BAR_W,
      tokenTop: 160,
    }
    const geo = vitalBarGeometry(layout, 0, 0.5)
    expect(geo.bgX).toBe(100 - VITAL_BAR_W / 2)
    expect(geo.bgX + geo.bgW / 2).toBe(100)
    expect(geo.bgW).toBe(VITAL_BAR_W)
    expect(geo.y + BAR_H).toBeLessThan(layout.tokenTop)
    expect(geo.valueX).toBe(100)
    expect(geo.minusX + geo.btn).toBeLessThan(geo.bgX)
    expect(geo.plusX).toBeGreaterThan(geo.bgX + geo.bgW)
    expect(geo.btn).toBe(BAR_H)
  })

  it('hält die Füllung im Balken, links bündig und prozentual einheitlich', () => {
    const layout = {
      center: { x: 100, y: 200 },
      barW: VITAL_BAR_W,
      tokenTop: 160,
    }
    const innerW = VITAL_BAR_W - BAR_INSET * 2
    for (const ratio of [0.2, 0.5, 1]) {
      const geo = vitalBarGeometry(layout, 0, ratio)
      expect(geo.fillX).toBe(geo.bgX + BAR_INSET)
      expect(geo.fillW).toBeCloseTo(innerW * ratio, 5)
      expect(geo.fillX).toBeGreaterThanOrEqual(geo.bgX + BAR_INSET)
      expect(geo.fillX + geo.fillW).toBeLessThanOrEqual(
        geo.bgX + geo.bgW - BAR_INSET + 0.001
      )
      expect(geo.fillY).toBeGreaterThanOrEqual(geo.y)
      expect(geo.fillY + geo.fillH).toBeLessThanOrEqual(geo.y + BAR_H)
    }
    const stacked = vitalBarGeometry(layout, 1, 0.33)
    const base = vitalBarGeometry(layout, 0, 0.33)
    expect(stacked.bgX).toBe(base.bgX)
    expect(stacked.fillX).toBe(base.fillX)
    expect(stacked.y).toBeLessThan(base.y)
  })
})

describe('vital adjust buttons', () => {
  it('zeigt +/- nur im Kampf und nur fuer Bearbeiter', () => {
    expect(
      shouldShowVitalAdjustButtons({ combatStarted: true, canEdit: true })
    ).toBe(true)
    expect(
      shouldShowVitalAdjustButtons({ combatStarted: false, canEdit: true })
    ).toBe(false)
    expect(
      shouldShowVitalAdjustButtons({ combatStarted: true, canEdit: false })
    ).toBe(false)
  })

  it('liest Plus- und Minus-IDs und aendert Werte um 1', () => {
    expect(parseVitalButtonId('vierpunkteins/hero-vital/h1/le/minus')).toEqual({
      tokenId: 'h1',
      kind: 'le',
      delta: -1,
    })
    expect(parseVitalButtonId('vierpunkteins/hero-vital/h1/ke/plus')).toEqual({
      tokenId: 'h1',
      kind: 'ke',
      delta: 1,
    })
    expect(nextVitalValue(20, 1, 'le')).toBe(21)
    expect(nextVitalValue(20, -1, 'le')).toBe(19)
    expect(nextVitalValue(0, -1, 'ae')).toBe(0)
    expect(nextVitalValue(0, -1, 'le')).toBe(-1)
  })
})
