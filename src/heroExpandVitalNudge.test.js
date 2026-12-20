// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  createVitalNudgeControls,
  nextVitalNudgeValue,
} from './heroExpandDom.js'
import { mountHeroExpandBlock } from './iniModMeta.js'

describe('nextVitalNudgeValue', () => {
  it('erhöht und verringert um 1', () => {
    expect(nextVitalNudgeValue('12', 1)).toBe(13)
    expect(nextVitalNudgeValue('12', -1)).toBe(11)
  })

  it('hält AE/KE/AU bei 0 und erlaubt negatives LE', () => {
    expect(nextVitalNudgeValue('0', -1)).toBe(0)
    expect(nextVitalNudgeValue('0', -1, { signed: true })).toBe(-1)
    expect(nextVitalNudgeValue('', 1)).toBe(1)
  })
})

describe('Vital-Nudge im Heldenblock', () => {
  it('setzt Minus und Plus in LE und AE und ändert den Wert per Klick', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    mountHeroExpandBlock(container, {
      itemId: 'nudge-1',
      meta: {
        heroExLe: '20',
        heroExLeMax: '30',
        heroExAe: '8',
        heroExAeMax: '10',
        heroExExtraField: 'ke',
        heroExKe: '4',
        heroExKeMax: '6',
        heroExShowAu: '1',
        heroExAu: '5',
        heroExAuMax: '7',
      },
      canEdit: true,
      displayName: 'Held',
    })

    const leBox = container.querySelector(
      '.init-hero-ex__s-rail-root .init-hero-ex__le-threshold__box'
    )
    expect(leBox?.querySelector('.init-hero-ex__vital-nudge__btn--minus')).not.toBeNull()
    expect(leBox?.querySelector('.init-hero-ex__vital-nudge__btn--plus')).not.toBeNull()

    const leInp = container.querySelector('#hero-ex-nudge-1-le')
    expect(leInp).toBeInstanceOf(HTMLInputElement)
    leBox.querySelector('.init-hero-ex__vital-nudge__btn--plus').click()
    expect(leInp.value).toBe('21')
    leBox.querySelector('.init-hero-ex__vital-nudge__btn--minus').click()
    expect(leInp.value).toBe('20')

    const aeInp = container.querySelector('#hero-ex-nudge-1-ae')
    const aePlus = container.querySelector(
      '.init-hero-ex__energy-rail-root--ae .init-hero-ex__vital-nudge__btn--plus'
    )
    expect(aeInp).toBeInstanceOf(HTMLInputElement)
    expect(aePlus).toBeInstanceOf(HTMLButtonElement)
    aePlus.click()
    expect(aeInp.value).toBe('9')

    const keMinus = container.querySelector(
      '.init-hero-ex__energy-rail-root--ke .init-hero-ex__vital-nudge__btn--minus'
    )
    const keInp = container.querySelector('#hero-ex-nudge-1-extra')
    expect(keMinus).toBeInstanceOf(HTMLButtonElement)
    keMinus.click()
    expect(keInp.value).toBe('3')

    const auPlus = container.querySelector(
      '.init-hero-ex__energy-rail-root .init-hero-ex__vital-nudge__btn--plus'
    )
    expect(
      container.querySelectorAll('.init-hero-ex__vital-nudge').length
    ).toBe(4)
    expect(auPlus).toBeInstanceOf(HTMLButtonElement)

    const controls = createVitalNudgeControls('LE')
    expect(controls.minus.textContent).toBe('−')
    expect(controls.plus.textContent).toBe('+')
  })
})
