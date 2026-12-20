// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { scrollActiveNavRowIntoListView } from './initiativeListNav.js'

afterEach(() => {
  document.body.innerHTML = ''
})

function mockRect(el, top, height) {
  el.getBoundingClientRect = () => ({
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 100,
    width: 100,
    x: 0,
    y: top,
    toJSON() {
      return {}
    },
  })
}

function buildScrollList({ viewH, contentH, scrollTop, rowTop, rowH }) {
  const scroll = document.createElement('div')
  scroll.className = 'initiative-list-scroll'
  Object.defineProperty(scroll, 'clientHeight', { value: viewH })
  Object.defineProperty(scroll, 'scrollHeight', { value: contentH })
  scroll.scrollTop = scrollTop
  mockRect(scroll, 0, viewH)

  const li = document.createElement('li')
  li.className = 'init-row init-row--active'
  const main = document.createElement('div')
  main.className = 'init-row-main'
  li.appendChild(main)
  mockRect(main, rowTop, rowH)
  mockRect(li, rowTop, rowH)
  scroll.appendChild(li)
  document.body.appendChild(scroll)
  return { scroll, li }
}

describe('scrollActiveNavRowIntoListView', () => {
  it('zentriert die aktive Zeile in einer scrollbaren Liste', () => {
    const { scroll, li } = buildScrollList({
      viewH: 200,
      contentH: 800,
      scrollTop: 0,
      rowTop: 360,
      rowH: 40,
    })
    scrollActiveNavRowIntoListView(li)
    // rowCenter = 360+20 = 380; 380 - 100 = 280
    expect(scroll.scrollTop).toBe(280)
  })

  it('klemmt am Listenanfang, wenn die aktive Zeile oben steht', () => {
    const { scroll, li } = buildScrollList({
      viewH: 200,
      contentH: 800,
      scrollTop: 40,
      rowTop: 10,
      rowH: 40,
    })
    scrollActiveNavRowIntoListView(li)
    expect(scroll.scrollTop).toBe(0)
  })

  it('scrollt nicht, wenn die Liste nicht scrollbar ist', () => {
    const { scroll, li } = buildScrollList({
      viewH: 400,
      contentH: 400,
      scrollTop: 0,
      rowTop: 120,
      rowH: 40,
    })
    scrollActiveNavRowIntoListView(li)
    expect(scroll.scrollTop).toBe(0)
  })
})
