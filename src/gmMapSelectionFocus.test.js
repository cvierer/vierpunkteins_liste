import { describe, expect, it } from 'vitest'
import { TRACKER_ITEM_META_KEY } from './participants.js'
import {
  gmSelectionKey,
  resolveGmSelectedListHeroId,
} from './gmMapSelectionFocus.js'

const hero = (id) => ({
  id,
  metadata: { [TRACKER_ITEM_META_KEY]: { initiative: '10' } },
})

describe('resolveGmSelectedListHeroId', () => {
  it('nimmt den ersten ausgewählten Listen-Helden', () => {
    expect(
      resolveGmSelectedListHeroId(
        ['map-prop', 'hero-b', 'hero-a'],
        [hero('hero-a'), hero('hero-b'), { id: 'map-prop', metadata: {} }]
      )
    ).toBe('hero-b')
  })

  it('ignoriert Auswahl ohne Listen-Held', () => {
    expect(
      resolveGmSelectedListHeroId(['map-prop'], [{ id: 'map-prop', metadata: {} }])
    ).toBeNull()
    expect(resolveGmSelectedListHeroId([], [hero('hero-a')])).toBeNull()
  })
})

describe('gmSelectionKey', () => {
  it('ändert sich mit der Auswahlreihenfolge', () => {
    expect(gmSelectionKey(['a', 'b'])).toBe('a\0b')
    expect(gmSelectionKey([])).toBe('')
  })
})
