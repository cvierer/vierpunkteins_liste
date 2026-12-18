import { describe, expect, it } from 'vitest'
import { HIT_ZONE_DEFS, hzWKey } from './hitZoneMeta.js'
import {
  aggregateHeroAutoPenaltyDeltasFromExpandSnapshot,
  applyBundleRemovalCleanup,
  armThirdWoundSidesFromSnapshot,
  ATTR_THRESHOLD_SPECS,
  AUTO_ATTR_PREFIX,
  AUTO_MOD_BUNDLE_PREFIX,
  buildHeroAutoModRecords,
  computeAutoTriggerSignature,
  effectiveAttrForThresholds,
  hasGsZeroPriorityFromSnapshot,
  HERO_EX_AUTO_SUPPRESSED,
  HERO_EX_BUNDLE_ORIGIN,
  HERO_EX_LAST_SAFE_LE,
  patchHeroExModsWithAutoBundles,
  relabelAutoBundleInMods,
  resolveAttrThresholdMetaForBundle,
  resolveUnfaehigOverlayState,
  snapshotFromTrackerMeta,
  updateLastSafeLeIfSafe,
} from './heroAutoMods.js'
import { cloneDefaultWappenDefs } from './wappenDefs.js'
import { HERO_EX_MODS, basisHeroExpandSnapshotFromDisplayed, effectiveDeltaForField } from './heroExMods.js'

/** @returns {Record<string, { rs: string, w: number }>} */
function emptyZones() {
  return Object.fromEntries(HIT_ZONE_DEFS.map((z) => [z.id, { rs: '0', w: 0 }]))
}

/**
 * @param {Record<string, unknown>} overrides
 */
function snap(overrides = {}) {
  return {
    le: '20',
    leMax: '40',
    ws: '7',
    gs: '10',
    hitZones: { notiz: '', zones: emptyZones() },
    ...overrides,
  }
}

describe('buildHeroAutoModRecords', () => {
  const ctx = { round: 1, navIni: Number.POSITIVE_INFINITY }

  it('Brust W1 → auto-zone-brust mit AT/PA/KO/KK/AW −1 und FK −2', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 1 } }
    const mods = buildHeroAutoModRecords(snap({ hitZones: { notiz: '', zones: zones } }), ctx)
    const bids = new Set(mods.map((m) => m.bundleId))
    expect(bids.has(`${AUTO_MOD_BUNDLE_PREFIX}zone-brust`)).toBe(true)
    const byField = Object.fromEntries(
      mods
        .filter((m) => m.bundleId === `${AUTO_MOD_BUNDLE_PREFIX}zone-brust`)
        .map((m) => [m.field, m.delta])
    )
    expect(byField.at).toBe(-1)
    expect(byField.pa).toBe(-1)
    expect(byField.ko).toBe(-1)
    expect(byField.kk).toBe(-1)
    expect(byField.a).toBe(-1)
    expect(byField.fk).toBe(-2)
  })

  it('Kopf W2 → MU/KL/IN/IB je −4 und FK −4', () => {
    const zones = { ...emptyZones(), kopf: { rs: '0', w: 2 } }
    const mods = buildHeroAutoModRecords(snap({ hitZones: { notiz: '', zones: zones } }), ctx)
    const zmods = mods.filter((m) => m.bundleId === `${AUTO_MOD_BUNDLE_PREFIX}zone-kopf`)
    const byField = Object.fromEntries(zmods.map((m) => [m.field, m.delta]))
    expect(byField.mu).toBe(-4)
    expect(byField.kl).toBe(-4)
    expect(byField.inn).toBe(-4)
    expect(byField.ib).toBe(-4)
    expect(byField.fk).toBe(-4)
  })

  it('LE-Band <1/2 → auto-le-band AT/PA/AW/FK je −1', () => {
    const mods = buildHeroAutoModRecords(snap({ le: '15', leMax: '40' }), ctx)
    const leb = mods.filter((m) => m.bundleId === 'auto-le-band')
    expect(leb.length).toBe(4)
    for (const f of ['at', 'pa', 'a', 'fk']) {
      const row = leb.find((m) => m.field === f)
      expect(row?.delta).toBe(-1)
    }
    expect(mods.some((m) => m.bundleId === 'auto-le-unfaehig')).toBe(false)
  })

  it('ohne showAu → kein auto-au-band', () => {
    const mods = buildHeroAutoModRecords(
      snap({ au: '5', auMax: '30', showAu: '0' }),
      ctx
    )
    expect(mods.some((m) => m.bundleId === 'auto-au-band')).toBe(false)
  })

  it('ohne gültiges au/auMax → kein auto-au-band', () => {
    expect(
      buildHeroAutoModRecords(
        snap({ au: '', auMax: '30', showAu: '1' }),
        ctx
      ).some((m) => m.bundleId === 'auto-au-band')
    ).toBe(false)
    expect(
      buildHeroAutoModRecords(
        snap({ au: '5', auMax: '0', showAu: '1' }),
        ctx
      ).some((m) => m.bundleId === 'auto-au-band')
    ).toBe(false)
  })

  it('AU-Band <1/3 → auto-au-band AT/PA/IB je −1', () => {
    const mods = buildHeroAutoModRecords(
      snap({ au: '9', auMax: '30', showAu: '1' }),
      ctx
    )
    const aub = mods.filter((m) => m.bundleId === 'auto-au-band')
    expect(aub.length).toBe(3)
    expect(aub[0].label).toBe('AU<1/3 ↓1')
    for (const f of ['at', 'pa', 'ib']) {
      expect(aub.find((m) => m.field === f)?.delta).toBe(-1)
    }
    expect(mods.some((m) => m.bundleId === 'auto-le-unfaehig')).toBe(false)
  })

  it('AU-Band akzeptiert boolean showAu wie gather()', () => {
    const mods = buildHeroAutoModRecords(
      snap({ au: '9', auMax: '30', showAu: true }),
      ctx
    )
    expect(mods.some((m) => m.bundleId === 'auto-au-band')).toBe(true)
  })

  it('AU-Band <1/4 → auto-au-band AT/PA/IB je −2', () => {
    const mods = buildHeroAutoModRecords(
      snap({ au: '7', auMax: '30', showAu: '1' }),
      ctx
    )
    const aub = mods.filter((m) => m.bundleId === 'auto-au-band')
    expect(aub.length).toBe(3)
    expect(aub[0].label).toBe('AU<1/4 ↓2')
    for (const f of ['at', 'pa', 'ib']) {
      expect(aub.find((m) => m.field === f)?.delta).toBe(-2)
    }
  })

  it('AU-Band IB ↓2: Anzeige 8 aus Basis 10; Persist zieht Delta ab → Basis 10', () => {
    const s = snap({ au: '7', auMax: '30', showAu: '1', ib: '10' })
    const m = { [HERO_EX_MODS]: [] }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const owner = 12
    const d = effectiveDeltaForField(
      m,
      'ib',
      owner,
      ctx.round,
      ctx.navIni
    )
    expect(d).toBe(-2)
    expect(String(10 + d)).toBe('8')
    const basis = basisHeroExpandSnapshotFromDisplayed(
      m,
      { ib: '8' },
      owner,
      ctx.round,
      ctx.navIni
    )
    expect(basis.ib).toBe('10')
    /* AU wieder hoch → kein Band → Anzeige = Basis */
    patchHeroExModsWithAutoBundles(
      m,
      snap({ au: '20', auMax: '30', showAu: '1', ib: '10' }),
      ctx
    )
    expect(
      effectiveDeltaForField(m, 'ib', owner, ctx.round, ctx.navIni)
    ).toBe(0)
    expect(
      basisHeroExpandSnapshotFromDisplayed(
        m,
        { ib: '10' },
        owner,
        ctx.round,
        ctx.navIni
      ).ib
    ).toBe('10')
  })

  it('AU ≤ 0 → auto-au-band unfähig + kein auto-le-unfaehig', () => {
    const mods = buildHeroAutoModRecords(
      snap({ au: '0', auMax: '30', showAu: '1', le: '20', leMax: '40' }),
      ctx
    )
    const aub = mods.filter((m) => m.bundleId === 'auto-au-band')
    expect(aub.length).toBe(3)
    expect(aub[0].label).toBe('unfähig')
    for (const f of ['at', 'pa', 'ib']) {
      expect(aub.find((m) => m.field === f)?.delta).toBe(-2)
    }
    expect(mods.some((m) => m.bundleId === 'auto-le-unfaehig')).toBe(false)
  })

  it('AU ≥ 1/3 → kein auto-au-band', () => {
    const mods = buildHeroAutoModRecords(
      snap({ au: '10', auMax: '30', showAu: '1' }),
      ctx
    )
    expect(mods.some((m) => m.bundleId === 'auto-au-band')).toBe(false)
  })

  it('LE-Band <1/2 → zusätzlicher auto-le-tawzfw mit Ta&Za ↓3', () => {
    const mods = buildHeroAutoModRecords(snap({ le: '15', leMax: '40' }), ctx)
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].field).toBe('ib')
    expect(zf[0].delta).toBe(0)
    expect(zf[0].label).toBe('Ta&Za ↓3')
  })

  it('AU-Band <1/3 allein → Stern Ta&Za ↓3', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '30', leMax: '40', au: '9', auMax: '30', showAu: '1' }),
      ctx
    )
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].label).toBe('Ta&Za ↓3')
    expect(mods.filter((m) => m.bundleId === 'auto-le-tawzfw').length).toBe(1)
  })

  it('LE<1/2 + AU<1/4 → ein Stern Ta&Za ↓9 (3+6)', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '15', leMax: '40', au: '7', auMax: '30', showAu: '1' }),
      ctx
    )
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].label).toBe('Ta&Za ↓9')
  })

  it('AU ≤ 0 allein → Stern unmöglich', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '30', leMax: '40', au: '0', auMax: '30', showAu: '1' }),
      ctx
    )
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].label).toBe('unmöglich')
  })

  it('LE ≤ X bleibt dominant gegenüber AU-Summe', () => {
    const mods = buildHeroAutoModRecords(
      snap({
        le: '4',
        leMax: '40',
        unfaehigThreshold: '5',
        au: '7',
        auMax: '30',
        showAu: '1',
      }),
      ctx
    )
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].label).toBe('LE ≤ 5')
  })

  it('auto-le-tawzfw nutzt gleiche Todes-Priorität und zeigt R.I.P.', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '-8', leMax: '40', ko: '8', deathMode: 'minusKo', unfaehigThreshold: '5' }),
      ctx
    )
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].label).toBe('R.I.P.')
  })

  it('auto-le-tawzfw zeigt bei Unfähigkeit LE ≤ X statt +N', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '4', leMax: '40', unfaehigThreshold: '5' }),
      ctx
    )
    const zf = mods.filter((m) => m.bundleId === 'auto-le-tawzfw')
    expect(zf.length).toBe(1)
    expect(zf[0].label).toBe('LE ≤ 5')
  })

  it('unter LE < -WS entsteht zusätzliches auto-le-maxloss mit LEmax ↓1', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '-8', leMax: '40', ws: '7', ko: '40', deathMode: 'minusKo' }),
      ctx
    )
    const maxLoss = mods.filter((m) => m.bundleId === 'auto-le-maxloss')
    expect(maxLoss.length).toBe(1)
    expect(maxLoss[0].field).toBe('leMax')
    expect(maxLoss[0].delta).toBe(-1)
    expect(maxLoss[0].label).toBe('MAX ↓1')
  })

  it('bei LE = -WS entsteht noch kein auto-le-maxloss', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '-7', leMax: '40', ws: '7', ko: '40', deathMode: 'minusKo' }),
      ctx
    )
    expect(mods.some((m) => m.bundleId === 'auto-le-maxloss')).toBe(false)
  })

  it('unfähig-UI-Bundle wird bei LE<=Schwelle erzeugt (ohne Zahlenänderung)', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '4', leMax: '40', unfaehigThreshold: '5' }),
      ctx
    )
    const u = mods.filter((m) => m.bundleId === 'auto-le-unfaehig')
    expect(u.length).toBe(1)
    expect(u[0].label).toBe('unfähig')
    expect(u[0].field).toBe('le')
    expect(u[0].delta).toBe(0)
  })

  it('unfähig-UI-Bundle zeigt R.I.P., sobald Todesregel greift (Priorität vor LE≤)', () => {
    const mods = buildHeroAutoModRecords(
      snap({ le: '-8', leMax: '40', ko: '8', deathMode: 'minusKo', unfaehigThreshold: '5' }),
      ctx
    )
    const u = mods.filter((m) => m.bundleId === 'auto-le-unfaehig')
    expect(u.length).toBe(1)
    expect(u[0].label).toBe('R.I.P.')
  })

  it('unfähig-UI-Bundle bei dritter Wunde (ohne LE-Schwelle)', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 3 } }
    const mods = buildHeroAutoModRecords(
      snap({
        le: '30',
        leMax: '40',
        unfaehigThreshold: '5',
        hitZones: { notiz: '', zones: zones },
      }),
      ctx
    )
    const u = mods.filter((m) => m.bundleId === 'auto-le-unfaehig')
    expect(u.length).toBe(1)
  })

  it('unfähig-UI-Bundle bei vierbeiner Beine W3', () => {
    const zones = { ...emptyZones(), beine: { rs: '0', w: 3 } }
    const mods = buildHeroAutoModRecords(
      snap({
        le: '30',
        leMax: '40',
        wappenTemplate: 'vierbeiner',
        hitZones: { notiz: '', zones: zones },
      }),
      ctx
    )
    const u = mods.filter((m) => m.bundleId === 'auto-le-unfaehig')
    expect(u.length).toBe(1)
  })

  it('genau ein unfähig-Bündel wenn LE-Schwelle und 3. Wunde zusammen', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 3 } }
    const mods = buildHeroAutoModRecords(
      snap({
        le: '4',
        leMax: '40',
        unfaehigThreshold: '5',
        hitZones: { notiz: '', zones: zones },
      }),
      ctx
    )
    const u = mods.filter((m) => m.bundleId === 'auto-le-unfaehig')
    expect(u.length).toBe(1)
  })

  it('GS-Clamp: heroExGs-Basis 1 und Bauch W1 → gs-Delta 0', () => {
    const zones = { ...emptyZones(), bauch: { rs: '0', w: 1 } }
    const mods = buildHeroAutoModRecords(
      snap({ gs: '1', hitZones: { notiz: '', zones: zones } }),
      ctx
    )
    const gsRows = mods.filter(
      (m) => m.bundleId === `${AUTO_MOD_BUNDLE_PREFIX}zone-bauch` && m.field === 'gs'
    )
    expect(gsRows.length).toBe(0)
  })

  it('GS-0-Priorität: bei BR W3 bleibt nur ein gs-Delta auf 0', () => {
    const zones = {
      ...emptyZones(),
      brust: { rs: '0', w: 3 },
      lbein: { rs: '0', w: 2 },
      rbein: { rs: '0', w: 2 },
    }
    const mods = buildHeroAutoModRecords(
      snap({ gs: '8', hitZones: { notiz: '', zones } }),
      ctx
    )
    const gsRows = mods.filter((m) => m.field === 'gs')
    expect(gsRows.length).toBe(1)
    expect(gsRows[0].delta).toBe(-8)
    expect(gsRows[0].bundleId).toBe(`${AUTO_MOD_BUNDLE_PREFIX}zone-brust`)
  })

  it('GS-0-Priorität: bei LB W3 bleibt nur ein gs-Delta auf 0', () => {
    const zones = {
      ...emptyZones(),
      lbein: { rs: '0', w: 3 },
      brust: { rs: '0', w: 1 },
    }
    const mods = buildHeroAutoModRecords(
      snap({ gs: '6', hitZones: { notiz: '', zones } }),
      ctx
    )
    const gsRows = mods.filter((m) => m.field === 'gs')
    expect(gsRows.length).toBe(1)
    expect(gsRows[0].delta).toBe(-6)
    expect(gsRows[0].bundleId).toBe(`${AUTO_MOD_BUNDLE_PREFIX}zone-lbein`)
  })

  it('gemischt: Wunde + LE liefert beide Bündel; patch ersetzt alte auto-*', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 1 } }
    const s = snap({ le: '15', leMax: '40', hitZones: { notiz: '', zones: zones } })
    const m = {
      [HERO_EX_MODS]: [
        {
          id: 'old1',
          field: 'at',
          delta: -9,
          duration: 1,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: `${AUTO_MOD_BUNDLE_PREFIX}zone-brust`,
        },
        {
          id: 'keep',
          field: 'mu',
          delta: 1,
          duration: 3,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: 'bun-manual',
        },
      ],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const kept = /** @type {any[]} */ (m[HERO_EX_MODS])
    expect(kept.some((x) => x.id === 'keep')).toBe(true)
    expect(kept.some((x) => x.id === 'old1')).toBe(false)
    expect(kept.some((x) => x.bundleId === `${AUTO_MOD_BUNDLE_PREFIX}zone-brust`)).toBe(true)
    expect(kept.some((x) => x.bundleId === 'auto-le-band')).toBe(true)
  })
})

describe('hasGsZeroPriorityFromSnapshot', () => {
  it('liefert true bei KF W3', () => {
    const zones = { ...emptyZones(), kopf: { rs: '0', w: 3 } }
    expect(hasGsZeroPriorityFromSnapshot(snap({ hitZones: { notiz: '', zones } }))).toBe(true)
  })

  it('liefert true bei RU W3 (vierbeiner rumpf)', () => {
    const zones = { ...emptyZones(), rumpf: { rs: '0', w: 3 } }
    expect(
      hasGsZeroPriorityFromSnapshot(
        snap({ wappenTemplate: 'vierbeiner', hitZones: { notiz: '', zones } })
      )
    ).toBe(true)
  })

  it('liefert false bei nur Arm-W3', () => {
    const zones = { ...emptyZones(), schildarm: { rs: '0', w: 3 } }
    expect(hasGsZeroPriorityFromSnapshot(snap({ hitZones: { notiz: '', zones } }))).toBe(false)
  })
})

describe('aggregateHeroAutoPenaltyDeltasFromExpandSnapshot', () => {
  it('summiert Zonen- und LE-Malus konsistent mit Bündeln', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 1 } }
    const s = snap({ le: '15', leMax: '40', hitZones: { notiz: '', zones: zones } })
    const agg = aggregateHeroAutoPenaltyDeltasFromExpandSnapshot(s)
    expect(agg.at).toBe(-2)
    expect(agg.fk).toBe(-3)
  })

  it('GS-0-Priorität: aggregiert GS bei BR W3 auf genau 0', () => {
    const zones = {
      ...emptyZones(),
      brust: { rs: '0', w: 3 },
      lbein: { rs: '0', w: 2 },
    }
    const s = snap({ gs: '7', hitZones: { notiz: '', zones } })
    const agg = aggregateHeroAutoPenaltyDeltasFromExpandSnapshot(s)
    expect(agg.gs).toBe(-7)
  })

  it('GS-0-Priorität: aggregiert GS bei LB W3 auf genau 0', () => {
    const zones = {
      ...emptyZones(),
      lbein: { rs: '0', w: 3 },
      brust: { rs: '0', w: 1 },
    }
    const s = snap({ gs: '5', hitZones: { notiz: '', zones } })
    const agg = aggregateHeroAutoPenaltyDeltasFromExpandSnapshot(s)
    expect(agg.gs).toBe(-5)
  })
})

describe('patchHeroExModsWithAutoBundles + heroExAutoSuppressed', () => {
  const ctx = { round: 1, navIni: Number.POSITIVE_INFINITY }
  const zoneBrust = `${AUTO_MOD_BUNDLE_PREFIX}zone-brust`

  it('unterdrückt auto-zone-brust bei gleicher Wundsignatur', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 1 } }
    const s = snap({ hitZones: { notiz: '', zones: zones } })
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { [zoneBrust]: 1 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const mods = /** @type {any[]} */ (m[HERO_EX_MODS] ?? [])
    expect(mods.some((x) => x.bundleId === zoneBrust)).toBe(false)
    expect(m[HERO_EX_AUTO_SUPPRESSED][zoneBrust]).toBe(1)
  })

  it('hebt Unterdrückung auf, wenn Wundzahl steigt', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 2 } }
    const s = snap({ hitZones: { notiz: '', zones: zones } })
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { [zoneBrust]: 1 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const mods = /** @type {any[]} */ (m[HERO_EX_MODS])
    expect(mods.some((x) => x.bundleId === zoneBrust)).toBe(true)
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.[zoneBrust]).toBeUndefined()
  })

  it('entfernt Suppression, wenn Zone keine Wunden mehr hat', () => {
    const s = snap({ hitZones: { notiz: '', zones: emptyZones() } })
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { [zoneBrust]: 1 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.[zoneBrust]).toBeUndefined()
  })

  it('unterdrückt auto-le-band bei gleicher LE-Band-Signatur', () => {
    const s = snap({ le: '15', leMax: '40' })
    expect(computeAutoTriggerSignature(s, 'auto-le-band')).toBe(0)
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { 'auto-le-band': 0 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const mods = /** @type {any[]} */ (m[HERO_EX_MODS] ?? [])
    expect(mods.some((x) => x.bundleId === 'auto-le-band')).toBe(false)
    expect(m[HERO_EX_AUTO_SUPPRESSED]['auto-le-band']).toBe(0)
  })

  it('hebt LE-Suppression auf, wenn LE-Band wechselt', () => {
    const s = snap({ le: '10', leMax: '40' })
    expect(computeAutoTriggerSignature(s, 'auto-le-band')).toBe(1)
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { 'auto-le-band': 0 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const mods = /** @type {any[]} */ (m[HERO_EX_MODS])
    expect(mods.some((x) => x.bundleId === 'auto-le-band')).toBe(true)
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.['auto-le-band']).toBeUndefined()
  })

  it('unterdrückt auto-au-band bei gleicher AU-Band-Signatur', () => {
    const s = snap({ au: '9', auMax: '30', showAu: '1' })
    expect(computeAutoTriggerSignature(s, 'auto-au-band')).toBe(1)
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { 'auto-au-band': 1 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const mods = /** @type {any[]} */ (m[HERO_EX_MODS] ?? [])
    expect(mods.some((x) => x.bundleId === 'auto-au-band')).toBe(false)
    expect(m[HERO_EX_AUTO_SUPPRESSED]['auto-au-band']).toBe(1)
  })

  it('hebt AU-Suppression auf, wenn AU-Band wechselt', () => {
    const s = snap({ au: '7', auMax: '30', showAu: '1' })
    expect(computeAutoTriggerSignature(s, 'auto-au-band')).toBe(2)
    const m = {
      [HERO_EX_AUTO_SUPPRESSED]: { 'auto-au-band': 1 },
      [HERO_EX_MODS]: [],
    }
    patchHeroExModsWithAutoBundles(m, s, ctx)
    const mods = /** @type {any[]} */ (m[HERO_EX_MODS])
    expect(mods.some((x) => x.bundleId === 'auto-au-band')).toBe(true)
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.['auto-au-band']).toBeUndefined()
  })

  it('auto-le-unfaehig Signatur: Bitmaske (Bit 0 = LE-Schwelle)', () => {
    const sOn = snap({ le: '0', unfaehigThreshold: '0' })
    const sOff = snap({ le: '6', unfaehigThreshold: '5' })
    expect(computeAutoTriggerSignature(sOn, 'auto-le-unfaehig')).toBe(1)
    expect(computeAutoTriggerSignature(sOff, 'auto-le-unfaehig')).toBeNull()
  })

  it('auto-le-unfaehig Signatur bei dritter Wunde Brust (nicht LE)', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 3 } }
    const s = snap({
      le: '30',
      leMax: '40',
      unfaehigThreshold: '5',
      hitZones: { notiz: '', zones: zones },
    })
    expect(computeAutoTriggerSignature(s, 'auto-le-unfaehig')).toBe(16)
  })

  it('auto-le-unfaehig Signatur bei vierbeiner Beine W3 (nicht LE)', () => {
    const zones = { ...emptyZones(), beine: { rs: '0', w: 3 } }
    const s = snap({
      le: '30',
      leMax: '40',
      wappenTemplate: 'vierbeiner',
      hitZones: { notiz: '', zones: zones },
    })
    expect(computeAutoTriggerSignature(s, 'auto-le-unfaehig')).toBe(1024)
  })
})

describe('resolveUnfaehigOverlayState', () => {
  const ctx = { round: 1, navIni: Number.POSITIVE_INFINITY }

  it('stale Meta LE=10 + gathered LE=-2 → active und Standard-Markierungen', () => {
    const meta = {
      heroExLe: '10',
      heroExLeMax: '40',
      heroExUnfaehigThreshold: '5',
    }
    const gathered = snap({ le: '-2', unfaehigThreshold: '5' })
    const state = resolveUnfaehigOverlayState(meta, gathered, ctx, {
      mode: 'overlay',
    })
    expect(state.active).toBe(true)
    expect(state.ufSrc.leTriggered).toBe(true)
    expect(state.marked.has('at')).toBe(true)
    expect(state.marked.has('pa')).toBe(true)
    expect(state.marked.has('fk')).toBe(true)
  })

  it('unterdrücktes auto-le-unfaehig → inactive trotz negativem gathered LE', () => {
    const meta = {
      heroExLe: '10',
      heroExLeMax: '40',
      heroExUnfaehigThreshold: '5',
      [HERO_EX_AUTO_SUPPRESSED]: { 'auto-le-unfaehig': 1 },
    }
    const gathered = snap({ le: '-2', unfaehigThreshold: '5' })
    const state = resolveUnfaehigOverlayState(meta, gathered, ctx)
    expect(state.active).toBe(false)
    expect(state.marked.size).toBe(0)
  })

  it('AU ≤ 0 mit showAu → Unfähig-Overlay über auto-au-band', () => {
    const meta = {
      heroExLe: '20',
      heroExLeMax: '40',
      heroExAu: '0',
      heroExAuMax: '30',
      heroExShowAu: '1',
    }
    const gathered = snap({
      le: '20',
      leMax: '40',
      au: '0',
      auMax: '30',
      showAu: '1',
    })
    const state = resolveUnfaehigOverlayState(meta, gathered, ctx)
    expect(state.active).toBe(true)
    expect(state.ufSrc.auTriggered).toBe(true)
    expect(state.ufSrc.leTriggered).toBe(false)
    expect(state.marked.has('at')).toBe(true)
  })

  it('persistiertes LE=-2 → active (Meta und gathered gleich)', () => {
    const meta = {
      heroExLe: '-2',
      heroExLeMax: '40',
      heroExUnfaehigThreshold: '5',
    }
    const state = resolveUnfaehigOverlayState(
      meta,
      snap({ le: '-2', unfaehigThreshold: '5' }),
      ctx
    )
    expect(state.active).toBe(true)
    expect(state.ufSrc.leTriggered).toBe(true)
  })
})

describe('relabelAutoBundleInMods', () => {
  it('ändert nur die passende bundleId', () => {
    const mods = [
      { id: 'a', bundleId: 'auto-zone-brust', field: 'at', delta: -1 },
      { id: 'b', bundleId: 'bun-x', field: 'mu', delta: 1 },
    ]
    relabelAutoBundleInMods(mods, 'auto-zone-brust', 'bun-neu')
    expect(mods[0].bundleId).toBe('bun-neu')
    expect(mods[1].bundleId).toBe('bun-x')
  })
})

describe('applyBundleRemovalCleanup', () => {
  const ctx = { round: 1, navIni: Number.POSITIVE_INFINITY }
  const zoneBrust = `${AUTO_MOD_BUNDLE_PREFIX}zone-brust`
  const kBrustW = hzWKey('brust')

  it('entfernt auto-zone-brust und Wundmarker hzBrustW', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 2 } }
    const s = snap({ hitZones: { notiz: '', zones: zones } })
    const mods = buildHeroAutoModRecords(s, ctx)
    const m = /** @type {Record<string, unknown>} */ ({
      [kBrustW]: 2,
      [HERO_EX_MODS]: mods,
    })
    applyBundleRemovalCleanup(m, zoneBrust, ctx)
    expect(m[kBrustW]).toBeUndefined()
    const out = /** @type {any[]} */ (m[HERO_EX_MODS] ?? [])
    expect(out.some((x) => x.bundleId === zoneBrust)).toBe(false)
  })

  it('entfernt konvertiertes bun mit Origin und Wundmarker', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 2 } }
    const s = snap({ hitZones: { notiz: '', zones: zones } })
    const autoMods = buildHeroAutoModRecords(s, ctx)
    const newBid = 'bun-conv'
    for (const row of autoMods) {
      if (String(row.bundleId) === zoneBrust) row.bundleId = newBid
    }
    const m = /** @type {Record<string, unknown>} */ ({
      [kBrustW]: 2,
      [HERO_EX_MODS]: autoMods,
      [HERO_EX_BUNDLE_ORIGIN]: { [newBid]: zoneBrust },
    })
    applyBundleRemovalCleanup(m, newBid, ctx)
    expect(m[kBrustW]).toBeUndefined()
    expect(m[HERO_EX_BUNDLE_ORIGIN]).toBeUndefined()
  })

  it('setzt LE aus lastSafe beim Entfernen von auto-le-band', () => {
    const zones = emptyZones()
    const s = snap({ le: '3', leMax: '40', hitZones: { notiz: '', zones: zones } })
    const mods = buildHeroAutoModRecords(s, ctx)
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '3',
      heroExLeMax: '40',
      [HERO_EX_LAST_SAFE_LE]: '20',
      [HERO_EX_MODS]: mods,
    })
    applyBundleRemovalCleanup(m, 'auto-le-band', ctx)
    expect(m.heroExLe).toBe('20')
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.['auto-le-band']).toBeUndefined()
  })

  it('setzt LE auf leMax ohne lastSafe beim Entfernen von auto-le-band', () => {
    const zones = emptyZones()
    const s = snap({ le: '3', leMax: '40', hitZones: { notiz: '', zones: zones } })
    const mods = buildHeroAutoModRecords(s, ctx)
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '3',
      heroExLeMax: '40',
      [HERO_EX_MODS]: mods,
    })
    applyBundleRemovalCleanup(m, 'auto-le-band', ctx)
    expect(m.heroExLe).toBe('40')
  })

  it('setzt LE aus lastSafe beim Entfernen von auto-le-unfaehig', () => {
    const zones = emptyZones()
    const s = snap({ le: '4', leMax: '40', hitZones: { notiz: '', zones: zones } })
    const mods = buildHeroAutoModRecords(s, ctx)
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '4',
      heroExLeMax: '40',
      [HERO_EX_LAST_SAFE_LE]: '21',
      [HERO_EX_MODS]: mods,
    })
    applyBundleRemovalCleanup(m, 'auto-le-unfaehig', ctx)
    expect(m.heroExLe).toBe('21')
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.['auto-le-unfaehig']).toBeUndefined()
  })

  it('setzt LE auf leMax ohne lastSafe beim Entfernen von auto-le-unfaehig', () => {
    const zones = emptyZones()
    const s = snap({ le: '5', leMax: '40', hitZones: { notiz: '', zones: zones } })
    const mods = buildHeroAutoModRecords(s, ctx)
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '5',
      heroExLeMax: '40',
      [HERO_EX_MODS]: mods,
    })
    applyBundleRemovalCleanup(m, 'auto-le-unfaehig', ctx)
    expect(m.heroExLe).toBe('40')
  })

  it('bei Entfernen von auto-le-unfaehig nur wegen Wunde: LE unverändert, Suppression gesetzt', () => {
    const zones = { ...emptyZones(), brust: { rs: '0', w: 3 } }
    const s = snap({
      le: '30',
      leMax: '40',
      unfaehigThreshold: '5',
      hitZones: { notiz: '', zones: zones },
    })
    const mods = buildHeroAutoModRecords(s, ctx)
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '30',
      heroExLeMax: '40',
      [kBrustW]: 3,
      [HERO_EX_MODS]: mods,
    })
    applyBundleRemovalCleanup(m, 'auto-le-unfaehig', ctx)
    expect(m.heroExLe).toBe('30')
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.['auto-le-unfaehig']).toBe(16)
    const out = /** @type {any[]} */ (m[HERO_EX_MODS] ?? [])
    expect(out.some((x) => x.bundleId === 'auto-le-unfaehig')).toBe(false)
  })

  it('reines manuelles Bündel: nur Mods, keine Nebenwirkungen', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      [HERO_EX_MODS]: [
        {
          id: 'm1',
          field: 'mu',
          delta: 1,
          duration: 3,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: 'bun-manual',
        },
      ],
    })
    applyBundleRemovalCleanup(m, 'bun-manual', ctx)
    expect(m[HERO_EX_MODS]).toBeUndefined()
  })

  it('entfernt mit dem Mutter-Bündel auch das gekoppelte Ableitungs-Bündel', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      [HERO_EX_MODS]: [
        {
          id: 'parent',
          field: 'mu',
          delta: -2,
          duration: 3,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: 'bun-parent',
        },
        {
          id: 'derived',
          field: 'at',
          delta: 7,
          duration: 1,
          permanent: true,
          absolute: true,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: 'bun-derived',
          parentBundleId: 'bun-parent',
        },
      ],
    })
    applyBundleRemovalCleanup(m, 'bun-parent', ctx)
    expect(m[HERO_EX_MODS]).toBeUndefined()
  })

  it('entfernt das Ableitungs-Bündel separat und behält das Mutter-Bündel', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      [HERO_EX_MODS]: [
        {
          id: 'parent',
          field: 'mu',
          delta: -2,
          duration: 3,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: 'bun-parent',
        },
        {
          id: 'derived',
          field: 'at',
          delta: 7,
          duration: 1,
          permanent: true,
          absolute: true,
          addedRound: 1,
          addedNavIni: Number.POSITIVE_INFINITY,
          bundleId: 'bun-derived',
          parentBundleId: 'bun-parent',
        },
      ],
    })
    applyBundleRemovalCleanup(m, 'bun-derived', ctx)
    const out = /** @type {any[]} */ (m[HERO_EX_MODS] ?? [])
    expect(out.map((x) => x.id)).toEqual(['parent'])
  })
})

describe('armThirdWoundSidesFromSnapshot', () => {
  it('liefert LA bei aktivem Schildarm mit drei Wunden', () => {
    const zones = { ...emptyZones(), schildarm: { rs: '0', w: 3 } }
    const sides = armThirdWoundSidesFromSnapshot(snap({ hitZones: { notiz: '', zones } }))
    expect(sides.has('LA')).toBe(true)
    expect(sides.has('RA')).toBe(false)
  })

  it('liefert nichts wenn Schildarm inaktiv trotz 3 Wunden', () => {
    const defs = cloneDefaultWappenDefs().map((d) =>
      d.id === 'schildarm' ? { ...d, active: false } : d
    )
    const zones = { ...emptyZones(), schildarm: { rs: '0', w: 3 } }
    const sides = armThirdWoundSidesFromSnapshot(
      snap({ hitZones: { notiz: '', zones }, wappenDefs: defs })
    )
    expect(sides.has('LA')).toBe(false)
  })

  it('liefert LA und RA wenn beide Arme drei Wunden haben', () => {
    const zones = {
      ...emptyZones(),
      schildarm: { rs: '0', w: 3 },
      schwertarm: { rs: '0', w: 3 },
    }
    const sides = armThirdWoundSidesFromSnapshot(snap({ hitZones: { notiz: '', zones } }))
    expect(sides.has('LA')).toBe(true)
    expect(sides.has('RA')).toBe(true)
  })
})

describe('updateLastSafeLeIfSafe', () => {
  it('speichert LE bei Band -1', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '40',
      heroExLeMax: '40',
    })
    updateLastSafeLeIfSafe(m)
    expect(m[HERO_EX_LAST_SAFE_LE]).toBe('40')
  })

  it('ändert nichts bei LE im Malus-Band', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '1',
      heroExLeMax: '10',
      [HERO_EX_LAST_SAFE_LE]: '7',
    })
    updateLastSafeLeIfSafe(m)
    expect(m[HERO_EX_LAST_SAFE_LE]).toBe('7')
  })

  it('überschreibt lastSafe nicht beim Absinken unter 1/2', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      heroExLe: '20',
      heroExLeMax: '40',
    })
    updateLastSafeLeIfSafe(m)
    expect(m[HERO_EX_LAST_SAFE_LE]).toBe('20')
    m.heroExLe = '5'
    updateLastSafeLeIfSafe(m)
    expect(m[HERO_EX_LAST_SAFE_LE]).toBe('20')
  })
})

describe('Eigenschafts-Schwellen Auto-Mods (auto-attr-*)', () => {
  const attrCtx = { round: 1, navIni: 12 }

  it('löst bei leeren Eigenschaftsfeldern keinen Auto-Mod aus', () => {
    const mods = buildHeroAutoModRecords(
      snap({
        mu: '',
        kl: '',
        inn: '',
        ch: '',
        ff: '',
        ge: '',
        ko: '',
        kk: '',
      }),
      attrCtx
    )
    expect(
      mods.filter((m) => String(m.bundleId ?? '').startsWith(AUTO_ATTR_PREFIX))
    ).toEqual([])
  })

  it('erzeugt alle 8 Eigenschafts-Schwellen (inkl. Stufe 1 & 2 für GE/KK) mit Code, Effekt-Wort und Regel-Tooltip', () => {
    const cases = [
      { field: 'mu', val: '0', code: 'MU ≤ 0', effect: 'Panikstarre', stage: 1, quotePart: 'vollständigen geistigen Zusammenbruch' },
      { field: 'kl', val: '0', code: 'KL ≤ 0', effect: 'Denkausfall', stage: 1, quotePart: 'Riesenamöbe' },
      { field: 'inn', val: '-1', code: 'IN ≤ 0', effect: 'Apathie', stage: 1, quotePart: 'Stalagmiten' },
      { field: 'ch', val: '0', code: 'CH ≤ 0', effect: 'Entseelt', stage: 1, quotePart: 'magischen Aura' },
      { field: 'ff', val: '0', code: 'FF ≤ 0', effect: 'Gichtlähmung', stage: 1, quotePart: 'gichtartigen Lähmung' },
      { field: 'ge', val: '4', code: 'GE ≤ 4', effect: 'Gehunfähig', stage: 1, quotePart: 'Delirium' },
      { field: 'ge', val: '0', code: 'GE ≤ 0', effect: 'Rübenbrei', stage: 2, quotePart: 'Thorwaler Rübenbrei' },
      { field: 'ko', val: '0', code: 'KO ≤ 0', effect: 'Tod', stage: 1, quotePart: 'Organversagen' },
      { field: 'kk', val: '4', code: 'KK ≤ 4', effect: 'Immobil', stage: 1, quotePart: 'Delirium' },
      { field: 'kk', val: '0', code: 'KK ≤ 0', effect: 'Kraftlos', stage: 2, quotePart: 'tulamidischer Weichkäse' },
    ]

    for (const c of cases) {
      const s = snap({ ko: '12', [c.field]: c.val })
      const mods = buildHeroAutoModRecords(s, attrCtx)
      const bid = `${AUTO_ATTR_PREFIX}${c.field}`
      const hit = mods.filter((m) => m.bundleId === bid)
      expect(hit, `${c.field}=${c.val}`).toHaveLength(1)
      expect(hit[0].label).toBe(c.effect)
      expect(hit[0].field).toBe(c.field)
      expect(hit[0].delta).toBe(0)
      expect(computeAutoTriggerSignature(s, bid)).toBe(c.stage)
      const info = resolveAttrThresholdMetaForBundle(bid, hit[0].label)
      expect(info?.code).toBe(c.code)
      expect(info?.effect).toBe(c.effect)
      expect(info?.tooltip).toContain(c.quotePart)
    }

    expect(Object.keys(ATTR_THRESHOLD_SPECS)).toHaveLength(8)
  })

  it('triggert nicht über den Schwellen (MU=1, GE=5, KK=5)', () => {
    const mods = buildHeroAutoModRecords(
      snap({
        mu: '1',
        kl: '1',
        inn: '1',
        ch: '1',
        ff: '1',
        ge: '5',
        ko: '1',
        kk: '5',
      }),
      attrCtx
    )
    expect(
      mods.filter((m) => String(m.bundleId ?? '').startsWith(AUTO_ATTR_PREFIX))
    ).toEqual([])
  })

  it('berücksichtigt aktive manuelle Mods (Delta und Fixwert) sowie Wunden-Auto-Mods', () => {
    const mDelta = /** @type {Record<string, unknown>} */ ({
      initiative: 12,
      heroExLe: '30',
      heroExLeMax: '30',
      heroExKo: '12',
      heroExMu: '10',
      heroExKk: '6',
      [HERO_EX_MODS]: [
        {
          id: 'man-mu',
          bundleId: 'b-man-mu',
          field: 'mu',
          delta: -10,
          label: 'Furcht',
          duration: 3,
          addedRound: 1,
          permanent: true,
        },
      ],
    })
    const sDelta = snapshotFromTrackerMeta(mDelta)
    expect(effectiveAttrForThresholds(sDelta, 'mu', mDelta, attrCtx)).toBe(0)
    patchHeroExModsWithAutoBundles(mDelta, sDelta, attrCtx)
    expect(
      /** @type {any[]} */ (mDelta[HERO_EX_MODS]).some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}mu` && x.label === 'Panikstarre'
      )
    ).toBe(true)

    // Wunde am Schwertarm gibt KK -2 -> KK 6 wird effektiv 4 (KK ≤ 4 / Immobil)
    const zones = { ...emptyZones(), schwertarm: { rs: '0', w: 1 } }
    const sWound = snap({ kk: '6', hitZones: { notiz: '', zones } })
    const woundMods = buildHeroAutoModRecords(sWound, attrCtx)
    expect(
      woundMods.some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}kk` && x.label === 'Immobil'
      )
    ).toBe(true)

    // Manueller Fixwert GE = 0 triggert Stufe 2 (Rübenbrei)
    const mFixed = /** @type {Record<string, unknown>} */ ({
      initiative: 12,
      heroExLe: '30',
      heroExLeMax: '30',
      heroExKo: '12',
      heroExGe: '12',
      [HERO_EX_MODS]: [
        {
          id: 'man-ge-fix',
          bundleId: 'b-man-ge-fix',
          field: 'ge',
          delta: 0,
          absolute: true,
          label: 'Versteinert',
          duration: 1,
          addedRound: 1,
          permanent: true,
        },
      ],
    })
    const sFixed = snapshotFromTrackerMeta(mFixed)
    patchHeroExModsWithAutoBundles(mFixed, sFixed, attrCtx)
    expect(
      /** @type {any[]} */ (mFixed[HERO_EX_MODS]).some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}ge` && x.label === 'Rübenbrei'
      )
    ).toBe(true)
  })

  it('unterdrückt Stufe 1 nach Entfernen (×), re-triggert aber bei Verschlechterung auf Stufe 2 und nach Erholung', () => {
    const m = /** @type {Record<string, unknown>} */ ({
      initiative: 12,
      heroExLe: '30',
      heroExLeMax: '30',
      heroExKo: '12',
      heroExGe: '4',
    })
    const ctx = { round: 1, navIni: 12 }
    patchHeroExModsWithAutoBundles(m, snapshotFromTrackerMeta(m), ctx)
    expect(
      /** @type {any[]} */ (m[HERO_EX_MODS]).some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}ge` && x.label === 'Gehunfähig'
      )
    ).toBe(true)

    // Entfernen per × unterdrückt Stufe 1 ohne GE zu verändern
    applyBundleRemovalCleanup(m, `${AUTO_ATTR_PREFIX}ge`, ctx)
    expect(m.heroExGe).toBe('4')
    expect(m[HERO_EX_AUTO_SUPPRESSED]?.[`${AUTO_ATTR_PREFIX}ge`]).toBe(1)
    expect(
      /** @type {any[]} */ (m[HERO_EX_MODS] ?? []).some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}ge`
      )
    ).toBe(false)

    // Absinken auf GE = 0 (Stufe 2) bricht die Unterdrückung -> Rübenbrei erscheint
    m.heroExGe = '0'
    patchHeroExModsWithAutoBundles(m, snapshotFromTrackerMeta(m), ctx)
    expect(
      /** @type {any[]} */ (m[HERO_EX_MODS]).some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}ge` && x.label === 'Rübenbrei'
      )
    ).toBe(true)

    // Erholung auf GE = 5 entfernt Chip und löscht Unterdrückung
    m.heroExGe = '5'
    patchHeroExModsWithAutoBundles(m, snapshotFromTrackerMeta(m), ctx)
    expect(
      /** @type {any[]} */ (m[HERO_EX_MODS] ?? []).some(
        (x) => x.bundleId === `${AUTO_ATTR_PREFIX}ge`
      )
    ).toBe(false)
    expect(m[HERO_EX_AUTO_SUPPRESSED]).toBeUndefined()
  })
})
