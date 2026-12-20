import { describe, expect, it, vi } from 'vitest'

vi.mock('@owlbear-rodeo/sdk', () => ({
  default: {},
  buildShape: vi.fn(() => ({})),
  isImage: (item) => item?.type === 'IMAGE' || Boolean(item?.image),
}))

vi.mock('./editAccess.js', () => ({
  isGmSync: vi.fn(() => true),
  canEditSceneItem: vi.fn(() => true),
}))

const {
  parseVitalNumber,
  readHeroVitalBars,
  shouldShowVitalBarsForItem,
  vitalBarFillColor,
  vitalBarItemId,
  vitalFillRatio,
} = await import('./heroVitalBarsOverlay.js')

describe('readHeroVitalBars', () => {
  it('liefert LE immer wenn Wert oder Max da ist, AE/KE nur wenn vorhanden', () => {
    expect(
      readHeroVitalBars({
        heroExLe: '20',
        heroExLeMax: '30',
        heroExAe: '12',
        heroExAeMax: '18',
        heroExExtraField: 'ke',
        heroExKe: '5',
        heroExKeMax: '10',
      }).map((b) => b.kind)
    ).toEqual(['le', 'ae', 'ke'])

    expect(
      readHeroVitalBars({
        heroExLe: '10',
        heroExLeMax: '10',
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
  })
})
