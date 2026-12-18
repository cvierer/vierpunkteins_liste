/**
 * Automatische Helden-Mods aus Trefferzonen-Wunden und LE-/AU-Schwellen.
 * Reine Ableitung — Basiswerte (heroExAt, …) bleiben unverändert.
 */

import OBR from '@owlbear-rodeo/sdk'
import {
  clampWound,
  hzWKey,
  readHitZoneBundle,
} from './hitZoneMeta.js'
import { zoneStageFromWounds } from './heroBlockAutoMod.js'
import { getCombat } from './combatRoom.js'
import {
  activeAbsoluteValueForField,
  effectiveDeltaForField,
  generateModBundleId,
  HERO_EX_MODS,
  readHeroExMods,
} from './heroExMods.js'
import { readOwnerIniReferenceForMods } from './ownerIniReference.js'
import { getRoomSettings } from './roomSettings.js'
import { TRACKER_ITEM_META_KEY } from './participants.js'
import {
  autoModDeltasForWappen,
  cloneDefaultWappenDefs,
  effectiveWappenForHero,
} from './wappenDefs.js'

/** Liefert die Wappen-Liste aus dem Snapshot oder fällt auf die Defaults zurück. */
function wappenDefsFromSnap(snap) {
  const list = snap?.wappenDefs
  if (Array.isArray(list) && list.length > 0) return list
  return cloneDefaultWappenDefs()
}

/** Tracker-Meta: unterdrückte Auto-Bündel bis sich die Quellsignatur ändert. */
export const HERO_EX_AUTO_SUPPRESSED = 'heroExAutoSuppressed'

/** Tracker-Meta: manuelles bun-* → ursprüngliche auto-* bundleId (nach Konvertieren). */
export const HERO_EX_BUNDLE_ORIGIN = 'heroExBundleOrigin'

/** Tracker-Meta: zuletzt LE im „sicheren“ Band (leBand === -1, d. h. ≥ 1/2 LEmax). */
export const HERO_EX_LAST_SAFE_LE = 'heroExLastSafeLe'

const HERO_EX_LE = 'heroExLe'
const HERO_EX_LE_MAX = 'heroExLeMax'
const HERO_EX_AU = 'heroExAu'
const HERO_EX_AU_MAX = 'heroExAuMax'
const HERO_EX_SHOW_AU = 'heroExShowAu'
const HERO_EX_KO = 'heroExKo'
const HERO_EX_MU = 'heroExMu'
const HERO_EX_KL = 'heroExKl'
const HERO_EX_IN = 'heroExIn'
const HERO_EX_CH = 'heroExCh'
const HERO_EX_FF = 'heroExFf'
const HERO_EX_GE = 'heroExGe'
const HERO_EX_KK = 'heroExKk'
const HERO_EX_GS = 'heroExGs'
const HERO_EX_WS = 'heroExWs'
const HERO_EX_LE_THRESHOLD = 'heroExLeThreshold'
const HERO_EX_SHOW_FK = 'heroExShowFk'
const HERO_EX_UNFAEHIG_THRESHOLD = 'heroExUnfaehigThreshold'
const HERO_EX_UNFAEHIG_FIXED_FIELDS = 'heroExUnfaehigFixedFields'
const HERO_DEATH_AT_MINUS_ONE_POINT_FIVE_KO = 'heroDeathAtMinusOnePointFiveKo'
const HERO_DEATH_MODE = 'heroDeathMode'
const HERO_EX_WAPPEN_TEMPLATE = 'heroExWappenTemplate'

export const AUTO_MOD_BUNDLE_PREFIX = 'auto-'
const AUTO_ZONE_PREFIX = `${AUTO_MOD_BUNDLE_PREFIX}zone-`
export const AUTO_ATTR_PREFIX = `${AUTO_MOD_BUNDLE_PREFIX}attr-`
const AUTO_LE_BAND_BUNDLE_ID = 'auto-le-band'
const AUTO_LE_TAW_ZFW_BUNDLE_ID = 'auto-le-tawzfw'
export const AUTO_LE_UNFAEHIG_BUNDLE_ID = 'auto-le-unfaehig'
const AUTO_LE_MAXLOSS_BUNDLE_ID = 'auto-le-maxloss'
export const AUTO_AU_BAND_BUNDLE_ID = 'auto-au-band'
const AUTO_BLUTEND_BUNDLE_ID = 'auto-blutend'

export const AUTO_ATTR_FIELD_ORDER = Object.freeze([
  'mu',
  'kl',
  'inn',
  'ch',
  'ff',
  'ge',
  'ko',
  'kk',
])

/**
 * Eigenschafts-Schwellen für automatische Status-Mods.
 * Je Feld vom schwereren zum leichteren Schwellenwert sortiert (erster Treffer `eff <= max` gewinnt).
 *
 * @typedef {{ stage: number, max: number, code: string, effect: string, tooltip: string }} AttrThresholdSpec
 * @type {Readonly<Record<string, readonly AttrThresholdSpec[]>>}
 */
export const ATTR_THRESHOLD_SPECS = Object.freeze({
  mu: Object.freeze([
    Object.freeze({
      stage: 1,
      max: 0,
      code: 'MU \u2264 0',
      effect: 'Panikstarre',
      tooltip:
        '\u201EBei MU \u2264 0 erleidet der Held einen vollst\u00E4ndigen geistigen Zusammenbruch (totale Katatonie, Panikstarre oder Bewusstlosigkeit) und ist vollkommen handlungsunf\u00E4hig.\u201C',
    }),
  ]),
  kl: Object.freeze([
    Object.freeze({
      stage: 1,
      max: 0,
      code: 'KL \u2264 0',
      effect: 'Denkausfall',
      tooltip:
        '\u201EF\u00FCr kurze Zeit (KL 0) verf\u00FCgt der Anwender \u00FCber die unvergleichliche Intelligenz einer Riesenam\u00F6be und ist zu wirklich nichts f\u00E4hig.\u201C',
    }),
  ]),
  inn: Object.freeze([
    Object.freeze({
      stage: 1,
      max: 0,
      code: 'IN \u2264 0',
      effect: 'Apathie',
      tooltip:
        '\u201EDer Anwender erh\u00E4lt das Einf\u00FChlungs- und Reaktionsverm\u00F6gen eines Stalagmiten (IN 0); es treten vollst\u00E4ndige Apathie und Orientierungslosigkeit ein.\u201C',
    }),
  ]),
  ch: Object.freeze([
    Object.freeze({
      stage: 1,
      max: 0,
      code: 'CH \u2264 0',
      effect: 'Entseelt',
      tooltip:
        '\u201EV\u00F6lliges Erl\u00F6schen der magischen Aura und Pers\u00F6nlichkeit; das Wesen wirkt entseelt, extrem absto\u00DFend oder vollkommen teilnahmslos.\u201C',
    }),
  ]),
  ff: Object.freeze([
    Object.freeze({
      stage: 1,
      max: 0,
      code: 'FF \u2264 0',
      effect: 'Gichtl\u00E4hmung',
      tooltip:
        '\u201EF\u00FChrt zu einer gichtartigen L\u00E4hmung der Finger (FF 0); Gegenst\u00E4nde entgleiten den H\u00E4nden und jegliche Feinmotorik f\u00E4llt vollst\u00E4ndig aus.\u201C',
    }),
  ]),
  ge: Object.freeze([
    Object.freeze({
      stage: 2,
      max: 0,
      code: 'GE \u2264 0',
      effect: 'R\u00FCbenbrei',
      tooltip:
        '\u201EDer Anwender wird so gewandt, als wenn er sich in Thorwaler R\u00FCbenbrei bewegen w\u00FCrde (GE 0); Bewegung und Ausweichen sind unm\u00F6glich.\u201C',
    }),
    Object.freeze({
      stage: 1,
      max: 4,
      code: 'GE \u2264 4',
      effect: 'Gehunf\u00E4hig',
      tooltip:
        '\u201EFallen GE oder KK auf 4 oder weniger, kann sich das Opfer nicht mehr selbstst\u00E4ndig fortbewegen. Es kommt zum Delirium.\u201C',
    }),
  ]),
  ko: Object.freeze([
    Object.freeze({
      stage: 1,
      max: 0,
      code: 'KO \u2264 0',
      effect: 'Tod',
      tooltip:
        '\u201EF\u00E4llt die KO auf 0, stirbt das Opfer an physischem Organversagen, Auszehrung oder k\u00F6rperlichem Zerfall.\u201C',
    }),
  ]),
  kk: Object.freeze([
    Object.freeze({
      stage: 2,
      max: 0,
      code: 'KK \u2264 0',
      effect: 'Kraftlos',
      tooltip:
        '\u201EDer Anwender ist schlapp wie tulamidischer Weichk\u00E4se (KK 0); v\u00F6llige Muskelschw\u00E4che, der Held kann weder stehen noch eine Waffe heben.\u201C',
    }),
    Object.freeze({
      stage: 1,
      max: 4,
      code: 'KK \u2264 4',
      effect: 'Immobil',
      tooltip:
        '\u201EFallen KK oder GE auf 4 oder weniger, kann sich das Opfer nicht mehr selbstst\u00E4ndig fortbewegen. Es kommt zum Delirium.\u201C',
    }),
  ]),
})

const THREE_WOUND_PRIORITY_ZONE_IDS = Object.freeze([
  'kopf',
  'brust',
  'ruecken',
  'rumpf',
  'bauch',
  'lbein',
  'rbein',
  'beine',
])
const BLUTEND_TORSO_ZONES = Object.freeze(['kopf', 'brust', 'ruecken', 'bauch'])
export const UNFAEHIG_FIXED_ZERO_FIELDS = Object.freeze(['at', 'pa', 'a', 'tp', 'fk', 'gs'])

/**
 * Priorisierung: mindestens eine 3. Wunde an KF/BR/RU/BA/LB/RB aktiv.
 *
 * @param {Record<string, unknown>} snap
 * @returns {boolean}
 */
export function hasGsZeroPriorityFromSnapshot(snap) {
  const wappenDefs = wappenDefsFromSnap(snap)
  for (const def of wappenDefs) {
    if (!def?.active) continue
    if (!THREE_WOUND_PRIORITY_ZONE_IDS.includes(def.id)) continue
    const w = clampWound(snap.hitZones?.zones?.[def.id]?.w ?? 0)
    if (w >= 3) return true
  }
  const rumpfW = clampWound(snap.hitZones?.zones?.rumpf?.w ?? 0)
  if (rumpfW >= 3) return true
  const beineW = clampWound(snap.hitZones?.zones?.beine?.w ?? 0)
  if (beineW >= 3) return true
  return false
}

/**
 * @param {string} zoneId
 * @param {number} wounds
 * @param {string | undefined} [abbr]
 */
function autoZoneWoundLabel(zoneId, wounds, abbr) {
  const w = Math.max(1, Math.floor(Number(wounds)) || 1)
  const zid = String(zoneId ?? '').trim().toLowerCase()
  const zoneAbbr = String(abbr ?? '').trim().toUpperCase()
  if (zoneAbbr) {
    if (zid === 'brust' || zid === 'ruecken' || zid === 'bauch') {
      return `${zoneAbbr} ↓${w}/↓${2 * w}`
    }
    return `${zoneAbbr} ↓${2 * w}`
  }
  if (zid === 'kopf') return `KF ↓${2 * w}`
  if (zid === 'schildarm') return `LA ↓${2 * w}`
  if (zid === 'schwertarm') return `RA ↓${2 * w}`
  if (zid === 'lbein') return `LB ↓${2 * w}`
  if (zid === 'rbein') return `RB ↓${2 * w}`
  if (zid === 'brust' || zid === 'ruecken' || zid === 'bauch') {
    return `${String(zoneId || '').trim().toUpperCase()} ↓${w}/↓${2 * w}`
  }
  return `${w}*W ${String(zoneId || '').trim().toUpperCase()}`
}

/** @param {string} raw */
function parseSignedInt(raw) {
  const t = String(raw ?? '').trim()
  if (t === '') return null
  const n = parseInt(t, 10)
  return Number.isFinite(n) ? n : null
}

/** @param {string} raw */
function parseNonNegInt(raw) {
  const t = String(raw ?? '').trim()
  if (t === '') return null
  const n = parseInt(t, 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * @param {number} le
 * @param {number} leMax
 */
export function leBand(le, leMax, extraThreshold = null) {
  if (le <= 0) return 4
  if (Number.isFinite(Number(extraThreshold))) {
    const t = Math.max(0, Math.floor(Number(extraThreshold)))
    if (t > 0 && le <= t) return 3
  }
  if (le * 4 < leMax) return 2
  if (le * 3 < leMax) return 1
  if (le * 2 < leMax) return 0
  return -1
}

/**
 * @param {number} band
 */
export function leAtPaMalusForBand(band) {
  if (band >= 2) return 3
  if (band === 1) return 2
  if (band === 0) return 1
  return 0
}

/**
 * AU-Band: kein &lt;1/2; ≤0 ist eigenes Band für kampfunfähig.
 *
 * @param {number} au
 * @param {number} auMax
 * @returns {number} 3 = ≤0, 2 = &lt;1/4, 1 = &lt;1/3, −1 = ok
 */
export function auBand(au, auMax) {
  if (au <= 0) return 3
  if (au * 4 < auMax) return 2
  if (au * 3 < auMax) return 1
  return -1
}

/**
 * @param {number} band
 * @returns {number} Malusbetrag für AT/PA/IB
 */
export function auAtPaIbMalusForBand(band) {
  if (band >= 2) return 2
  if (band === 1) return 1
  return 0
}

/**
 * Mouseover-Text für das AU-Band-Chip (AT/PA/IB — Ta&Za lebt im Stern-Chip).
 *
 * @param {number} band
 * @deprecated Ta&Za-Texte liegen im auto-le-tawzfw-Stern; bleibt für Tests/Legacy.
 */
export function auBandTooltipDe(band) {
  if (band >= 3) return 'unmöglich'
  if (band === 2) return 'Talent- & Zauberproben ↓6'
  if (band === 1) return 'Talent- & Zauberproben ↓3'
  return ''
}

/**
 * @param {number} band
 */
export function leTalentZauberErschwernis(band) {
  if (band >= 2) return 9
  if (band === 1) return 6
  if (band === 0) return 3
  return 0
}

/**
 * AU-Beitrag zu Talent- & Zauberproben (Band ≥3 = unmöglich, nicht numerisch).
 *
 * @param {number} band
 */
export function auTalentZauberErschwernis(band) {
  if (band === 2) return 6
  if (band === 1) return 3
  return 0
}

function genModId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `mod-${crypto.randomUUID()}`
    }
  } catch {
    /* ignore */
  }
  return `mod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Bruchteil-Anteil der LE-Schwelle (z. B. "<1/2") für UI wie Mod-Chip.
 *
 * @param {number} band
 */
export function leBandLabelDe(band) {
  if (band >= 2) return '<1/4'
  if (band === 1) return '<1/3'
  if (band === 0) return '<1/2'
  return ''
}

/**
 * Kompakte LE-Labels für Auto-Mod-Chips:
 * kritische Bereiche explizit statt nur Bruchteil-Band.
 *
 * @param {number} band
 */
function leAutoChipLabelDe(band, extraThreshold = null) {
  if (band >= 4) return '<=0'
  if (band === 3) {
    const t = Number(extraThreshold)
    return Number.isFinite(t) && t > 0 ? `<${Math.floor(t)}` : '<S'
  }
  return leBandLabelDe(band)
}

/**
 * @param {Record<string, unknown>} snap
 * @returns {number | null}
 */
function readLeThresholdFromSnapshot(snap) {
  const t = String(snap?.leThreshold ?? '').trim().toLowerCase()
  if (!t || t === 'off' || t === 'none' || t === 'false' || t === '0') return null
  const n = Math.floor(Number(t.replace(',', '.')))
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

/**
 * @param {Record<string, unknown>} snap
 * @returns {boolean}
 */
function showFkFromSnapshot(snap) {
  const t = String(snap?.showFk ?? '').trim().toLowerCase()
  return !['0', 'false', 'off', 'no', 'nein'].includes(t)
}

/**
 * @param {Record<string, unknown>} snap
 * @returns {number}
 */
function readUnfaehigThresholdFromSnapshot(snap) {
  const t = String(snap?.unfaehigThreshold ?? '').trim().toLowerCase()
  const n = Math.floor(Number(t.replace(',', '.')))
  if (t && Number.isFinite(n) && n >= 0) return n
  const tpl = String(snap?.wappenTemplate ?? '').trim().toLowerCase()
  return tpl === 'vierbeiner' ? 0 : 5
}

/**
 * @param {Record<string, unknown>} snap
 * @returns {number | null}
 */
function readUnfaehigFixedLeFromSnapshot(snap) {
  const txt = String(snap?.unfaehigFixedFields ?? '')
  for (const part of txt.split(',')) {
    const [kRaw, vRaw] = String(part ?? '').split('=')
    const k = String(kRaw ?? '').trim().toLowerCase()
    if (k !== 'gs') continue
    const n = Math.floor(Number(String(vRaw ?? '').trim().replace(',', '.')))
    if (Number.isFinite(n) && n >= 0) return n
  }
  return null
}

/**
 * @param {Record<string, unknown>} snap
 * @returns {boolean}
 */
function deathModeFromSnapshot(snap) {
  const v = String(snap?.deathMode ?? '')
    .trim()
    .toLowerCase()
  if (v === 'lt0' || v === 'minusko' || v === 'minusonepointfiveko') {
    return v === 'minusko'
      ? 'minusKo'
      : v === 'minusonepointfiveko'
        ? 'minusOnePointFiveKo'
        : 'lt0'
  }
  const legacy = String(snap?.deathAtMinusOnePointFiveKo ?? '')
    .trim()
    .toLowerCase()
  if (['1', 'true', 'on', 'yes', 'ja'].includes(legacy)) return 'minusOnePointFiveKo'
  const tpl = String(snap?.wappenTemplate ?? '').trim().toLowerCase()
  return tpl === 'vierbeiner' ? 'lt0' : 'minusKo'
}

/**
 * Zusätzliche LE/KO-Stufen für Auto-Label im negativen Bereich.
 *
 * @param {number} leNum
 * @param {number | null} koNum
 */
function leKoCriticalLabel(leNum, koNum) {
  if (leNum > 0) return ''
  if (!(koNum != null && koNum > 0)) return '<=0'
  const depth = -leNum
  if (depth > 1.5 * koNum) return '<-1,5KO'
  if (depth > koNum) return '<-KO'
  if (depth > 0.5 * koNum) return '<-KO/2'
  return '<=0'
}

/**
 * @param {number | null} leNum
 * @param {number | null} koNum
 * @param {'lt0'|'minusKo'|'minusOnePointFiveKo'} deathMode
 * @returns {boolean}
 */
function isDeathTriggered(leNum, koNum, deathMode) {
  if (leNum === null) return false
  if (deathMode === 'lt0') return leNum <= 0
  if (!(koNum != null && koNum > 0)) return false
  const depth = -leNum
  const deathThreshold = deathMode === 'minusOnePointFiveKo' ? 1.5 * koNum : koNum
  return depth >= deathThreshold
}

/**
 * Zusatzeffekt-Schwelle: unterschreitet LE den negativen WS-Wert,
 * gilt die MAX-Reduktion.
 *
 * @param {number | null} leNum
 * @param {number | null} wsNum
 * @returns {boolean}
 */
function isBelowNegativeWsThreshold(leNum, wsNum) {
  if (!(leNum != null && Number.isFinite(leNum))) return false
  if (!(wsNum != null && Number.isFinite(wsNum) && wsNum > 0)) return false
  return leNum < -wsNum
}

/**
 * Gemeinsame Label-Priorität für LE-basierte Auto-Chips:
 * Tod > sterbend > unfähig-Schwelle > Band.
 *
 * @param {number} leNum
 * @param {number | null} koNum
 * @param {'lt0'|'minusKo'|'minusOnePointFiveKo'} deathMode
 * @param {number} band
 * @param {number | null} criticalThreshold
 * @returns {'rip'|'sterbend'|'unfaehig'|'band0'|'band1'|'band2plus'|'fallback'}
 */
function leAutoLabelKind(leNum, koNum, deathMode, band, criticalThreshold) {
  if (isDeathTriggered(leNum, koNum, deathMode)) return 'rip'
  if (leNum <= 0) return 'sterbend'
  if (Number.isFinite(Number(criticalThreshold)) && leNum <= Number(criticalThreshold)) {
    return 'unfaehig'
  }
  if (band === 0) return 'band0'
  if (band === 1) return 'band1'
  if (band >= 2) return 'band2plus'
  return 'fallback'
}

/**
 * @typedef {{
 *   round: number | null | undefined,
 *   navIni: number | null | undefined,
 * }} HeroAutoModCtx
 */

/**
 * @param {Record<string, unknown> | undefined} meta
 * @returns {Record<string, number>}
 */
export function readAutoSuppressed(meta) {
  const raw = /** @type {any} */ (meta)?.[HERO_EX_AUTO_SUPPRESSED]
  if (!raw || typeof raw !== 'object') return {}
  /** @type {Record<string, number>} */
  const out = {}
  for (const [k, v] of Object.entries(raw)) {
    const n = Math.floor(Number(v))
    if (!k || typeof k !== 'string' || !k.startsWith(AUTO_MOD_BUNDLE_PREFIX)) continue
    if (!Number.isFinite(n)) continue
    out[k] = n
  }
  return out
}

/**
 * @param {Record<string, unknown> | undefined} meta
 * @returns {Record<string, string>} bun-* → ursprüngliche auto-* bundleId
 */
export function readBundleOriginMap(meta) {
  const raw = /** @type {any} */ (meta)?.[HERO_EX_BUNDLE_ORIGIN]
  if (!raw || typeof raw !== 'object') return {}
  /** @type {Record<string, string>} */
  const out = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!k || typeof k !== 'string') continue
    const vs = String(v ?? '').trim()
    if (!vs.startsWith(AUTO_MOD_BUNDLE_PREFIX)) continue
    out[k] = vs
  }
  return out
}

/**
 * @param {Record<string, unknown> | undefined} meta
 * @param {string} bundleId
 * @returns {string | null} auto-* id oder null
 */
export function resolveOriginAutoId(meta, bundleId) {
  const bid = String(bundleId ?? '').trim()
  if (!bid) return null
  if (bid.startsWith(AUTO_MOD_BUNDLE_PREFIX)) return bid
  const o = readBundleOriginMap(meta)[bid]
  return o ?? null
}

/**
 * Speichert letztes LE im Band ohne AT/PA-Malus (leBand === -1).
 *
 * @param {Record<string, unknown>} m — Tracker-Metadaten (mutiert)
 */
export function updateLastSafeLeIfSafe(m) {
  const snap = snapshotFromTrackerMeta(m)
  const leNum = parseSignedInt(snap.le)
  const leMaxNum = parseNonNegInt(snap.leMax)
  if (leNum === null || leMaxNum === null || leMaxNum <= 0) return
  if (leBand(leNum, leMaxNum, readLeThresholdFromSnapshot(snap)) !== -1) return
  m[HERO_EX_LAST_SAFE_LE] = String(leNum)
}

/**
 * Wie `readNavIniForModPatch` in iniModMeta — ohne Zirkelimport.
 * @returns {number}
 */
function readNavIniForModPatchDom() {
  try {
    const host = document.querySelector('#initiative-list-host')
    if (host instanceof HTMLElement) {
      const raw = host.dataset.currentNavIni
      if (raw === '+inf') return Number.POSITIVE_INFINITY
      if (raw === '-inf') return Number.NEGATIVE_INFINITY
      if (raw && raw !== '') {
        const n = Number(raw)
        if (Number.isFinite(n)) return n
      }
    }
  } catch {
    /* ignore */
  }
  return Number.POSITIVE_INFINITY
}

/** @returns {HeroAutoModCtx} */
function defaultHeroAutoModCtx() {
  const comb = getCombat()
  const rRound =
    comb?.started && Number.isFinite(Number(comb.round))
      ? Number(comb.round)
      : null
  return { round: rRound, navIni: readNavIniForModPatchDom() }
}

/**
 * LE fuer LE-Schwellen inkl. aktiver LE-Mods (falls Owner-INI vorliegt).
 *
 * @param {Record<string, unknown>} snap
 * @param {Record<string, unknown> | undefined} meta
 * @param {HeroAutoModCtx | undefined} ctx
 * @returns {number | null}
 */
export function effectiveLeForThresholds(snap, meta, ctx) {
  const leBase = parseSignedInt(snap.le)
  if (leBase === null) return null
  if (!meta) return leBase
  const ownerIni = readOwnerIniReferenceForMods(meta)
  if (!(ownerIni != null && Number.isFinite(ownerIni))) return leBase
  const round =
    ctx?.round != null && Number.isFinite(Number(ctx.round))
      ? Number(ctx.round)
      : null
  const navIni =
    ctx?.navIni === Number.POSITIVE_INFINITY || ctx?.navIni === Number.NEGATIVE_INFINITY
      ? ctx.navIni
      : Number.isFinite(Number(ctx?.navIni))
        ? Number(ctx.navIni)
        : null
  const dLe = effectiveDeltaForField(meta, 'le', ownerIni, round, navIni)
  if (!Number.isFinite(dLe) || dLe === 0) return leBase
  return leBase + dLe
}

/**
 * Effektive AU inkl. aktiver AU-Mods (wie {@link effectiveLeForThresholds}).
 *
 * @param {Record<string, unknown>} snap
 * @param {Record<string, unknown> | undefined} meta
 * @param {HeroAutoModCtx | undefined} ctx
 * @returns {number | null}
 */
export function effectiveAuForThresholds(snap, meta, ctx) {
  const auBase = parseSignedInt(snap.au)
  if (auBase === null) return null
  if (!meta) return auBase
  const ownerIni = readOwnerIniReferenceForMods(meta)
  if (!(ownerIni != null && Number.isFinite(ownerIni))) return auBase
  const round =
    ctx?.round != null && Number.isFinite(Number(ctx.round))
      ? Number(ctx.round)
      : null
  const navIni =
    ctx?.navIni === Number.POSITIVE_INFINITY || ctx?.navIni === Number.NEGATIVE_INFINITY
      ? ctx.navIni
      : Number.isFinite(Number(ctx?.navIni))
        ? Number(ctx.navIni)
        : null
  const dAu = effectiveDeltaForField(meta, 'au', ownerIni, round, navIni)
  if (!Number.isFinite(dAu) || dAu === 0) return auBase
  return auBase + dAu
}

/**
 * Summiert frische Wunden-Auto-Mod-Deltas für ein Eigenschaftsfeld aus dem Snapshot,
 * ohne unterdrückte Zonen einzurechnen.
 *
 * @param {Record<string, unknown>} snap
 * @param {string} field
 * @param {Record<string, number> | null} suppressed
 * @returns {number}
 */
function freshWoundAutoDeltaForAttr(snap, field, suppressed) {
  const wappenDefs = wappenDefsFromSnap(snap)
  let sum = 0
  for (const def of wappenDefs) {
    if (!def.active) continue
    const w = clampWound(snap.hitZones?.zones?.[def.id]?.w ?? 0)
    if (w <= 0) continue
    const bid = `${AUTO_ZONE_PREFIX}${def.id}`
    if (suppressed && suppressed[bid] === w) continue
    const deltas = autoModDeltasForWappen(def, w)
    const d = deltas[field]
    if (typeof d === 'number' && Number.isFinite(d)) sum += d
  }
  return sum
}

/**
 * Effektiver Eigenschaftswert inkl. aktiver manueller Mods (Fixwert oder Delta)
 * und frischer Wunden-Auto-Mods. Leere Felder liefern `null` (kein Auslöser).
 *
 * @param {Record<string, unknown>} snap
 * @param {string} field — z. B. `'mu'`, `'kl'`, `'inn'`, `'ch'`, `'ff'`, `'ge'`, `'ko'`, `'kk'`
 * @param {Record<string, unknown> | undefined} meta
 * @param {HeroAutoModCtx | undefined} ctx
 * @returns {number | null}
 */
export function effectiveAttrForThresholds(snap, field, meta, ctx) {
  const base = parseSignedInt(snap?.[field])
  if (base === null) return null
  const suppressed = meta ? readAutoSuppressed(meta) : null
  const woundDelta = freshWoundAutoDeltaForAttr(snap, field, suppressed)
  if (!meta) return base + woundDelta
  const ownerIni = readOwnerIniReferenceForMods(meta)
  if (!(ownerIni != null && Number.isFinite(ownerIni))) {
    return base + woundDelta
  }
  const round =
    ctx?.round != null && Number.isFinite(Number(ctx.round))
      ? Number(ctx.round)
      : null
  const navIni =
    ctx?.navIni === Number.POSITIVE_INFINITY ||
    ctx?.navIni === Number.NEGATIVE_INFINITY
      ? ctx.navIni
      : Number.isFinite(Number(ctx?.navIni))
        ? Number(ctx.navIni)
        : null
  const manualOnly = readHeroExMods(meta).filter(
    (x) => x && !String(x.bundleId ?? '').startsWith(AUTO_MOD_BUNDLE_PREFIX)
  )
  const manualMeta =
    manualOnly.length > 0 ? { ...meta, [HERO_EX_MODS]: manualOnly } : null
  if (manualMeta) {
    const absVal = activeAbsoluteValueForField(
      manualMeta,
      field,
      ownerIni,
      round,
      navIni
    )
    const manualDelta = effectiveDeltaForField(
      manualMeta,
      field,
      ownerIni,
      round,
      navIni
    )
    const dMan = Number.isFinite(manualDelta) ? manualDelta : 0
    if (absVal !== null && Number.isFinite(absVal)) {
      return absVal + dMan + woundDelta
    }
    if (dMan !== 0) {
      return base + dMan + woundDelta
    }
  }
  return base + woundDelta
}

/**
 * Liefert die aktivierte Eigenschafts-Schwellen-Spec oder `null`.
 *
 * @param {string} field
 * @param {number | null} effValue
 * @returns {AttrThresholdSpec | null}
 */
export function resolveAttrThresholdSpec(field, effValue) {
  if (effValue === null || !Number.isFinite(effValue)) return null
  const specs = ATTR_THRESHOLD_SPECS[field]
  if (!specs) return null
  for (const spec of specs) {
    if (effValue <= spec.max) return spec
  }
  return null
}

/**
 * Liefert Zeile-1-Code, Zeile-2-Effekt und Tooltip zu einem `auto-attr-*`-Bündel.
 *
 * @param {string} bundleId
 * @param {string} [label]
 * @returns {AttrThresholdSpec | null}
 */
export function resolveAttrThresholdMetaForBundle(bundleId, label) {
  const bid = String(bundleId ?? '')
  if (!bid.startsWith(AUTO_ATTR_PREFIX)) return null
  const field = bid.slice(AUTO_ATTR_PREFIX.length)
  const specs = ATTR_THRESHOLD_SPECS[field]
  if (!specs || specs.length === 0) return null
  const lbl = String(label ?? '').trim()
  if (lbl) {
    const byLabel = specs.find((s) => s.effect === lbl)
    if (byLabel) return byLabel
  }
  return specs[0]
}

/**
 * @param {Record<string, unknown>} snap
 * @returns {boolean}
 */
export function showAuFromSnapshot(snap) {
  if (snap?.showAu === true) return true
  if (snap?.showAu === false) return false
  const raw = String(snap?.showAu ?? '').trim().toLowerCase()
  return raw === '1' || ['true', 'on', 'yes', 'ja'].includes(raw)
}

/**
 * Gate: AU sichtbar und AU/AUmax gültig.
 *
 * @param {Record<string, unknown>} snap
 * @param {Record<string, unknown> | undefined} meta
 * @param {HeroAutoModCtx | undefined} ctx
 * @returns {{ active: boolean, au: number | null, auMax: number | null }}
 */
export function readAuAutoGate(snap, meta, ctx) {
  if (!showAuFromSnapshot(snap)) {
    return { active: false, au: null, auMax: null }
  }
  const au = effectiveAuForThresholds(snap, meta, ctx)
  const auMax = parseNonNegInt(snap.auMax)
  if (au === null || auMax === null || auMax <= 0) {
    return { active: false, au, auMax }
  }
  return { active: true, au, auMax }
}

/** Nicht-Arm-Zonen für „3. Wunde“ → kampfunfähig (Bits 3–9 der Signatur). */
const UNFAEHIG_NON_ARM_ZONE_IDS = Object.freeze([
  'kopf',
  'brust',
  'ruecken',
  'rumpf',
  'bauch',
  'lbein',
  'rbein',
  'beine',
])

/** Stabile Reihenfolge für LA/RA in `armSet`. */
const UNFAEHIG_ARM_ZONE_ORDER = Object.freeze(['schildarm', 'schwertarm'])

/**
 * Quellen für `auto-le-unfaehig`: LE-Schwelle, dritte Wunde am Arm, dritte Wunde woanders.
 * Zusatzeffekt: `leg3w` (menschliches Bein/Tier-Beine) erzwingt GS-Fix 0 in der UI.
 *
 * @param {Record<string, unknown>} snap — wie snapshotFromTrackerMeta / readHeroExpandSnapshot
 * @param {Record<string, unknown> | undefined} meta
 * @param {HeroAutoModCtx | undefined} ctx
 */
export function computeUnfaehigSources(snap, meta, ctx) {
  const leNum = effectiveLeForThresholds(snap, meta, ctx)
  const threshold = readUnfaehigThresholdFromSnapshot(snap)
  const leTriggered = leNum !== null && leNum <= threshold

  const auGate = readAuAutoGate(snap, meta, ctx)
  const auTriggered = auGate.active && auGate.au !== null && auGate.au <= 0

  /** @type {string[]} */
  const armSet = []
  let nonArm3w = false
  let leg3w = false

  const defs = wappenDefsFromSnap(snap)
  const nonArm = new Set(UNFAEHIG_NON_ARM_ZONE_IDS)

  for (const def of defs) {
    if (!def.active) continue
    const zid = def.id
    const w = clampWound(snap.hitZones?.zones?.[zid]?.w ?? 0)
    if (w < 3) continue
    if (zid === 'schildarm' || zid === 'schwertarm') {
      if (!armSet.includes(zid)) armSet.push(zid)
    } else if (nonArm.has(zid)) {
      nonArm3w = true
      if (zid === 'lbein' || zid === 'rbein' || zid === 'beine') leg3w = true
    }
  }
  /* Vierbeiner-Snapshots ohne aktive `beine`-Def im Runtime-Set trotzdem
     berücksichtigen, solange die Zone im Snapshot vorhanden ist. */
  const beineW = clampWound(snap.hitZones?.zones?.beine?.w ?? 0)
  if (beineW >= 3) {
    nonArm3w = true
    leg3w = true
  }

  armSet.sort(
    (a, b) =>
      UNFAEHIG_ARM_ZONE_ORDER.indexOf(a) - UNFAEHIG_ARM_ZONE_ORDER.indexOf(b)
  )

  return { leTriggered, auTriggered, armSet, nonArm3w, leg3w }
}

const UNFAEHIG_MARK_ALLOWED_FIELDS = Object.freeze([
  'at',
  'pa',
  'a',
  'tp',
  'fk',
  'gs',
])
const UNFAEHIG_MARK_DEFAULT_FIELDS = [...UNFAEHIG_MARK_ALLOWED_FIELDS]

/**
 * Unfähig-Durchstreichung / Mod-Badges: Bundle + Markierungsfelder aus Live-Snap
 * (gather) und gepatchten Mods — nicht nur aus persistierter Szene-Meta.
 *
 * @param {Record<string, unknown>} metaBase
 * @param {Record<string, unknown>} gatheredSnap LE/Wunden wie gather() oder Snapshot
 * @param {HeroAutoModCtx | undefined} ctx
 * @param {{ markFields?: string[], mode?: 'overlay' | 'display' }} [opts]
 */
export function resolveUnfaehigOverlayState(metaBase, gatheredSnap, ctx, opts = {}) {
  const mode = opts.mode === 'display' ? 'display' : 'overlay'
  const evalMeta = { ...(metaBase && typeof metaBase === 'object' ? metaBase : {}) }
  const snap =
    gatheredSnap && typeof gatheredSnap === 'object'
      ? gatheredSnap
      : snapshotFromTrackerMeta(evalMeta)
  const ctxResolved = ctx ?? defaultHeroAutoModCtx()
  patchHeroExModsWithAutoBundles(evalMeta, snap, ctxResolved)

  const mods = readHeroExMods(evalMeta)
  const hasLeUnfaehig = mods.some(
    (m) => String(m?.bundleId ?? '') === AUTO_LE_UNFAEHIG_BUNDLE_ID
  )
  const ufSrc = computeUnfaehigSources(snap, evalMeta, ctxResolved)
  const hasAuUnfaehig =
    ufSrc.auTriggered === true &&
    mods.some((m) => String(m?.bundleId ?? '') === AUTO_AU_BAND_BUNDLE_ID)
  const active = hasLeUnfaehig || hasAuUnfaehig
  /** @type {Set<string>} */
  const marked = new Set()

  if (!active) {
    return { active: false, marked, ufSrc, armOnly: false, evalMeta }
  }

  const armOnly =
    !ufSrc.leTriggered &&
    !ufSrc.auTriggered &&
    !ufSrc.nonArm3w &&
    ufSrc.armSet.length > 0

  if (armOnly) {
    if (mode === 'display') {
      for (const key of ['at', 'pa', 'ff', 'kk']) marked.add(key)
    }
    marked.add('fk')
    return { active: true, marked, ufSrc, armOnly: true, evalMeta }
  }

  const baseMarked =
    Array.isArray(opts.markFields) && opts.markFields.length > 0
      ? opts.markFields
      : UNFAEHIG_MARK_DEFAULT_FIELDS

  if (mode === 'display') {
    for (const key of baseMarked) {
      const keyNorm = String(key).toLowerCase()
      if (UNFAEHIG_MARK_ALLOWED_FIELDS.includes(keyNorm)) marked.add(keyNorm)
    }
    if (ufSrc.nonArm3w) {
      for (const field of UNFAEHIG_FIXED_ZERO_FIELDS) marked.add(field)
    }
  } else {
    for (const key of baseMarked) {
      marked.add(String(key).toLowerCase())
    }
  }
  if (ufSrc.armSet.length > 0) marked.add('fk')
  if (ufSrc.leg3w) marked.add('gs')

  return { active: true, marked, ufSrc, armOnly: false, evalMeta }
}

/**
 * Aktive Arm-Wappen mit ≥3 Wunden — für Mod-Bänder `LA:0`/`RA:0` unabhängig von „nur Arm“-Unfähig-UI.
 *
 * @param {Record<string, unknown> | null | undefined} snap — wie readHeroExpandSnapshot
 * @returns {ReadonlySet<'LA'|'RA'>}
 */
export function armThirdWoundSidesFromSnapshot(snap) {
  const sn = snap && typeof snap === 'object' ? snap : {}
  /** @type {Set<'LA'|'RA'>} */
  const sides = new Set()
  const defs = wappenDefsFromSnap(sn)
  for (const def of defs) {
    if (!def?.active) continue
    const zid = def.id
    if (zid !== 'schildarm' && zid !== 'schwertarm') continue
    const w = clampWound(sn.hitZones?.zones?.[zid]?.w ?? 0)
    if (w < 3) continue
    if (zid === 'schildarm') sides.add('LA')
    else sides.add('RA')
  }
  return sides
}

/**
 * Bitmaske für Suppression / Signatur von `auto-le-unfaehig`.
 * Bit 0 = LE-Schwelle, 1 = Schildarm, 2 = Schwertarm, 3–9 = kopf…beine (je Zone).
 *
 * @param {Record<string, unknown>} snap
 * @param {Record<string, unknown> | undefined} meta
 * @param {HeroAutoModCtx | undefined} ctx
 * @returns {number | null}
 */
export function computeUnfaehigTriggerMask(snap, meta, ctx) {
  const sources = computeUnfaehigSources(snap, meta, ctx)
  if (!sources.leTriggered && !sources.nonArm3w && sources.armSet.length === 0) {
    return null
  }
  let mask = 0
  if (sources.leTriggered) mask |= 1
  if (sources.armSet.includes('schildarm')) mask |= 2
  if (sources.armSet.includes('schwertarm')) mask |= 4
  for (let i = 0; i < UNFAEHIG_NON_ARM_ZONE_IDS.length; i++) {
    const zid = UNFAEHIG_NON_ARM_ZONE_IDS[i]
    const w = clampWound(snap.hitZones?.zones?.[zid]?.w ?? 0)
    if (w >= 3) mask |= 1 << (3 + i)
  }
  return mask
}

/**
 * Bündel samt direkt gekoppeltem Ableitungs-Bündel entfernen; bei
 * auto-zone-* Wundenmarker löschen; bei LE-Auto-Bundles LE heilen.
 *
 * @param {Record<string, unknown>} m — Tracker-Metadaten (mutiert)
 * @param {string} bundleId
 * @param {HeroAutoModCtx} ctx
 */
export function applyBundleRemovalCleanup(m, bundleId, ctx) {
  const bid = String(bundleId ?? '').trim()
  if (!bid) return

  const modsBefore = readHeroExMods(m)
  const hadBundle = modsBefore.some((x) => x && String(x.bundleId ?? '') === bid)
  const autoId = resolveOriginAutoId(m, bid)

  const nextMods = modsBefore.filter(
    (x) =>
      !x ||
      (String(x.bundleId ?? '') !== bid &&
        String(x.parentBundleId ?? '') !== bid)
  )
  if (nextMods.length === 0) delete m[HERO_EX_MODS]
  else m[HERO_EX_MODS] = nextMods

  const origins = { ...readBundleOriginMap(m) }
  if (origins[bid]) delete origins[bid]
  if (Object.keys(origins).length === 0) delete m[HERO_EX_BUNDLE_ORIGIN]
  else m[HERO_EX_BUNDLE_ORIGIN] = origins

  if (hadBundle && autoId && autoId.startsWith(AUTO_ZONE_PREFIX)) {
    const zoneId = autoId.slice(AUTO_ZONE_PREFIX.length)
    delete m[hzWKey(zoneId)]
    const sup = { ...readAutoSuppressed(m) }
    sup[autoId] = 0
    if (Object.keys(sup).length === 0) delete m[HERO_EX_AUTO_SUPPRESSED]
    else m[HERO_EX_AUTO_SUPPRESSED] = sup
  }

  if (hadBundle && autoId === 'auto-le-band') {
    let safe = parseSignedInt(m[HERO_EX_LAST_SAFE_LE])
    if (safe === null) safe = parseNonNegInt(m[HERO_EX_LE_MAX])
    if (safe !== null) {
      m[HERO_EX_LE] = String(safe)
    }
    const sr = m[HERO_EX_AUTO_SUPPRESSED]
    if (sr && typeof sr === 'object') {
      delete sr['auto-le-band']
      if (Object.keys(sr).length === 0) delete m[HERO_EX_AUTO_SUPPRESSED]
    }
  }

  if (hadBundle && autoId === 'auto-le-unfaehig') {
    const snapPre = snapshotFromTrackerMeta(m)
    const sources = computeUnfaehigSources(snapPre, m, ctx)
    if (sources.leTriggered) {
      let safe = parseSignedInt(m[HERO_EX_LAST_SAFE_LE])
      if (safe === null) safe = parseNonNegInt(m[HERO_EX_LE_MAX])
      if (safe !== null) {
        m[HERO_EX_LE] = String(safe)
      }
    }
    const sr = { ...readAutoSuppressed(m) }
    if (!sources.leTriggered) {
      const sig = computeUnfaehigTriggerMask(snapPre, m, ctx)
      if (sig !== null) sr['auto-le-unfaehig'] = sig
    } else {
      delete sr['auto-le-unfaehig']
    }
    if (Object.keys(sr).length === 0) delete m[HERO_EX_AUTO_SUPPRESSED]
    else m[HERO_EX_AUTO_SUPPRESSED] = sr
  }

  if (hadBundle && autoId && autoId.startsWith(AUTO_ATTR_PREFIX)) {
    const snapPre = snapshotFromTrackerMeta(m)
    const sig = computeAutoTriggerSignature(snapPre, autoId, m, ctx)
    const sr = { ...readAutoSuppressed(m) }
    if (sig !== null) sr[autoId] = sig
    else delete sr[autoId]
    if (Object.keys(sr).length === 0) delete m[HERO_EX_AUTO_SUPPRESSED]
    else m[HERO_EX_AUTO_SUPPRESSED] = sr
  }

  patchHeroExModsWithAutoBundles(m, snapshotFromTrackerMeta(m), ctx)
}

/**
 * @param {string} itemId
 * @param {string} bundleId
 */
export async function removeBundleWithAutoCleanup(itemId, bundleId) {
  const ctx = defaultHeroAutoModCtx()
  await OBR.scene.items.updateItems([itemId], (drafts) => {
    for (const d of drafts) {
      const m = d.metadata[TRACKER_ITEM_META_KEY]
      if (!m) continue
      applyBundleRemovalCleanup(m, bundleId, ctx)
    }
  })
}

/**
 * Nach manuellem Mod hinzufügen/entfernen: Auto-Bündel neu ableiten
 * (effektiver LE inkl. LE-Mods u.a.).
 *
 * @param {string} itemId
 */
export async function refreshAutoBundlesForItem(itemId) {
  const ctx = defaultHeroAutoModCtx()
  await OBR.scene.items.updateItems([itemId], (drafts) => {
    for (const d of drafts) {
      const m = d.metadata[TRACKER_ITEM_META_KEY]
      if (!m) continue
      patchHeroExModsWithAutoBundles(m, snapshotFromTrackerMeta(m), ctx)
      updateLastSafeLeIfSafe(m)
    }
  })
}

/**
 * Aktuelle Trigger-Signatur für ein Auto-Bündel (zum Abgleich mit heroExAutoSuppressed).
 *
 * @param {Record<string, unknown>} snap — wie readHeroExpandSnapshot / gather()
 * @param {string} autoBundleId z. B. auto-zone-brust, auto-le-band
 * @returns {number | null} null = Quelle inaktiv / unbekannt
 */
export function computeAutoTriggerSignature(snap, autoBundleId, metaForLe, ctxForLe) {
  const bid = String(autoBundleId ?? '')
  if (bid === AUTO_LE_MAXLOSS_BUNDLE_ID) {
    const leNum = effectiveLeForThresholds(snap, metaForLe, ctxForLe)
    const wsNum = parseSignedInt(snap.ws)
    return isBelowNegativeWsThreshold(leNum, wsNum) ? 1 : null
  }
  if (bid === AUTO_LE_BAND_BUNDLE_ID) {
    const leNum = effectiveLeForThresholds(snap, metaForLe, ctxForLe)
    const leMaxNum = parseNonNegInt(snap.leMax)
    const koNum = parseSignedInt(snap.ko)
    if (leNum === null || leMaxNum === null || leMaxNum <= 0) return null
    const band = leBand(leNum, leMaxNum, readLeThresholdFromSnapshot(snap))
    if (leAtPaMalusForBand(band) <= 0) return null
    if (leNum <= 0) {
      const depth = -leNum
      if (!(koNum != null && koNum > 0)) return 400
      if (depth > 1.5 * koNum) return 403
      if (depth > koNum) return 402
      if (depth > 0.5 * koNum) return 401
      return 400
    }
    return band
  }
  if (bid === AUTO_LE_TAW_ZFW_BUNDLE_ID) {
    let lePart = 0
    const leNum = effectiveLeForThresholds(snap, metaForLe, ctxForLe)
    const leMaxNum = parseNonNegInt(snap.leMax)
    const koNum = parseSignedInt(snap.ko)
    if (leNum !== null && leMaxNum !== null && leMaxNum > 0) {
      const band = leBand(leNum, leMaxNum, readLeThresholdFromSnapshot(snap))
      if (leAtPaMalusForBand(band) > 0) {
        if (leNum <= 0) {
          const depth = -leNum
          if (!(koNum != null && koNum > 0)) lePart = 400
          else if (depth > 1.5 * koNum) lePart = 403
          else if (depth > koNum) lePart = 402
          else if (depth > 0.5 * koNum) lePart = 401
          else lePart = 400
        } else {
          lePart = band + 1
        }
      }
    }
    let auPart = 0
    const gate = readAuAutoGate(snap, metaForLe, ctxForLe)
    if (gate.active && gate.au !== null && gate.auMax !== null) {
      const ab = auBand(gate.au, gate.auMax)
      if (ab >= 1) auPart = ab + 1
    }
    if (lePart === 0 && auPart === 0) return null
    return lePart * 10 + auPart
  }
  if (bid === AUTO_AU_BAND_BUNDLE_ID) {
    const gate = readAuAutoGate(snap, metaForLe, ctxForLe)
    if (!gate.active || gate.au === null || gate.auMax === null) return null
    const band = auBand(gate.au, gate.auMax)
    if (auAtPaIbMalusForBand(band) <= 0 && band < 3) return null
    return band
  }
  if (bid.startsWith(AUTO_ZONE_PREFIX)) {
    const zoneId = bid.slice(AUTO_ZONE_PREFIX.length)
    const zd = snap.hitZones?.zones?.[zoneId]
    const w = clampWound(zd?.w ?? 0)
    if (w <= 0) return null
    return w
  }
  if (bid === AUTO_LE_UNFAEHIG_BUNDLE_ID) {
    return computeUnfaehigTriggerMask(snap, metaForLe, ctxForLe)
  }
  if (bid === AUTO_BLUTEND_BUNDLE_ID) {
    let mask = 0
    for (let i = 0; i < BLUTEND_TORSO_ZONES.length; i++) {
      const zid = BLUTEND_TORSO_ZONES[i]
      const w = clampWound(snap.hitZones?.zones?.[zid]?.w ?? 0)
      if (w >= 3) mask |= 1 << i
    }
    return mask === 0 ? null : mask
  }
  if (bid.startsWith(AUTO_ATTR_PREFIX)) {
    const field = bid.slice(AUTO_ATTR_PREFIX.length)
    const eff = effectiveAttrForThresholds(snap, field, metaForLe, ctxForLe)
    const spec = resolveAttrThresholdSpec(field, eff)
    return spec ? spec.stage : null
  }
  return null
}

/**
 * @param {Record<string, unknown>} m — Tracker-Metadaten
 */
export function snapshotFromTrackerMeta(m) {
  const room = getRoomSettings()
  const wappenDefs = effectiveWappenForHero(m, room)
  const templateRaw = String(m?.heroExWappenTemplate ?? '')
    .trim()
    .toLowerCase()
  const showFkRaw = String(m?.[HERO_EX_SHOW_FK] ?? '').trim().toLowerCase()
  const showFkEff =
    showFkRaw === ''
      ? templateRaw !== 'vierbeiner'
      : !['0', 'false', 'off', 'no', 'nein'].includes(showFkRaw)
  return {
    le: String(m?.[HERO_EX_LE] ?? ''),
    leMax: String(m?.[HERO_EX_LE_MAX] ?? ''),
    au: String(m?.[HERO_EX_AU] ?? ''),
    auMax: String(m?.[HERO_EX_AU_MAX] ?? ''),
    showAu: String(m?.[HERO_EX_SHOW_AU] ?? ''),
    mu: String(m?.[HERO_EX_MU] ?? ''),
    kl: String(m?.[HERO_EX_KL] ?? ''),
    inn: String(m?.[HERO_EX_IN] ?? ''),
    ch: String(m?.[HERO_EX_CH] ?? ''),
    ff: String(m?.[HERO_EX_FF] ?? ''),
    ge: String(m?.[HERO_EX_GE] ?? ''),
    ko: String(m?.[HERO_EX_KO] ?? ''),
    kk: String(m?.[HERO_EX_KK] ?? ''),
    ws: String(m?.[HERO_EX_WS] ?? ''),
    gs: String(m?.[HERO_EX_GS] ?? ''),
    leThreshold: String(m?.[HERO_EX_LE_THRESHOLD] ?? ''),
    showFk: showFkEff ? '1' : '0',
    unfaehigThreshold: String(m?.[HERO_EX_UNFAEHIG_THRESHOLD] ?? ''),
    unfaehigFixedFields: String(m?.[HERO_EX_UNFAEHIG_FIXED_FIELDS] ?? ''),
    deathMode: String(m?.[HERO_DEATH_MODE] ?? ''),
    deathAtMinusOnePointFiveKo: String(
      m?.[HERO_DEATH_AT_MINUS_ONE_POINT_FIVE_KO] ?? ''
    ),
    wappenTemplate: String(m?.[HERO_EX_WAPPEN_TEMPLATE] ?? ''),
    hitZones: readHitZoneBundle(m, TRACKER_ITEM_META_KEY, wappenDefs),
    wappenDefs,
  }
}

/**
 * Nur für Tests / reine Logik: bundleId in einem Mod-Array ersetzen.
 *
 * @param {Record<string, unknown>[]} mods
 * @param {string} oldBundleId
 * @param {string} newBundleId
 */
export function relabelAutoBundleInMods(mods, oldBundleId, newBundleId) {
  const o = String(oldBundleId)
  const n = String(newBundleId)
  for (const x of mods) {
    if (x && String(x.bundleId ?? '') === o) x.bundleId = n
  }
}

/**
 * Summiert alle Auto-Malus-Deltas je Feld (negativ = Erschwernis), aus dem
 * gleichen Regelwerk wie die Auto-Bündel — für KR-Marken ohne Basis-Mutation.
 *
 * @param {Record<string, unknown>} snap — wie `readHeroExpandSnapshot` / `gather()`
 * @returns {Record<string, number>}
 */
export function aggregateHeroAutoPenaltyDeltasFromExpandSnapshot(snap) {
  /** @type {Record<string, number>} */
  const sums = {}

  const add = (field, d) => {
    if (!field || !d) return
    sums[field] = (sums[field] ?? 0) + d
  }

  const leNum = parseSignedInt(snap.le)
  const leMaxNum = parseNonNegInt(snap.leMax)
  if (leNum !== null && leMaxNum !== null && leMaxNum > 0) {
    const m = leAtPaMalusForBand(
      leBand(leNum, leMaxNum, readLeThresholdFromSnapshot(snap))
    )
    if (m > 0) {
      const d = -m
      add('at', d)
      add('pa', d)
      add('a', d)
      if (showFkFromSnapshot(snap)) add('fk', d)
    }
  }

  const auGate = readAuAutoGate(snap, undefined, undefined)
  if (auGate.active && auGate.au !== null && auGate.auMax !== null) {
    const am = auAtPaIbMalusForBand(auBand(auGate.au, auGate.auMax))
    if (am > 0) {
      const d = -am
      add('at', d)
      add('pa', d)
      add('ib', d)
    }
  }

  const baseGs = parseSignedInt(snap.gs)
  const wappenDefs = wappenDefsFromSnap(snap)
  const gsZeroPriorityActive = hasGsZeroPriorityFromSnapshot(snap)
  let gsZeroApplied = false

  for (const def of wappenDefs) {
    if (!def.active) continue
    const zd = snap.hitZones?.zones?.[def.id]
    const w = clampWound(zd?.w ?? 0)
    if (w <= 0) continue
    const stage = zoneStageFromWounds(w)
    if (stage <= 0) continue
    const isGs0Zone3w = w >= 3 && THREE_WOUND_PRIORITY_ZONE_IDS.includes(def.id)
    const deltas = autoModDeltasForWappen(def, w)
    let gsHandled = false
    for (const [field, delta] of Object.entries(deltas)) {
      let d = delta
      if (field === 'gs') {
        if (gsZeroPriorityActive) {
          if (
            !gsZeroApplied &&
            isGs0Zone3w &&
            baseGs !== null &&
            Number.isFinite(baseGs) &&
            baseGs > 0
          ) {
            d = -baseGs
            gsZeroApplied = true
          } else {
            continue
          }
        } else if (baseGs !== null && Number.isFinite(baseGs)) {
          const minDelta = -(baseGs - 1)
          d = Math.max(d, minDelta)
        }
        gsHandled = true
      }
      add(field, d)
    }
    if (
      isGs0Zone3w && !gsHandled &&
      baseGs !== null && Number.isFinite(baseGs) && baseGs > 0
    ) {
      if (!gsZeroPriorityActive || !gsZeroApplied) {
        add('gs', -baseGs)
        gsZeroApplied = true
      }
    }
  }

  return sums
}

/**
 * KR-Hilfsmarken: Felder, deren Auto-Malus sich verschärft (delta negativer).
 *
 * @param {Record<string, unknown>} beforeSnap
 * @param {Record<string, unknown>} afterSnap
 * @param {number} round
 * @returns {Record<string, number>}
 */
export function computeKrAutoPenaltyWorseningMarks(
  beforeSnap,
  afterSnap,
  round
) {
  const before = aggregateHeroAutoPenaltyDeltasFromExpandSnapshot(beforeSnap)
  const after = aggregateHeroAutoPenaltyDeltasFromExpandSnapshot(afterSnap)
  /** @type {Record<string, number>} */
  const marks = {}
  const keys = [
    'at',
    'pa',
    'a',
    'le',
    'fk',
    'gs',
    'ib',
    'ge',
    'mu',
    'kl',
    'inn',
    'ch',
    'ff',
    'kk',
    'ko',
  ]
  for (const k of keys) {
    const b = before[k] ?? 0
    const a = after[k] ?? 0
    if (a < b) marks[k] = round
  }
  return marks
}

/**
 * Flache Mod-Einträge (mit id) für `meta.heroExMods`.
 *
 * @param {Record<string, unknown>} snap
 * @param {HeroAutoModCtx} ctx
 * @returns {Record<string, unknown>[]}
 */
export function buildHeroAutoModRecords(snap, ctx, metaForLe) {
  const round = Math.max(1, Math.floor(Number(ctx.round)) || 1)
  const navN = Number(ctx.navIni)
  const addedNavIni = Number.isFinite(navN)
    ? navN
    : ctx.navIni === Number.POSITIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : ctx.navIni === Number.NEGATIVE_INFINITY
        ? Number.NEGATIVE_INFINITY
        : Number.POSITIVE_INFINITY

  /** @type {Record<string, unknown>[]} */
  const out = []

  const pushRows = (bundleId, bundleLabel, rows, opts = {}) => {
    const includeZero = Boolean(opts.includeZero)
    const accrual = opts.accrual ?? 'none'
    for (const { field, delta } of rows) {
      if (!includeZero && !delta) continue
      out.push({
        id: genModId(),
        field,
        delta,
        duration: 99,
        addedRound: round,
        addedNavIni,
        permanent: true,
        accrual,
        label: bundleLabel,
        bundleId,
      })
    }
  }

  const leNum = effectiveLeForThresholds(snap, metaForLe, ctx)
  const leMaxNum = parseNonNegInt(snap.leMax)
  const koNum = parseSignedInt(snap.ko)
  const wsNum = parseSignedInt(snap.ws)

  /** @type {string | null} */
  let leLabelKind = null
  let leBandForTaZa = -1
  let leCriticalThreshold = 5
  let leHasBandMalus = false

  if (leNum !== null && leMaxNum !== null && leMaxNum > 0) {
    const leThreshold = readLeThresholdFromSnapshot(snap)
    const band = leBand(leNum, leMaxNum, leThreshold)
    const m = leAtPaMalusForBand(band)
    if (m > 0) {
      leHasBandMalus = true
      leBandForTaZa = band
      const unfaehigFix = readUnfaehigFixedLeFromSnapshot(snap)
      const unfaehigThreshold = readUnfaehigThresholdFromSnapshot(snap)
      const criticalThreshold = unfaehigFix ?? unfaehigThreshold
      leCriticalThreshold = criticalThreshold
      const deathMode = deathModeFromSnapshot(snap)
      leLabelKind = leAutoLabelKind(leNum, koNum, deathMode, band, criticalThreshold)
      let label = ''
      if (leLabelKind === 'rip') {
        label = 'R.I.P.'
      } else if (leLabelKind === 'sterbend') {
        label = 'sterbend'
      } else if (leLabelKind === 'unfaehig') {
        label = `LE ≤ ${Math.floor(Number(criticalThreshold))}`
      } else if (leLabelKind === 'band0') {
        label = 'LE<1/2 ↓1'
      } else if (leLabelKind === 'band1') {
        label = 'LE<1/3 ↓2'
      } else if (leLabelKind === 'band2plus') {
        label = 'LE<1/4 ↓3'
      } else {
        const fallback = leKoCriticalLabel(leNum, koNum) || leAutoChipLabelDe(band, leThreshold)
        label = fallback ? `LE${fallback}` : 'LE'
      }
      const leFields = showFkFromSnapshot(snap)
        ? ['at', 'pa', 'a', 'fk']
        : ['at', 'pa', 'a']
      const rows = leFields.map((field) => ({
        field,
        delta: -m,
      }))
      pushRows(AUTO_LE_BAND_BUNDLE_ID, label, rows)

      if (leLabelKind === 'sterbend' && isBelowNegativeWsThreshold(leNum, wsNum)) {
        pushRows(
          AUTO_LE_MAXLOSS_BUNDLE_ID,
          'MAX ↓1',
          [{ field: 'leMax', delta: -1 }],
          { includeZero: true }
        )
      }
    }
  }

  let auBandForTaZa = -1
  const auGate = readAuAutoGate(snap, metaForLe, ctx)
  if (auGate.active && auGate.au !== null && auGate.auMax !== null) {
    const band = auBand(auGate.au, auGate.auMax)
    auBandForTaZa = band
    const m = auAtPaIbMalusForBand(band)
    if (m > 0 || band >= 3) {
      let label = 'AU'
      if (band >= 3) label = 'unfähig'
      else if (band === 2) label = 'AU<1/4 ↓2'
      else if (band === 1) label = 'AU<1/3 ↓1'
      const rows = [
        { field: 'at', delta: -m },
        { field: 'pa', delta: -m },
        { field: 'ib', delta: -m },
      ]
      pushRows(AUTO_AU_BAND_BUNDLE_ID, label, rows)
    }
  }

  {
    const leTaZa = leHasBandMalus ? leTalentZauberErschwernis(leBandForTaZa) : 0
    const auTaZa =
      auBandForTaZa >= 1 ? auTalentZauberErschwernis(auBandForTaZa) : 0
    const auImpossible = auBandForTaZa >= 3
    /** @type {string | null} */
    let magicLabel = null
    if (leHasBandMalus && leLabelKind === 'rip') magicLabel = 'R.I.P.'
    else if (leHasBandMalus && leLabelKind === 'sterbend') magicLabel = 'sterbend'
    else if (leHasBandMalus && leLabelKind === 'unfaehig') {
      magicLabel = `LE ≤ ${Math.floor(Number(leCriticalThreshold))}`
    } else if (auImpossible) magicLabel = 'unmöglich'
    else {
      const sum = leTaZa + auTaZa
      if (sum > 0) magicLabel = `Ta&Za ↓${sum}`
    }
    if (magicLabel) {
      pushRows(
        AUTO_LE_TAW_ZFW_BUNDLE_ID,
        magicLabel,
        [{ field: 'ib', delta: 0 }],
        { includeZero: true }
      )
    }
  }

  const ufSources = computeUnfaehigSources(snap, metaForLe, ctx)
  if (
    ufSources.leTriggered ||
    ufSources.nonArm3w ||
    ufSources.armSet.length > 0
  ) {
    const deathMode = deathModeFromSnapshot(snap)
    const leNum = effectiveLeForThresholds(snap, metaForLe, ctx)
    const koNum = parseSignedInt(snap.ko)
    const unfaehigLabel = isDeathTriggered(leNum, koNum, deathMode) ? 'R.I.P.' : 'unfähig'
    pushRows(
      AUTO_LE_UNFAEHIG_BUNDLE_ID,
      unfaehigLabel,
      [{ field: 'le', delta: 0 }],
      { includeZero: true }
    )
  }

  const baseGs = parseSignedInt(snap.gs)
  const wappenDefs = wappenDefsFromSnap(snap)
  const gsZeroPriorityActive = hasGsZeroPriorityFromSnapshot(snap)
  let gsZeroApplied = false

  for (const def of wappenDefs) {
    if (!def.active) continue
    const zd = snap.hitZones?.zones?.[def.id]
    const w = clampWound(zd?.w ?? 0)
    if (w <= 0) continue
    const stage = zoneStageFromWounds(w)
    if (stage <= 0) continue
    const bundleId = `${AUTO_ZONE_PREFIX}${def.id}`
    let label = autoZoneWoundLabel(def.id, w, def.abbr)
    const isArmUnfaehig =
      w >= 3 &&
      ((def.id === 'schildarm' && ufSources.armSet.includes('schildarm')) ||
        (def.id === 'schwertarm' && ufSources.armSet.includes('schwertarm')))
    if (isArmUnfaehig) {
      label = def.id === 'schildarm' ? 'LA unfähig' : 'RA unfähig'
    } else if (
      w >= 3 &&
      ufSources.nonArm3w &&
      def.id !== 'schildarm' &&
      def.id !== 'schwertarm'
    ) {
      const zoneAbbr = String(def.abbr ?? '').trim().toUpperCase()
      const zoneName = String(def.id ?? '').trim().toUpperCase()
      label = `${zoneAbbr || zoneName} unfähig`
    }
    /** @type {{ field: string, delta: number }[]} */
    const rows = []
    const isGs0Zone3w = w >= 3 && THREE_WOUND_PRIORITY_ZONE_IDS.includes(def.id)
    const deltas = autoModDeltasForWappen(def, w)
    let gsHandled = false
    for (const [field, delta] of Object.entries(deltas)) {
      let d = delta
      if (field === 'gs') {
        if (gsZeroPriorityActive) {
          if (
            !gsZeroApplied &&
            isGs0Zone3w &&
            baseGs !== null &&
            Number.isFinite(baseGs) &&
            baseGs > 0
          ) {
            d = -baseGs
            gsZeroApplied = true
          } else {
            continue
          }
        } else if (baseGs !== null && Number.isFinite(baseGs)) {
          const minDelta = -(baseGs - 1)
          d = Math.max(d, minDelta)
        }
        gsHandled = true
      }
      rows.push({ field, delta: d })
    }
    if (
      isGs0Zone3w && !gsHandled &&
      baseGs !== null && Number.isFinite(baseGs) && baseGs > 0
    ) {
      if (!gsZeroPriorityActive || !gsZeroApplied) {
        rows.push({ field: 'gs', delta: -baseGs })
        gsZeroApplied = true
      }
    }
    pushRows(bundleId, label, rows)
  }

  const hasBlutendTrigger = wappenDefs.some((def) => {
    if (!def.active) return false
    if (!BLUTEND_TORSO_ZONES.includes(def.id)) return false
    const w = clampWound(snap.hitZones?.zones?.[def.id]?.w ?? 0)
    return w >= 3
  })
  if (hasBlutendTrigger) {
    pushRows(
      AUTO_BLUTEND_BUNDLE_ID,
      'blutend',
      [{ field: 'le', delta: -1 }],
      { accrual: 'round' }
    )
  }

  for (const field of AUTO_ATTR_FIELD_ORDER) {
    const eff = effectiveAttrForThresholds(snap, field, metaForLe, ctx)
    const spec = resolveAttrThresholdSpec(field, eff)
    if (!spec) continue
    pushRows(
      `${AUTO_ATTR_PREFIX}${field}`,
      spec.effect,
      [{ field, delta: 0 }],
      { includeZero: true }
    )
  }

  return out
}

/**
 * Ersetzt alle `auto-*`-Bündel in den Metadaten, manuelle Mods bleiben.
 * Berücksichtigt `heroExAutoSuppressed`: solange Signatur gleich bleibt, wird
 * das entsprechende Auto-Bündel nicht erzeugt.
 *
 * @param {Record<string, unknown>} m — Tracker-Metadaten (mutiert)
 * @param {Record<string, unknown>} snap — gleicher Stand wie `next` in `applyHeroExpandFields`
 * @param {HeroAutoModCtx} ctx
 */
export function patchHeroExModsWithAutoBundles(m, snap, ctx) {
  const cur = Array.isArray(m[HERO_EX_MODS]) ? m[HERO_EX_MODS] : []
  const manual = cur.filter(
    (x) => x && !String(x.bundleId ?? '').startsWith(AUTO_MOD_BUNDLE_PREFIX)
  )
  const suppressedIn = readAutoSuppressed(m)
  const autoAll = buildHeroAutoModRecords(snap, ctx, m)

  const autoFiltered = autoAll.filter((mod) => {
    const bid = String(mod.bundleId ?? '')
    const curSig = computeAutoTriggerSignature(snap, bid, m, ctx)
    if (curSig === null) return false
    const stored = suppressedIn[bid]
    if (stored !== undefined && stored === curSig) return false
    return true
  })

  /** @type {Record<string, number>} */
  const suppressedOut = {}
  for (const [k, v] of Object.entries(suppressedIn)) {
    const curSig = computeAutoTriggerSignature(snap, k, m, ctx)
    if (curSig !== null && curSig === v) suppressedOut[k] = v
  }

  const merged = [...manual, ...autoFiltered]
  if (merged.length === 0) delete m[HERO_EX_MODS]
  else m[HERO_EX_MODS] = merged

  if (Object.keys(suppressedOut).length === 0) delete m[HERO_EX_AUTO_SUPPRESSED]
  else m[HERO_EX_AUTO_SUPPRESSED] = suppressedOut
}

