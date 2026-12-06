// "특수실": the special-mail room's 구분칸 ("53구", "57구"…), each with the 구분표 printed on the shelf. Same rules as
// the Android app (core SpecialRoom.kt). The table is written in the room's own way, unlike the 순로구분 labels:
// - '-' between two numbers is a range when the second is larger ("337-404"), else a sub number ("994-6");
// - "짝"/"홀" after a range keeps the even/odd numbers ("270-462짝");
// - '*' is a sub number ("377*1" = 377-1), "*0" and "[0]" the main number alone, "37*[9.10.24]" three of them;
// - '.' and ',' separate numbers ("153.166-190짝"); a bare number after "994-6" is another sub number of 994;
// - "~4로" is another road of the one before ("광덕3로" → "광덕4로"), "1길~6길" its 길, "원당~길~1길~3길" 원당길 and 원당1~3길;
// - a road or 동 without a number is all of it; any other name is a building or a place ("안산역"), "초지초, 중" two
//   schools, and numbers after a place are its 단지 ("그린빌 14.16" = 그린빌 14단지, 16단지).
import {Kind} from './address-core.mjs';
import {sortingAddress} from './sorting.mjs';
import {jamo, distance} from './address-memory.mjs';

export const SpecialKind = Object.freeze({ROAD: 'ROAD', PARCEL: 'PARCEL', PLACE: 'PLACE'});

const WHITESPACE = /\s+/g;
const TILDES = /[∼～〜]/g;
const STARS = /[＊∗×]/g;
const BARS = /[|│¦]/g;
const SUB_LIST = /(\d+)\s*\*\s*\[([\d.,\s]+)]/g;
const MAIN_ONLY = /(\d+)\s*\[\s*0\s*]/g;
const BRACKET = /\[([^\]]*)]/g;
const SPACED_ROAD = /([가-힣])\s+(\d+\s*(?:로|길|번길))(?![가-힣])/g;
const SPACED_FAMILY = /~\s+(\d*\s*(?:로|길))/g;
const GLUED_NUMBER = /(로|길)(\d)/g;
const SPACED_SCHOOL = /([가-힣]+)\s+([초중고])(?=\s*(?:[,.\n]|$))/g;
const SEPARATORS = /[,，.。()\n;·]+/;

const ADDRESS_PIECE = /^([가-힣][가-힣0-9]*?(?:대로|로|번길|길|동|리|가))\s*(산\s*)?(\d[\d\s*~짝홀-]*)?$/;
const PLACE_PIECE = /^([가-힣A-Za-z][가-힣A-Za-z0-9]*)\s*(.*)$/;
const FAMILY_PART = /^\d*(로|길)$/;
const SCHOOLS = new Set(['초', '중', '고']);
const NUMBER = /^(산\s*)?(\d+)\s*(?:[-~]\s*(\d+))?\s*(?:\*\s*(\d+))?\s*(짝|홀)?$/;
const FAMILY = /^~\s*(\d*)(로|길)\s*(.*)$/;
const FAMILY_RANGE = /^(\d+)(로|길)\s*~\s*(\d+)(로|길)$/;
const ROAD_BASE = /\d*(?:대로|로|번길|길)$/;
const HANGUL_ONLY = /^[가-힣]+$/;

export const squeeze = text => String(text || '').replace(WHITESPACE, '');

/**
 * The sheet is a work document: "KOREA POST" is printed faintly behind it and read as "KOREAY", "POS1"… A piece
 * with no Hangul that looks like either word is that, never a place ("남안산IC" keeps its Hangul).
 */
export const isWatermark = text => {
  const t = String(text || '').trim();
  return !!t && !/[가-힣]/.test(t) && /^[A-Za-z0-9\s.·,'-]+$/.test(t) && /KOR|ORE|REA|POS|OST/i.test(t);
};

function entry(fields) {
  return {kind: SpecialKind.PARCEL, name: '', from: null, to: null, parity: 'ALL', sub: null, complex: null, units: null, old: false, lot: null, text: '', ...fields};
}

/** Larger is narrower: a place before any address, a sub number before its main number, a number before a range. */
export function specificity(e) {
  if (e.kind === SpecialKind.PLACE) return e.complex != null ? 7 : 6;
  if (e.sub != null) return 4;
  if (e.from != null && e.from === e.to) return 3;
  return e.from != null ? 2 : 1;
}

const width = e => (e.from == null || e.to == null ? Infinity : e.to - e.from);

/** sub null: any sub number; 0: the main number alone. */
export function covers(e, main, sub) {
  if (e.from == null || e.to == null) return true;
  if (main < e.from || main > e.to) return false;
  if (e.sub != null && (e.sub === 0 ? (sub ?? 0) !== 0 : sub !== e.sub)) return false;
  return e.parity === 'ALL' || (e.parity === 'ODD' ? main % 2 === 1 : main % 2 === 0);
}

/** As shown under a 구 in 구수 편집: "광덕3로 25~69 홀수", "원곡동 377-1", "그린빌 14단지". */
export function describe(e) {
  if (e.kind === SpecialKind.PLACE) return e.name + (e.complex != null ? ` ${e.complex}단지` : '') + (e.units ? ` ${e.units[0]}~${e.units[1]}동` : '');
  if (e.from == null) return e.name;
  if (e.old) return `${e.name} ${e.from} (옛 지번)`;
  if (e.from === e.to) return `${e.name} ${e.from}${e.sub == null ? '' : e.sub === 0 ? ' (부번 없음)' : `-${e.sub}`}`;
  return `${e.name} ${e.from}~${e.to}${e.parity === 'ODD' ? ' 홀수' : e.parity === 'EVEN' ? ' 짝수' : ''}`;
}

/**
 * What the camera tends to misread on the sheet, put right: "홀" as "흘", "짝" as "작", the star as "+" or "x"
 * ("377+1"), "O" for a zero among digits, "IC" as "1C" ("남안산1C"), "~" as "-" before a road of the family ("-4로"),
 * a dash between a road and its number ("풍전로-37"), the long dashes for "-", and "동" as "통" before its numbers.
 */
export function fixReading(text) {
  return String(text || '').replace(TILDES, '~').replace(STARS, '*').replace(/[–—−‐‑]/g, '-').replace(/흘/g, '홀')
    .replace(/([가-힣])통(?=\s*,?\s*\d)/g, '$1동')
    .replace(/(\d)\s*작/g, '$1짝')
    .replace(/(\d)\s*[+xX]\s*(?=[\d[])/g, '$1*')
    .replace(/(?<=\d)[Oo]|[Oo](?=\d)/g, '0')
    .replace(/([가-힣])\s*1C(?![가-힣A-Za-z0-9])/g, '$1IC')
    .replace(/(^|[,\s])-\s*(\d*\s*(?:로|길))(?![가-힣])/g, '$1~$2')
    .replace(/([가-힣])\s*-\s*(\d)/g, '$1 $2');
}

/** The table cut into pieces, with the room's marks written out first. */
function pieces(text) {
  let t = fixReading(text).replace(BARS, ',');
  // "1002,(838, 839, 842, 845)": the lots that were before a rebuilding, now one with the lot before them.
  t = t.replace(/(\d)\s*,?\s*\(\s*(\d[\d\s,.]*)\)/g, (_, last, list) => `${last},` + list.split(/[\s,.]+/).filter(Boolean).map(n => `§${n}`).join(','));
  // "743[0](엔즈타워)": the building on the lot before.
  t = t.replace(/([\d\]])\s*\(\s*([가-힣A-Za-z][^()]*?)\s*\)/g, (_, last, name) => `${last},@${name.replace(/\s+/g, '')}`);
  t = t.replace(SUB_LIST, (_, main, list) => list.split(/[.,\s]+/).filter(Boolean).map(n => `${main}*${n}`).join(','));
  t = t.replace(MAIN_ONLY, (_, main) => `${main}*0`);
  t = t.replace(BRACKET, (_, inner) => `,${inner},`);
  t = t.replace(SPACED_FAMILY, (_, road) => `~${road.replace(/ /g, '')}`);
  t = t.replace(SPACED_ROAD, (_, head, road) => head + road.replace(/ /g, ''));
  t = t.replace(GLUED_NUMBER, '$1 $2');
  // "그린빌14.16": a name and its numbers, unless the numbers make a road ("초지1로") or a 동 or 가.
  t = t.replace(/([가-힣])(\d+)(?![\d]|\s*(?:로|길|번길|동|가)(?![가-힣]))/g, '$1 $2');
  t = t.replace(SPACED_SCHOOL, '$1$2');
  return t.split(SEPARATORS);
}

/** "25-69홀", "377*1", "994-6", "13": one number or range of `name`. */
function readNumber(text, kind, name, written) {
  const m = NUMBER.exec(text.trim());
  if (!m) return null;
  const main = +m[2];
  const second = m[3] != null ? +m[3] : null;
  const star = m[4] != null ? +m[4] : null;
  const parity = m[5] === '짝' ? 'EVEN' : m[5] === '홀' ? 'ODD' : 'ALL';
  if (second != null && second > main) {
    if (star != null) return null;
    return entry({kind, name, from: main, to: second, parity, text: written});
  }
  if (second != null && star != null) return null;
  return entry({kind, name, from: main, to: main, sub: second ?? star, text: written});
}

/** One 구's table read into entries; `problems` are the pieces that could not be read. */
export function parse(text) {
  const entries = [], problems = [];
  // The name the next bare number belongs to, and the road or 동 before any place (for "743[0]" under a 단지).
  let lastName = '', lastKind = SpecialKind.PARCEL, addressName = '', addressKind = SpecialKind.PARCEL;
  let lastMain = null, lastWasSub = false, school = '';
  const address = (name, kind) => {
    lastName = name; lastKind = kind; addressName = name; addressKind = kind; lastMain = null; lastWasSub = false;
  };
  const add = e => {
    entries.push(e);
    lastMain = e.from;
    lastWasSub = e.sub != null && e.sub !== 0;
  };
  const number = (rest, kind, name, piece) => {
    const e = readNumber(rest, kind, name, piece);
    if (e) add(e); else problems.push(piece);
  };

  for (const raw of pieces(text)) {
    const piece = raw.trim().replace(WHITESPACE, ' ');
    if (!piece || piece === '~' || isWatermark(piece)) continue;
    // A lot from before the rebuilding ("§838"): kept as written, the address data no longer has it.
    const old = /^§(\d+)$/.exec(piece);
    if (old) {
      if (!addressName || addressKind !== SpecialKind.PARCEL) { problems.push(piece.slice(1)); continue; }
      entries.push(entry({kind: SpecialKind.PARCEL, name: addressName, from: +old[1], to: +old[1], old: true, text: piece.slice(1)}));
      continue;
    }
    // A building named after its lot: a place, real when its lot is.
    if (piece.startsWith("@") && piece.length > 1) {
      const name = piece.slice(1), last = entries.at(-1);
      const lot = last && last.kind !== SpecialKind.PLACE && last.from != null ? {kind: last.kind, name: last.name, number: last.from} : null;
      entries.push(entry({kind: SpecialKind.PLACE, name, lot, text: name}));
      continue;
    }
    // "~4로 32-74짝", "~길": another road of the one before.
    const family = FAMILY.exec(piece);
    if (family) {
      const base = addressName.replace(ROAD_BASE, '');
      if (addressKind !== SpecialKind.ROAD || !base) { problems.push(piece); continue; }
      address(base + family[1] + family[2], SpecialKind.ROAD);
      if (!family[3]) entries.push(entry({kind: SpecialKind.ROAD, name: lastName, text: piece}));
      else number(family[3], SpecialKind.ROAD, lastName, piece);
      continue;
    }
    // "1길~6길" after 신촌로: 신촌1길 … 신촌6길.
    const range = FAMILY_RANGE.exec(piece);
    if (range) {
      const base = addressName.replace(ROAD_BASE, '');
      const from = +range[1], to = +range[3];
      if (addressKind !== SpecialKind.ROAD || !base || to < from || to - from > 50) problems.push(piece);
      else for (let n = from; n <= to; n++) entries.push(entry({kind: SpecialKind.ROAD, name: base + n + range[4], text: piece}));
      continue;
    }
    // "원당~길~1길~3길": 원당길, 원당1길 … 원당3길.
    if (piece.includes('~')) {
      const parts = piece.split('~').map(s => s.trim());
      const base = parts[0], rest = parts.slice(1);
      if (HANGUL_ONLY.test(base) && rest.every(p => FAMILY_PART.test(p))) {
        for (let i = 0; i < rest.length;) {
          const here = rest[i], next = rest[i + 1];
          const a = parseInt(here.slice(0, -1), 10), b = next != null ? parseInt(next.slice(0, -1), 10) : NaN;
          if (!Number.isNaN(a) && !Number.isNaN(b) && b > a && next.at(-1) === here.at(-1)) {
            for (let n = a; n <= b; n++) entries.push(entry({kind: SpecialKind.ROAD, name: base + n + here.at(-1), text: piece}));
            i += 2;
          } else {
            entries.push(entry({kind: SpecialKind.ROAD, name: base + here, text: piece}));
            i++;
          }
        }
        address(base + rest.at(-1), SpecialKind.ROAD);
        continue;
      }
    }
    // "초지초, 중": the next school of the same name.
    if (SCHOOLS.has(piece) && school) {
      entries.push(entry({kind: SpecialKind.PLACE, name: school + piece, text: piece}));
      continue;
    }
    // "그린빌 16단지 1601~1615동": the 단지 and the 동 numbers its letters carry; "그린빌 16단지": the 단지.
    const complexUnits = /^([가-힣A-Za-z][가-힣A-Za-z0-9]*?)\s*(\d+)\s*단지(?:\s*(\d+)\s*[~-]\s*(\d+)\s*동)?$/.exec(piece);
    if (complexUnits) {
      const units = complexUnits[3] != null ? [+complexUnits[3], +complexUnits[4]] : null;
      entries.push(entry({kind: SpecialKind.PLACE, name: complexUnits[1], complex: +complexUnits[2], units, text: piece}));
      lastName = complexUnits[1]; lastKind = SpecialKind.PLACE; school = '';
      continue;
    }
    // "1601~1615동" after a 단지: the 동 numbers of that 단지.
    const unitRange = /^(\d+)\s*[~-]\s*(\d+)\s*동$/.exec(piece), lastEntry = entries.at(-1);
    if (unitRange && lastEntry?.kind === SpecialKind.PLACE && lastEntry.complex != null) {
      lastEntry.units = [+unitRange[1], +unitRange[2]];
      continue;
    }
    const addressMatch = ADDRESS_PIECE.exec(piece);
    if (addressMatch) {
      const name = squeeze(addressMatch[1]);
      const kind = /(?:로|길)$/.test(name) ? SpecialKind.ROAD : SpecialKind.PARCEL;
      address(name, kind);
      const rest = addressMatch[3] || '';
      if (!rest && !addressMatch[2]) entries.push(entry({kind, name, text: piece}));
      else number(rest, kind, name, piece);
      continue;
    }
    // A bare number: a 단지 of the place before, else a number of the road or 동 before.
    if (/^\d/.test(piece)) {
      const complex = /^\d+$/.test(piece) ? +piece : null;
      if (lastKind === SpecialKind.PLACE && complex != null && complex < 100) {
        entries.push(entry({kind: SpecialKind.PLACE, name: lastName, complex, text: piece}));
        continue;
      }
      if (!addressName) { problems.push(piece); continue; }
      lastName = addressName;
      lastKind = addressKind;
      if (lastWasSub && lastMain != null && complex != null && complex < lastMain) {
        entries.push(entry({kind: addressKind, name: addressName, from: lastMain, to: lastMain, sub: complex, text: piece}));
        continue;
      }
      number(piece, addressKind, addressName, piece);
      continue;
    }
    const place = PLACE_PIECE.exec(piece);
    if (!place) { problems.push(piece); continue; }
    const head = place[1], rest = place[2].trim();
    // "우정길 8=9": a mark the sheet does not use is shown to be fixed, not kept as a building name.
    if (/[^\p{L}\p{N}\s]/u.test(rest)) { problems.push(piece); continue; }
    const complex = /^\d+$/.test(rest) ? +rest : null;
    const name = complex != null || !rest ? head : squeeze(head + rest);
    entries.push(entry({kind: SpecialKind.PLACE, name, complex, text: piece}));
    lastName = name;
    lastKind = SpecialKind.PLACE;
    school = name.length > 1 && '초중고'.includes(name.at(-1)) ? name.slice(0, -1) : '';
  }
  const seen = new Set();
  const unique = entries.filter(e => {
    const key = JSON.stringify(e);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {entries: unique, problems};
}

/** The region's building names as nameKey has them, once per data. */
function placeKeys(data) {
  data.specialPlaceKeys ??= [...new Set((data.names || []).map(nameKey).filter(k => k.length >= 2))];
  return data.specialPlaceKeys;
}

/**
 * Whether an entry is a real address of the region's data (local-address.mjs parseLocal): 'ok', 'missing', or
 * 'unchecked' when it cannot be told (no data; a place no building of the data is named after). A road or 동 must be
 * there and, with numbers, have a building or lot among them; a one-letter "place" is a stray mark, never a name.
 * `kept`: entries (as describe writes them) the user keeps although the data does not have them (a road since renamed).
 */
export function checkEntry(e, data, kept = null) {
  if (kept?.has?.(describe(e)) || kept?.has?.(e.name)) return 'ok';
  if (e.kind === SpecialKind.PLACE) {
    if (e.name.length < 2) return 'missing';
    if (e.lot && data && checkEntry(entry({kind: e.lot.kind, name: e.lot.name, from: e.lot.number, to: e.lot.number}), data) === 'ok') return 'ok';
    if (data && placeForms(e).some(form => placeKeys(data).some(k => k.includes(form)))) return 'ok';
    return 'unchecked';
  }
  if (e.old) return 'ok';
  if (!data) return 'unchecked';
  const numbers = (e.kind === SpecialKind.ROAD ? data.roadNumbers : data.parcelNumbers)?.get(e.name);
  if (!numbers) return 'missing';
  if (e.from == null) return 'ok';
  for (const n of numbers) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(n);
    if (m && covers(e, +m[1], m[2] != null ? +m[2] : null)) return 'ok';
  }
  return 'missing';
}

/** One 구's table checked against the region's data: what is not read, not there, and could not be checked. */
export function check(text, data, kept = null) {
  const {entries, problems} = parse(text);
  const missing = [], unchecked = [];
  for (const e of entries) {
    const state = checkEntry(e, data, kept);
    if (state === 'missing') missing.push(describe(e));
    else if (state === 'unchecked' && e.kind === SpecialKind.PLACE) unchecked.push(describe(e));
  }
  return {problems, missing: [...new Set(missing)], unchecked: [...new Set(unchecked)]};
}

/**
 * A misread road or 동 name put right by the region's data: a name the data does not have becomes the one name of the
 * data that looks most like it (one letter part apart, two for long names; the digits in it the same) and has the
 * numbers written after it. Returns {text, fixes: [[read, put right]]}.
 */
export function correctTable(text, data) {
  if (!data) return {text, fixes: []};
  const digits = s => s.replace(/\D/g, '');
  data.specialNames ??= [
    ...[...data.roadNumbers.keys()].map(name => ({name, kind: SpecialKind.ROAD})),
    ...[...data.parcelNumbers.keys()].filter(name => !name.includes(' ')).map(name => ({name, kind: SpecialKind.PARCEL})),
  ].map(n => ({...n, jamo: jamo(n.name), digits: digits(n.name)}));
  let out = String(text || '');
  const fixes = [];
  for (const e of parse(out).entries) {
    if (e.kind === SpecialKind.PLACE || e.old || checkEntry(e, data) !== 'missing') continue;
    // Only a name written out in the text ("~4로" names a road that is not).
    const written = new RegExp([...e.name].map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'));
    if (!written.test(out) || fixes.some(([read]) => read === e.name)) continue;
    const typed = jamo(e.name), limit = typed.length >= 6 ? 2 : 1;
    const hits = data.specialNames.filter(n => n.kind === e.kind && n.digits === digits(e.name))
      .map(n => ({...n, d: distance(n.jamo, typed, limit)}))
      .filter(n => n.d <= limit && checkEntry({...e, name: n.name}, data) === 'ok');
    const best = Math.min(...hits.map(h => h.d)), nearest = hits.filter(h => h.d === best);
    if (nearest.length !== 1) continue;
    out = out.replace(written, nearest[0].name);
    fixes.push([e.name, nearest[0].name]);
  }
  return {text: out, fixes};
}

/** Whether two entries can take the same address (same name, kind and narrowness; numbers, sides and subs meeting). */
function overlap(a, b) {
  if (a.kind !== b.kind || a.name !== b.name || specificity(a) !== specificity(b) || width(a) !== width(b)) return false;
  if (a.kind === SpecialKind.PLACE) return a.complex === b.complex && JSON.stringify(a.units) === JSON.stringify(b.units);
  if (a.from == null || b.from == null) return true;
  const from = Math.max(a.from, b.from), to = Math.min(a.to, b.to);
  if (from > to) return false;
  if (a.sub != null && b.sub != null && a.sub !== b.sub) return false;
  for (let n = from; n <= to; n++) if (covers({...a, sub: null}, n, null) && covers({...b, sub: null}, n, null)) return true;
  return false;
}

/** Addresses written in two 구 alike, so neither is chosen over the other: ["초지동 723-2: 57구, 61구"]. */
export function overlapsOf(tables, data = null, kept = null) {
  const all = Object.entries(tables || {}).flatMap(([number, text]) =>
    parse(text).entries.filter(e => checkEntry(e, data, kept) !== 'missing').map(e => ({number: +number, e})));
  const out = new Map();
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (a.number === b.number || !overlap(a.e, b.e)) continue;
    const key = describe(a.e.from != null && b.e.from != null && width(b.e) < width(a.e) ? b.e : a.e);
    out.set(key, new Set([...(out.get(key) || []), a.number, b.number]));
  }
  return [...out].map(([key, numbers]) => `${key}: ${[...numbers].sort((x, y) => x - y).map(n => `${n}구`).join(', ')}`);
}

/** Tables (by 구 number, as written) with something readable. */
export const configured = tables => Object.values(tables || {}).some(text => parse(text).entries.length > 0);

export function matches(e, address) {
  const kind = address.kind === Kind.ROAD ? SpecialKind.ROAD : SpecialKind.PARCEL;
  if (e.kind !== kind || e.name !== address.name || address.mountain) return false;
  return covers(e, address.main, address.sub);
}

/** A name as compared: no spaces, brackets, dots or company marks ("(주)대우 테크노피아" → "대우테크노피아"). */
export const nameKey = text => String(text || '').replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\(재\)|재단법인|\(사\)|사단법인/g, '')
  .replace(/[\s()[\]{}<>.,·'"`~!@#$%^&*_=+|\\/:;?-]/g, '');

/** The ways a place is written on mail: "초지초" also as 초지초등학교, "초지고" as 초지고등학교. */
function placeForms(e) {
  const forms = [nameKey(e.name)];
  const last = e.name.at(-1), stem = nameKey(e.name.slice(0, -1));
  if (last === '초') forms.push(`${stem}초등학교`);
  if (last === '중') forms.push(`${stem}중학교`);
  if (last === '고') forms.push(`${stem}고등학교`);
  return forms.filter(Boolean);
}

/**
 * Whether `name` is in `text` (both as nameKey has them): exactly, or for names of four letters or more with one
 * letter part misread (two from seven letters), as the camera reads "트리풀렉스" for 트리플렉스. Returns 'exact', 'near'
 * or ''.
 */
export function nameIn(name, text) {
  if (!name || !text) return '';
  if (text.includes(name)) return 'exact';
  const letters = [...name];
  if (letters.length < 4) return '';
  const want = jamo(name), limit = letters.length >= 7 ? 2 : 1, parts = [...text].map(c => jamo(c));
  for (let len = letters.length - 1; len <= letters.length + 1; len++) {
    for (let i = 0; i + len <= parts.length; i++) {
      if (distance(parts.slice(i, i + len).join(''), want, limit) <= limit) return 'near';
    }
  }
  return '';
}

/** A place named in the building's name or on the mail: 'exact', 'near' or ''. A 단지 must be named with it. */
export function namedIn(e, texts) {
  const complex = e.complex != null ? `${e.complex}단지` : null;
  let found = '';
  for (const text of texts) {
    if (complex && !text.includes(complex)) continue;
    for (const form of placeForms(e)) {
      const how = nameIn(form, text);
      if (how === 'exact') return 'exact';
      if (how) found = 'near';
    }
  }
  return found;
}

/**
 * The lines of the mail that are the recipient's: a sender's part (after "보내는 사람", "발신"…, up to three lines, or
 * up to "받는 사람") is left out, so a place in the sender's address does not choose the 구.
 */
export function recipientLines(text) {
  const out = [];
  let sender = 0;
  for (const line of String(text || '').split(/\n+/).map(l => l.trim()).filter(Boolean)) {
    if (/받는|수신|수취|\bTo\b/i.test(line)) { sender = 0; out.push(line.replace(/^.*?(받는\s*(?:분|사람|곳)?|수신(?:인|처)?|수취인|\bTo\b)\s*[:：]?/i, '').trim()); continue; }
    if (/보내는|발신|발송|\bFrom\b/i.test(line)) { sender = 3; continue; }
    if (sender > 0) { sender--; continue; }
    out.push(line);
  }
  return out;
}

/** Addresses written in the lines (each line's first road address and 지번), as the sorting rules read them. */
function addressesIn(lines) {
  const out = [];
  for (const line of lines) for (const kind of [Kind.ROAD, Kind.PARCEL]) {
    const form = sortingAddress(line, kind);
    if (form) out.push(form);
  }
  return out;
}

/**
 * Apartment 동 numbers on the mail: "1601동 1101호", "1601동", or "초지동 1601-1101" where the 지번 does not exist (a
 * 동-호 written as if it were one: 1601동 1101호).
 */
export function unitsIn(lines, forms, data = null) {
  const units = new Set();
  for (const line of lines) {
    for (const m of line.matchAll(/(?<![\d가-힣])(\d{3,4})\s*동(?![가-힣])/g)) units.add(+m[1]);
  }
  for (const f of forms) {
    if (f.kind !== Kind.PARCEL || f.sub == null || f.main < 100 || f.sub < 101) continue;
    const lots = data?.parcelNumbers?.get(f.name);
    const real = lots ? lots.has(String(f.main)) || lots.has(`${f.main}-${f.sub}`) : f.main < 1000;
    if (!real) units.add(f.main);
  }
  return [...units];
}

/** "초지동 1601" read off a form, for telling why no 구 was found. */
const formText = f => `${f.name} ${f.main}${f.sub != null ? `-${f.sub}` : ''}`;

/**
 * The 구 for a letter, from everything read on it: `input` = {roads, parcels (address texts in either form: the
 * converted ones and those read straight off the mail), texts (what was read or typed; only the recipient's lines
 * count), buildingName}. `learned` ({text, cell}: written like a table row) are the user's own corrections and come
 * before any table; `kept` the table entries kept although the region's data does not have them.
 * Returns {cell, by, others: [{cell, by}]} (by: the entry that chose it) or {state: 'notConfigured' | 'notMine',
 * reason} (reason: what was read that no table has, "초지동 1601: 번지 없음").
 */
export function judge(tables, input = {}, {data = null, kept = null, learned = []} = {}) {
  const parsed = Object.entries(tables || {})
    .map(([number, text]) => [+number, parse(text).entries.filter(e => checkEntry(e, data, kept) !== 'missing')]);
  if (!parsed.some(([, entries]) => entries.length) && !learned.length) return {state: 'notConfigured'};
  const lines = (input.texts || []).flatMap(recipientLines);
  const seen = new Set();
  const forms = [
    ...(input.roads || []).map(r => sortingAddress(r, Kind.ROAD)),
    ...(input.parcels || []).map(p => sortingAddress(p, Kind.PARCEL)),
    ...addressesIn(lines),
  ].filter(f => f && !seen.has(JSON.stringify(f)) && seen.add(JSON.stringify(f)));
  const named = [input.buildingName, ...lines].map(nameKey).filter(Boolean);
  const units = unitsIn(lines, forms, data);
  const hits = [];
  const consider = (number, e, score) => hits.push({number, e, score});
  const weigh = (number, e, bonus) => {
    if (e.kind !== SpecialKind.PLACE) {
      if (forms.some(form => matches(e, form))) consider(number, e, specificity(e) + bonus);
      return;
    }
    const how = namedIn(e, named);
    if (how) consider(number, e, specificity(e) + bonus - (how === 'near' ? 0.5 : 0));
    else if (e.units && units.some(u => u >= e.units[0] && u <= e.units[1])) consider(number, e, 7 + bonus);
  };
  for (const l of learned) for (const e of parse(l.text).entries) weigh(+l.cell, e, 10);
  for (const [number, entries] of parsed) for (const e of entries) weigh(number, e, 0);
  // "초지동 1601-1101" with no name: the 단지 whose 동 numbers start with 16 ("그린빌 16" = 1601동…), when one table
  // place has that 단지 number.
  if (!hits.length && units.length) {
    const complexes = new Set(units.filter(u => u >= 1000).map(u => Math.floor(u / 100)));
    const byComplex = parsed.flatMap(([number, entries]) => entries
      .filter(e => e.kind === SpecialKind.PLACE && e.complex != null && complexes.has(e.complex) && !e.units).map(e => ({number, e})));
    const names = new Set(byComplex.map(h => `${h.e.name}|${h.e.complex}`));
    if (names.size === 1) for (const h of byComplex) consider(h.number, h.e, 6.5);
  }
  if (!hits.length) {
    // Why not: a road or 동 the tables have, but not this number; or one no table has.
    const all = parsed.flatMap(([, entries]) => entries);
    const reason = forms.map(f => {
      const kind = f.kind === Kind.ROAD ? SpecialKind.ROAD : SpecialKind.PARCEL;
      return all.some(e => e.kind === kind && e.name === f.name) ? `${formText(f)}: 표에 없는 번호` : `${f.name}: 표에 없음`;
    })[0] || '';
    return {state: 'notMine', reason};
  }
  // The narrowest entry of each 구, then the 구 in that order.
  const best = new Map();
  for (const h of hits) {
    const b = best.get(h.number);
    if (!b || h.score > b.score || (h.score === b.score && width(h.e) < width(b.e))) best.set(h.number, h);
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score || width(a.e) - width(b.e) || a.number - b.number);
  return {cell: ranked[0].number, by: describe(ranked[0].e), others: ranked.slice(1).map(h => ({cell: h.number, by: describe(h.e)}))};
}

/**
 * The 구 for the converted address, given in both forms; `buildingName` is the server's name of the building and
 * `source` what was read off the mail's recipient, for the places and 단지 on the tables.
 * With the region's `data`, only entries that are real addresses there count (checkEntry).
 * Returns {cell} or {state: 'notConfigured' | 'notMine'}.
 */
export function locate(tables, road, parcel, buildingName = '', source = '', data = null, kept = null) {
  const verdict = judge(tables, {roads: [road].filter(Boolean), parcels: [parcel].filter(Boolean), texts: [source], buildingName}, {data, kept});
  return verdict.cell != null ? {cell: verdict.cell} : {state: verdict.state};
}

/**
 * Where the tables have an address or name (구수 편집's search): rows {cell, by} of the entries that take the query, as
 * an address ("초지2로 42", "초지동 736") or a name or part of one ("그린빌", "테크노").
 */
export function search(tables, query, data = null, kept = null) {
  const q = String(query || '').trim();
  if (!q) return [];
  const rows = [];
  const forms = [sortingAddress(q, Kind.ROAD), sortingAddress(q, Kind.PARCEL)].filter(Boolean);
  const key = nameKey(q);
  for (const [number, text] of Object.entries(tables || {})) {
    for (const e of parse(text).entries) {
      const hit = forms.length ? e.kind !== SpecialKind.PLACE && forms.some(f => matches(e, f))
        : nameKey(describe(e)).includes(key);
      if (hit) rows.push({cell: +number, by: describe(e), missing: checkEntry(e, data, kept) === 'missing'});
    }
  }
  return rows;
}

// ---- A photo of the 구분표 read into its 구 ----

/** "53", or the number read together with the row beside it ("60 원포공원 1로71", "60|원포공원"), never "743[0]". */
const MARKER = /^(\d{1,3})(?:\s*[,|│¦]?\s*([가-힣].*))?$/;
const BLOCK_START = /^[가-힣]+(?:동|리|가)[,\s]*\d/;
const FOOTER = /\d{4}-\d{2}-\d{2}|@/;

/** The table's ruled lines read as "|": gone from the ends, a separator inside. */
export const cleanLine = text => String(text || '').trim().replace(/^[|│¦\s]+|[|│¦\s]+$/g, '').replace(/[|│¦]+/g, ', ');

const centerY = line => (line.top + line.bottom) / 2;

/** Lines at the same height joined left to right (the 구분표 has several names on one printed row). */
function rowsOf(lines, close = false) {
  const rows = [];
  for (const line of [...lines].sort((a, b) => centerY(a) - centerY(b))) {
    const row = rows.at(-1);
    const height = Math.max(1, line.bottom - line.top);
    if (row && Math.abs(centerY(row[0]) - centerY(line)) < height / 2) row.push(line);
    else rows.push([line]);
  }
  // `close`: pieces nearly touching are one piece the reader split ("원포공원" "1로71"), the others separate names.
  const join = row => [...row].sort((a, b) => a.left - b.left).reduce((text, l, i, all) => {
    if (!i) return l.text.trim();
    const gap = l.left - all[i - 1].right, height = Math.max(1, l.bottom - l.top);
    return text + (close && gap < height * 0.9 ? ' ' : ', ') + l.text.trim();
  }, '');
  return rows.map(row => [centerY(row[0]), join(row)]);
}

/**
 * The OCR lines of a 구분표 photo ({text, left, top, right, bottom}) to {구 number: table text}. The 구 numbers stand
 * in the left column, each the leftmost thing at its height (the sheet may be photographed a little crooked). The
 * rows of a 구 start with a 동 and its numbers ("초지동 674-722"); as many starts as numbers pair up in order, else
 * each block goes to the number nearest its middle.
 */
export function readTable(lines, imageWidth) {
  const tolerance = Math.max(8, imageWidth / 40);
  const cleaned = lines.map(l => ({...l, text: cleanLine(l.text).split(/,\s*/).filter(part => !isWatermark(part)).join(', ')}))
    .filter(l => l.text);
  const leftmost = line => !cleaned.some(other => other !== line && other.left < line.left &&
    other.bottom > centerY(line) && other.top < centerY(line) && !FOOTER.test(other.text));
  const markers = cleaned.map(line => [line, MARKER.exec(line.text)])
    .filter(([line, m]) => m && leftmost(line))
    .sort((a, b) => centerY(a[0]) - centerY(b[0]));
  if (!markers.length) return {};
  const columnLeft = Math.min(...markers.map(([line]) => line.left));
  const markerLines = new Set(markers.map(([line]) => line));
  const content = [
    ...cleaned.filter(l => !markerLines.has(l) && l.left > columnLeft - tolerance && !FOOTER.test(l.text)),
    ...markers.filter(([, m]) => m[2]).map(([line, m]) => ({...line, text: m[2], left: line.left + 1})),
  ];
  const numbers = markers.map(([, m]) => +m[1]);
  const centers = markers.map(([line]) => centerY(line));
  const result = new Map(numbers.map(n => [n, []]));
  const rows = rowsOf(content);
  if (!rows.length) return Object.fromEntries(numbers.map(n => [n, '']));
  let starts = rows.map((row, i) => i).filter(i => BLOCK_START.test(rows[i][1]) && (i === 0 || !BLOCK_START.test(rows[i - 1][1])));
  if (starts[0] !== 0) starts = [0, ...starts];
  starts.forEach((start, k) => {
    const end = starts[k + 1] ?? rows.length;
    let target;
    if (starts.length === numbers.length) target = numbers[k];
    else {
      const middle = (rows[start][0] + rows[end - 1][0]) / 2;
      let near = 0;
      centers.forEach((c, i) => { if (Math.abs(c - middle) < Math.abs(centers[near] - middle)) near = i; });
      target = numbers[near];
    }
    for (let i = start; i < end; i++) result.get(target).push(rows[i][1]);
  });
  const tables = Object.fromEntries([...result].map(([n, list]) => [n, list.join('\n')]));
  // The numbers top to bottom (the keys sort themselves), so a misread one stands out where it was read.
  Object.defineProperty(tables, 'order', {value: numbers});
  return tables;
}

/** The OCR lines of one 구's cell joined into its table text: rows top to bottom, each left to right. */
export function rowsText(lines) {
  const cleaned = lines.map(l => ({...l, text: cleanLine(l.text).split(/,\s*/).filter(part => !isWatermark(part)).join(', ')}))
    .filter(l => l.text);
  return rowsOf(cleaned, true).map(([, text]) => text).join('\n');
}
