import {
  COMPLETE, Kind, candidate as makeCandidate, extract, extractCandidate, extractDetails, parseParts, identity,
  restoreStructuredText, parseRegion, regionName, withDefaultRegion, candidatesFromBlocks, candidatesFromSpatialBlocks,
  automaticCandidate, assembleElements, rowsFromBoxes, CandidateTracker, AutoConversionPolicy, isSameAddressFamily,
  LABEL_LETTER, looksEnglish, englishSourceText, readInEnglish, bothForms,
} from './address-core.mjs';
import {AddressConverter, SOURCE_LABEL, isRoadless} from './address-convert.mjs';
import {AddressMemory, numberedWords} from './address-memory.mjs';
import {AddressNotes, noteKey} from './address-notes.mjs';
import {parseLocal, lookupLocal, gunzipText, correctNames, rememberDistrict, autoDistrict, mergeLocal, localEntries, replaceLocalFiles} from './local-address.mjs';
import {parseRackLabel, describe as describeEntry, describeApartment, apartmentAddresses, apartmentCells, assignApartment, apartmentUnits, spreadUnits, placeApartment, locate, overlaps, piece, filledCount, exportText, importText, configured, cellCount, PRIORITY, cellSignal, staleCell} from './sorting.mjs';
import {check as checkSpecial, judge as judgeSpecial, search as searchSpecial, readTable as readSpecialTable, rowsText as specialRows, fixReading as fixSpecialReading, correctTable as correctSpecialTable, overlapsOf as specialOverlaps} from './special-room.mjs';
import {grayOf, inkOf, glareOf, glareShare, mergeSheets, cleanPixels, findTable, cellsOf, inCell, boxOf, lineY, lineX} from './special-sheet.mjs';
import {visibleRecent, addRecent} from './recent-address.mjs';
import {regionLine} from './region-label.mjs';

const $ = id => document.getElementById(id);
// Shown in settings; bump together with the service-worker cache version when deploying changes.
const APP_VERSION = '3.2.3';
// "업데이트 내역" of this version (the notes, written like the Android release notes); blank shows nothing.
const WHATS_NEW = `
### 새 기능
- EMS 등 국제우편의 영문 주소 인식 (영문 원문은 결과 위에 작게, 결과는 도로명과 지번을 함께 표시)
- 주소 메모: 주소칸 옆 연필을 눌러 그 주소에 메모를 남기면(예: 어쩌리 166 → 어쩌로 60-1 앞 밭) 같은 주소가 다시 나올 때 보여 줌

### 순로구분
- 칸 카드와 인식 후보를 카메라 바로 밑에 표시, 다음 송장을 확인하는 동안에도 카드가 사라지지 않음
- 같은 칸이 이어지면 칸 번호가 두 번 깜빡임, 다음 송장을 못 읽으면 이전 칸이 흐려짐
- 주소를 못 찾으면 칸 자리에 "주소 없음"
- 순로구분을 켜면 연속 인식도 켜짐
- 직접 입력하거나 최근 기록에서 고른 주소가 이전 송장의 동으로 칸이 정해지던 문제 수정
- 구분대 편집: 칸이 많아도 손가락 크기 유지(옆으로 넘김), 칸을 누르면 입력칸으로 이동, 크기를 바꾸면 먼저 물어봄
- 휴대폰을 가로로 돌리면 카메라와 결과를 나란히 표시

### 고친 점
- 송장의 받는분·받는곳·수취인·발송인 같은 칸 이름 글자가 주소 앞에 붙어 인식되던 문제 수정
- "동아아파트", "호반…"처럼 동·호로 시작하는 건물명, 띄어 쓴 가길·나길·안길, "별수동 1가", "12번지 3호", "서울시" 같은 줄임말을 못 읽던 문제 수정
- 주소 윗줄의 이름이 도로명에 붙거나 시·군·구로 끝나는 이름을 지역으로 읽던 문제 수정
- 한 번 잘못 읽힌 후보가 계속 남던 문제 수정
- 영문 주소: Officetel·Hotel, 층수, 성씨 Park, 목록에 없는 번길, 철자가 같은 다른 도로를 잘못 읽던 문제 수정
- 아이폰에서 주소창을 누르면 화면이 어긋나거나 확대되던 문제 수정, 오래된 아이폰(iOS 16.4 미만)은 안내 표시
- 지역 자료를 받다 끊기면 오프라인 변환이 멈추던 문제, 한 시의 두 구에 같은 도로·번호가 있으면 다른 구로 답하던 문제 수정
- 사전을 받는 동안 실시간 인식이 멈추던 문제 수정
- 앱 정보의 출처 페이지를 연 뒤 오프라인 시작 화면이 바뀌던 문제, 배포 직후 느린 인터넷에서 앱이 안 뜰 수 있던 문제, 베타와 본 사이트가 서로 오프라인 파일을 지우던 문제 수정
- 수정 기억·최근 기록 지우기, 아파트 지우기 전에 먼저 물어봄
- 설정 머리줄이 스크롤해도 남고 뒤로 버튼이 왼쪽에, 오프라인 모드 화면을 다른 설정과 같은 모양으로
- 용어 정리(최근 기록, 지우기, 연속 인식, 화면 버튼)와 긴 안내 문구 줄임
`;
$('appVersion').textContent = APP_VERSION; $('webVersion').textContent = APP_VERSION;
const photo = $('photo'), ctx = photo.getContext('2d', {willReadFrequently: true});
let stream = null, hasPhoto = false, busy = false, job = 0, paddle = null, paddleReject = null, tess = null, cacheBusy = false;

// ---- device-local settings ----
const KEYS = {region: 'roadname-region', localities: 'roadname-localities', vworld: 'roadname-vworld-key', vworldDefault: 'roadname-vworld-default',
  kakao: 'roadname-kakao-key', map: 'roadname-map', engine: 'roadname-engine', continuous: 'roadname-continuous', offline: 'roadname-offline',
  developer: 'roadname-developer', hidden: 'roadname-hidden-buttons', alertVibrationOff: 'roadname-alert-vibration-off',
  alertSoundOff: 'roadname-alert-sound-off', memory: 'roadname-memory', notes: 'roadname-notes', memoryOff: 'roadname-memory-off', dictionaryChecked: 'roadname-dictionary-checked', installHint: 'roadname-install-hint-closed',
  seenVersion: 'roadname-seen-version', sorting: 'roadname-sorting', special: 'roadname-special', local: 'roadname-local', recent: 'roadname-recent-districts',
  offlineMode: 'roadname-offline-mode', recentLimit: 'roadname-recent-limit', recentMidnight: 'roadname-recent-midnight',
  recentAddresses: 'roadname-recent-addresses', recentOpen: 'roadname-recent-open', recentLines: 'roadname-recent-lines'};
const store = {
  get(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } },
  set(key, value) { try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch {} },
};
const flag = key => store.get(key) === '1';
const notes = new AddressNotes(store.get(KEYS.notes)); // "주소 메모", below
// "오프라인 모드": no address server is asked, only the region's own data (taking that data still works).
const online = () => navigator.onLine && !flag(KEYS.offlineMode);
const continuousScan = () => flag(KEYS.continuous);
const developerMode = () => flag(KEYS.developer);
function currentRegion() {
  let localities = [];
  try { localities = JSON.parse(store.get(KEYS.localities) || '[]'); } catch {}
  return {...parseRegion(store.get(KEYS.region)), localities};
}

// A personal VWorld key overrides the default key published in the Jebichan Note remote config.
const converter = new AddressConverter({isOnline: online, getKeys: () => ({vworld: store.get(KEYS.vworld) || store.get(KEYS.vworldDefault), kakao: store.get(KEYS.kakao)})});
const REMOTE_CONFIG = 'https://raw.githubusercontent.com/greatrima/JebichanNote/main/remote-config/config.json';
let defaultKeyLoad = null;
function loadDefaultKey() {
  if (!online()) return Promise.resolve();
  defaultKeyLoad ??= fetch(REMOTE_CONFIG, {cache: 'no-store', signal: AbortSignal.timeout(8000)}).then(r => (r.ok ? r.json() : null))
    .then(config => { const key = String(config?.api?.VWORLD_API_KEY || '').trim(); if (/^[0-9A-Za-z-]{16,}$/.test(key)) store.set(KEYS.vworldDefault, key); })
    .catch(() => {}).finally(() => { defaultKeyLoad = null; });
  return defaultKeyLoad;
}

// ---- dictionary worker (Android dictionary + correction engine) ----
let dictionaryWorker = null, dictionarySeq = 0, dictionaryTree = null, dictionaryVersion = '';
const dictionaryPending = new Map();
function dictionaryCall(type, payload = {}) {
  if (!dictionaryWorker) {
    try { dictionaryWorker = new Worker('./dictionary-worker.mjs', {type: 'module'}); } catch { return Promise.reject(new Error('사전을 사용할 수 없습니다.')); }
    dictionaryWorker.onmessage = ({data}) => { const p = dictionaryPending.get(data.id); if (!p) return; dictionaryPending.delete(data.id); data.error ? p.reject(new Error(data.error)) : p.resolve(data.result); };
    dictionaryWorker.onerror = () => { for (const p of dictionaryPending.values()) p.reject(new Error('사전을 불러오지 못했습니다.')); dictionaryPending.clear(); dictionaryWorker?.terminate(); dictionaryWorker = null; };
  }
  return new Promise((resolve, reject) => { const id = ++dictionarySeq; dictionaryPending.set(id, {resolve, reject}); dictionaryWorker.postMessage({id, type, ...payload}); });
}
async function loadDictionary() {
  const {version, tree} = await dictionaryCall('init');
  dictionaryTree = tree; dictionaryVersion = version; $('dictionaryVersion').textContent = version;
  return tree;
}
// Not before the dictionary is in: the camera's frames never wait for it (a slow first download stalled live reading).
const dictionaryCandidates = (blocks, raw, region) => (dictionaryVersion ? dictionaryCall('candidates', {blocks, raw, region}).catch(() => []) : Promise.resolve([]));
const withinDistrict = (actual, selected) => actual === selected || actual.startsWith(`${selected} `);
function districtsOf(province) {
  const keys = Object.keys(dictionaryTree?.provinces?.[province] || {});
  return [...new Set(keys.flatMap(k => [k.split(' ')[0], k]))].sort((a, b) => a.localeCompare(b, 'ko'));
}
function localitiesOf(province, district) {
  const names = new Set();
  for (const [key, list] of Object.entries(dictionaryTree?.provinces?.[province] || {})) if (withinDistrict(key, district)) for (const n of list) names.add(n);
  return [...names].sort((a, b) => a.localeCompare(b, 'ko'));
}
function fillOptions(select, first, values, value) {
  select.replaceChildren(new Option(first, ''), ...values.map(v => new Option(v, v)));
  select.value = values.includes(value) ? value : '';
}
const ko = (x, y) => x.localeCompare(y, 'ko');
const splitDistrict = d => { const i = d.indexOf(' '); return i < 0 ? [d, ''] : [d.slice(0, i), d.slice(i + 1)]; };
const districtKeys = province => Object.keys(dictionaryTree?.provinces?.[province] || {});
async function loadRegions() {
  try {
    if (!dictionaryTree) await loadDictionary();
    const region = currentRegion(), [city, gu] = splitDistrict(region.district);
    fillOptions($('regionProvince'), '전체', Object.keys(dictionaryTree.provinces).sort(ko), region.province);
    renderCities(city, gu, region.localities);
    $('regionProvince').disabled = false; $('regionMessage').textContent = '';
  } catch { $('regionProvince').disabled = true; $('regionMessage').textContent = '지역 목록을 불러오지 못했습니다. 다시 열어주세요.'; }
}
function renderCities(city = '', gu = '', localities = []) {
  const province = $('regionProvince').value;
  $('regionCityLabel').textContent = /시$/.test(province) ? '구·군' : '시·군';
  fillOptions($('regionCity'), '전체', province ? [...new Set(districtKeys(province).map(k => splitDistrict(k)[0]))].sort(ko) : [], city);
  $('regionCity').disabled = !province;
  renderGus(gu, localities);
}
function renderGus(gu = '', localities = []) {
  const province = $('regionProvince').value, city = $('regionCity').value;
  const gus = city ? [...new Set(districtKeys(province).filter(k => k.startsWith(`${city} `)).map(k => splitDistrict(k)[1]))].sort(ko) : [];
  fillOptions($('regionGu'), '전체', gus, gu);
  $('regionGuGroup').hidden = !gus.length;
  renderLocalities(localities);
}
function selectedDistrict() { const city = $('regionCity').value, gu = $('regionGu').value; return city ? (gu ? `${city} ${gu}` : city) : ''; }
function renderLocalities(selected = []) {
  const province = $('regionProvince').value, district = selectedDistrict();
  const names = district ? localitiesOf(province, district) : [];
  $('regionLocality').replaceChildren(...names.map(n => { const o = new Option(n, n); o.selected = selected.includes(n); return o; }));
  $('regionLocalityGroup').hidden = !names.length;
}
let regionFollow = null;
function saveRegion() {
  // The local data follows the region (only once it was taken), after the picking has settled: 시 → 구 → 동 in a row
  // takes one region's data, not each step's.
  clearTimeout(regionFollow);
  regionFollow = setTimeout(() => { if (localMeta()) void downloadLocalData(true); }, 1200);
  const province = $('regionProvince').value, district = province ? selectedDistrict() : '';
  const localities = district ? [...$('regionLocality').selectedOptions].map(o => o.value) : [];
  store.set(KEYS.region, province ? `${province}|${district}` : '');
  store.set(KEYS.localities, localities.length ? JSON.stringify(localities) : '');
  showRegion(); tracker.clear(); autoPolicy.reset();
}
/**
 * The header's region line ("전남광주 우정시 통상면"); without room the 시·도 is left out. While sorting it names the
 * rack in use instead ("통상구: 내 구역") and opens the saved racks.
 */
function showRegion() {
  if (specialOn()) {
    const title = `${Object.keys(specialState().tables).length}개 구`;
    $('regionName').textContent = title;
    $('regionButton').setAttribute('aria-label', `구수 편집, ${title}`);
    if ($('regionValue')) settingsValues();
    return;
  }
  const sorting = sortingState();
  if (sorting.enabled) {
    const rack = sorting.racks.find(r => r.id === sorting.active) || sorting.racks[0], title = rack ? rackTitle(rack) : '구분대 설정';
    $('regionName').textContent = title;
    $('regionButton').setAttribute('aria-label', `구분대 ${title}, 구분대 목록`);
    if ($('regionValue')) settingsValues();
    return;
  }
  const region = currentRegion(), name = $('regionName'), line = regionLine(region);
  name.textContent = line || '지역 설정 하기';
  $('regionButton').setAttribute('aria-label', line ? `지역 ${regionName(region)}, 지역 설정` : '지역 설정 하기');
  const room = name.closest('.titles').clientWidth;
  if (line && ($('regionButton').scrollWidth > room || name.scrollWidth > name.clientWidth)) name.textContent = regionLine(region, true);
  if ($('regionValue')) settingsValues();
}
new ResizeObserver(() => showRegion()).observe(document.querySelector('.toolbar .titles'));

// ---- address state (Android MainActivity flow) ----
const WAITING_RESULT = '기준 주소를 인식하거나 입력해주세요';
let localData = null;
let displayed = [], selected = null, requestSeq = 0, awaitingNetwork = false, converting = false, mapAddress = null, lastOcr = null, editing = false, candidateTouch = false, latestRaw = [];
const apiAlternatives = new Map();
const tracker = new CandidateTracker(), autoPolicy = new AutoConversionPolicy();
const uniqueCandidates = list => { const seen = new Set(); return list.filter(c => { const k = identity(c); if (seen.has(k)) return false; seen.add(k); return true; }); };

function setInput(text) { $('addressInput').value = text; $('copyAddress').disabled = !text.trim(); showEnglishSource(text); showNote(); }
function setStatus(text) { $('statusText').textContent = text || ''; }
function showDetails(details) { $('detailText').hidden = !details; $('detailText').textContent = details ? `상세주소·건물: ${details}` : ''; }
function setMapAddress(address) { mapAddress = address; $('mapButton').disabled = !address; $('copyResult').disabled = !address; }
function setConverted(text, tone = '') {
  // 47: while the next letter is checked the cell card stays, dimmed, instead of folding away and jumping back.
  if (tone === 'checking') { $('sortingCard').classList.add('checking'); tone = ''; }
  else if (tone !== 'success' && shownResult) { shownResult = null; showSorting(); showNote(); }
  const view = $('convertedText'), name = tone === 'success' ? parseParts(text)?.name : null, start = name ? text.indexOf(name) : -1;
  view.className = `converted-text${tone ? ` ${tone}` : ''}`;
  if (start < 0) { view.textContent = text; return; }
  // What is read on the street large ("달선로 50"), the 시·도/시·군·구 before it small; the text is still the whole address.
  const region = document.createElement('span'), main = document.createElement('span');
  region.className = 'converted-region'; region.textContent = text.slice(0, start);
  main.className = 'converted-name'; main.textContent = text.slice(start);
  view.replaceChildren(region, main);
}
/** "도로명 …" and "지번 …" on two lines for an address read in English, the words small. */
function showBothForms(road, parcel) {
  $('convertedText').replaceChildren(...bothForms(road, parcel).map(([label, address]) => {
    const line = document.createElement('span'); line.className = 'both-form';
    line.append(Object.assign(document.createElement('small'), {textContent: `${label} `}), address);
    return line;
  }));
}
function resetResult() { setMapAddress(null); setConverted(WAITING_RESULT); }
function setConverting(value) { converting = value; $('convertButton').disabled = value || busy || cacheBusy; }
const offlineStatus = () => '오프라인 · 주소 인식과 후보 선택은 사용할 수 있습니다.';

function clearAddressState() {
  requestSeq++; setConverting(false); selected = null; awaitingNetwork = false; lastOcr = null; editing = false; latestRaw = []; apiAlternatives.clear();
  tracker.clear(); autoPolicy.reset(); diag.reset();
  setInput(''); showDetails(''); resetResult(); setStatus(online() ? '' : offlineStatus()); renderCandidates([]);
}

function candidateView(c, isSelected) {
  if (isSelected) return {title: '선택됨', text: c.text, sub: c.alternativeTarget ? `→ ${c.alternativeTarget}` : c.details};
  if (c.manualOnly && c.alternativeTarget) return {title: '유사 주소 · 직접 선택', text: c.text, sub: `→ ${c.alternativeTarget}`};
  if (c.manualOnly) return {title: `${c.reviewReason || '사전 후보'} · 직접 선택`, text: c.text, sub: c.hint || c.details};
  if (c.completeness !== COMPLETE) return {title: '번호 인식 중', text: c.text, sub: ''};
  return {title: '', text: c.text, sub: c.details};
}
function renderCandidates(list) {
  if (candidateTouch) return;
  displayed = list.slice(0, 3);
  const box = $('candidateList'), selectedKey = selected ? identity(selected) : '';
  box.replaceChildren();
  for (const c of displayed) {
    const isSelected = identity(c) === selectedKey, view = candidateView(c, isSelected);
    const button = document.createElement('button');
    button.type = 'button'; button.className = `candidate${isSelected ? ' selected' : ''}${c.manualOnly ? ' manual' : ''}`;
    if (view.title) { const t = document.createElement('small'); t.textContent = view.title; button.append(t); }
    const main = document.createElement('span'); main.textContent = view.text; button.append(main);
    if (view.sub) { const s = document.createElement('small'); s.className = 'sub'; s.textContent = view.sub; button.append(s); }
    button.onclick = () => { candidateTouch = false; $('addressInput').blur(); acceptCandidate(c); };
    box.append(button);
  }
  $('candidatePanel').hidden = !displayed.length;
}

const liveCamera = () => !!stream && !hasPhoto;
function acceptCandidate(c, {manual = true, source = lastOcr?.text || ''} = {}) {
  editing = false;
  if (c.completeness !== COMPLETE) {
    // Keep a partial observation editable and keep reading the number; never invent it.
    requestSeq++; setConverting(false); selected = null; awaitingNetwork = false; autoPolicy.reset(); tracker.unfreeze(true);
    setInput(c.text); showDetails(''); resetResult(); setConverted('번호를 인식하는 중입니다');
    setStatus('부분 인식 후보입니다. 건물번호 또는 번지를 더 맞추거나 입력해 주세요.');
    if (!liveCamera()) { const input = $('addressInput'); input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    return;
  }
  const chosen = c.manualOnly ? apiAlternatives.get(identity(c)) : null;
  const alternatives = displayed.slice();
  autoPolicy.onSelected(performance.now(), manual ? latestRaw : []);
  tracker.freeze(c, alternatives);
  selected = c;
  if (!continuousScan()) stopScanning();
  setInput(c.text + (c.details ? ` ${c.details}` : '')); showDetails(c.details);
  renderCandidates(uniqueCandidates([c, ...alternatives]));
  if (chosen) { requestSeq++; setConverting(false); sortingSource = source; showSuccess(chosen); void learnConfirmed(chosen, true); }
  else void convertAddress(c.text, manual, source);
}

function submitManualAddress() {
  const raw = $('addressInput').value, found = extractCandidate(raw);
  if (!found) {
    // 특수실: a name alone ("남안산IC") is enough to find the 구.
    if (specialOn()) { directKey = undefined; showSpecialDirect(); if (shownSpecial?.cell) { setStatus(''); return; } }
    setStatus('도로명·지명과 건물번호·번지를 함께 입력해 주세요.'); return;
  }
  const text = withDefaultRegion(found, currentRegion()).text;
  acceptCandidate({...found, text, details: extractDetails(raw, found.text)}, {source: raw});
}

/** confirmed: typed, corrected or chosen by the user, so a found address may be remembered. */
async function convertAddress(raw, confirmed = false, source = lastOcr?.text || '') {
  const parsed = extract(raw) ?? raw.trim();
  // Without a number, a building name of the region's own data still finds the address ("한빛아파트 104동").
  const byName = !parsed || parseParts(parsed)?.number == null ? lookupLocal(localData, raw) : null;
  if (!byName && (!parsed || parseParts(parsed)?.number == null)) { setStatus('도로명·지명과 건물번호·번지를 함께 입력해 주세요.'); return; }
  const id = ++requestSeq;
  awaitingNetwork = false; setMapAddress(null); setConverting(true);
  setConverted('확인 중…', sortingOn() && shownResult ? 'checking' : ''); setStatus('');
  diag.begin(parsed);
  // The region's own data first (offline too); the servers for anything it cannot tell.
  const local = byName || lookupLocal(localData, parsed);
  if (!local && !store.get(KEYS.vworld) && !store.get(KEYS.vworldDefault) && !store.get(KEYS.kakao)) await loadDefaultKey();
  const result = local ? {type: 'success', result: local} : await converter.convert(parsed);
  if (id !== requestSeq) return;
  setConverting(false);
  switch (result.type) {
    case 'success':
      countOutcome(true); sortingSource = source; showSuccess(result.result);
      if (confirmed) void learnConfirmed(result.result, true);
      else { unconfirmed = result.result; showAppliedCorrection(result.result); }
      break;
    case 'apiKeyMissing': showError('주소 변환용 API 키가 없습니다. 설정에서 등록해 주세요.'); break;
    case 'notFound': countOutcome(false); showError('일치하는 주소 없음'); break;
    case 'noExactMatch': {
      countOutcome(false); showError('일치하는 주소 없음');
      apiAlternatives.clear();
      const similar = result.suggestions.map(r => {
        const c = makeCandidate(r.recognizedAddress, r.recognizedKind, {confidence: 0, manualOnly: true, alternativeTarget: r.convertedAddress || NO_ROAD});
        apiAlternatives.set(identity(c), r);
        return c;
      });
      tracker.freeze(selected || makeCandidate(parsed, Kind.UNKNOWN), similar);
      renderCandidates(uniqueCandidates([...(selected ? [selected] : []), ...similar]));
      break;
    }
    case 'offline': signal(false); showLocalResult(true); break;
    default: signal(false); showLocalResult(!online(), `서버 연결 실패 (${result.message})`);
  }
}

const NO_ROAD = '도로명 없음';
function showSuccess(r) {
  // While sorting, the address under the cell is in the form the rack's cells are written in.
  const roadless = isRoadless(r);
  const rack = sortingState().enabled && !specialOn() ? activeRack() : null, shown = roadless ? r.recognizedAddress : specialOn() ? roadForm(r) : rack ? preferredForm(r, rack) : r.convertedAddress;
  awaitingNetwork = false; setMapAddress(shown); diag.finish('완료', r.convertedAddress || NO_ROAD);
  setConverted(shown, 'success');
  // A lot with no road name (a field, a mountain lot): its 지번 as usual, "도로명 없음" small under it.
  if (roadless) $('convertedText').append(Object.assign(document.createElement('small'), {className: 'no-road', textContent: NO_ROAD}));
  else if (englishRead && (readInEnglish(englishPlace, r.recognizedAddress) || readInEnglish(englishPlace, r.convertedAddress))) showBothForms(roadForm(r), parcelForm(r));
  setStatus(`${SOURCE_LABEL[r.source]}에서 확인된 주소입니다.`);
  shownResult = r; cellSeenAt = null; specialOverride = null; showNote();
  noteDistrict(r);
  saveRecent(addRecent(recentAll(), r, recentLimit(), flag(KEYS.recentMidnight)));
  showRecent();
  const changed = showSorting(true);
  signal(true, changed && sortingState().changeSound);
}
function showError(message) {
  awaitingNetwork = false; setMapAddress(null); diag.finish('검색 실패', message);
  const notFound = message === '일치하는 주소 없음';
  setConverted(notFound ? message : '변환할 수 없습니다', 'failure');
  setStatus(notFound || sortingOn() ? '' : message);
  // 특수실: an address no server knows ("초지동 1601-1101", a 동-호) may still name its 구 as read.
  if (specialOn() && !shownResult) {
    shownSpecial = null; directKey = undefined; showSpecialDirect();
    if (shownSpecial?.cell || shownSpecial?.reason) { signal(!!shownSpecial.cell); return; }
  }
  if (sortingOn()) showNoAddress();
  signal(false);
}

// ---- setting "내 수정 기억": names and corrections the user confirmed by hand, on this device only ----
const memory = new AddressMemory(store.get(KEYS.memory));
const memoryOn = () => !flag(KEYS.memoryOff);
let appliedCorrections = [], unconfirmed = null;
/** Remembers the confirmed address's name; `corrected` also learns the word the camera read for it. */
async function learnConfirmed(r, corrected) {
  unconfirmed = null;
  if (!memoryOn()) return;
  const parts = parseParts(r.recognizedAddress);
  if (!parts) return;
  memory.rememberName(parts.name);
  const source = lastOcr?.text || '', words = corrected && parts.number != null ? numberedWords(source) : [];
  if (words.length) {
    // Without the dictionary nothing is learned: a real name must never become a misreading.
    const real = await dictionaryCall('names', {names: words}).catch(() => null);
    if (real) memory.learnFromSource(source, parts.name, parts.number, word => real[words.indexOf(word)] !== false);
  }
  store.set(KEYS.memory, memory.serialize());
}
/** Tells that the shown address came from a remembered correction. */
function showAppliedCorrection(r) {
  const name = parseParts(r.recognizedAddress)?.name, applied = appliedCorrections.find(a => a.corrected === name);
  if (applied) setStatus(`내 수정 적용 · ${applied.misread} → ${applied.corrected}`);
}
/** Using a result that was converted by itself (copy, map) confirms it. */
function confirmUse() { if (unconfirmed) void learnConfirmed(unconfirmed, false); }
/** Remembered names first; the order is otherwise kept. */
function preferRemembered(list) {
  if (!memoryOn() || memory.isEmpty) return list;
  const weight = c => memory.weight(parseParts(c.text)?.name || '');
  return list.map((c, i) => [c, i]).sort((x, y) => weight(y[0]) - weight(x[0]) || x[1] - y[1]).map(x => x[0]);
}

// ---- conversion signal: a short tone and one vibration when converted, two vibrations and no tone when not ----
// iPhone Safari cannot vibrate, and plays sound only after a touch and with the ringer switch on.
let audio = null;
function unlockAudio() {
  try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') void audio.resume(); } catch {}
}
addEventListener('pointerdown', unlockAudio, {passive: true});
function signal(ok, cellChanged = false) {
  if (navigator.vibrate && !flag(KEYS.alertVibrationOff)) { try { navigator.vibrate(ok ? 40 : [70, 90, 70]); } catch {} }
  // A failure is told by vibration alone; where the phone cannot vibrate (iPhone) a low tone takes its place.
  if (flag(KEYS.alertSoundOff) || (!ok && navigator.vibrate)) return;
  try {
    unlockAudio();
    if (audio?.state !== 'running') return;
    const tone = audio.createOscillator(), gain = audio.createGain(), now = audio.currentTime, length = ok ? 0.12 : 0.28;
    tone.frequency.value = ok ? 1320 : 330;
    gain.gain.setValueAtTime(0.0001, now); gain.gain.exponentialRampToValueAtTime(0.25, now + 0.01); gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    tone.connect(gain).connect(audio.destination); tone.start(now); tone.stop(now + length + 0.01);
    if (ok && cellChanged) {
      // "칸 바뀌면 다른 소리": a second beep right after the first.
      const again = audio.createOscillator(), level = audio.createGain(), at = now + length + 0.06;
      again.frequency.value = 1760;
      level.gain.setValueAtTime(0.0001, at); level.gain.exponentialRampToValueAtTime(0.25, at + 0.01); level.gain.exponentialRampToValueAtTime(0.0001, at + length);
      again.connect(level).connect(audio.destination); again.start(at); again.stop(at + length + 0.01);
    }
  } catch {}
}
// Anonymous count of lookups that converted or found nothing: only the fixed path is sent, never the address.
// The counter keeps one per visitor and path, so one of each per opening is enough.
const counted = {ok: false, fail: false};
function countOutcome(ok) {
  const key = ok ? 'ok' : 'fail';
  if (counted[key] || !window.goatcounter?.count) return;
  counted[key] = true;
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  try { window.goatcounter.count({path: `${standalone ? '/app' : '/web'}/${key}`, title: ok ? '변환 성공' : '변환 실패', event: true}); } catch {}
}
/** OCR/candidate selection is valid local work, not proof of a real address. */
function showLocalResult(offline, message = '') {
  awaitingNetwork = true; setMapAddress(null); diag.finish(offline ? '오프라인 · 변환 대기' : '검색 오류', offline ? '오프라인' : message);
  setConverted('주소 인식 완료 · 변환 대기');
  setStatus(offline ? '오프라인 · 인터넷이 되면 ‘주소 변환’을 눌러 주세요.' : `${message} · ‘주소 변환’으로 다시 시도하세요.`);
}

/** "받는분" printed vertically glues its letters to the address lines; needs the loaded dictionary to tell real names. */
async function labelFree(texts) {
  if (!dictionaryVersion || !texts.some(text => LABEL_LETTER.test(text))) return texts;
  return dictionaryCall('clean', {texts}).catch(() => texts);
}
// EMS: the last address read in English, and its road (or place) and number without spaces ("우정공원로12").
let englishRead = null, englishPlace = '';
/** A small line with the English as written while `address` is what it was read as; hidden otherwise. */
function showEnglishSource(address) {
  const shown = !!englishRead && readInEnglish(englishPlace, address);
  $('englishSource').hidden = !shown;
  if (shown) $('englishSource').textContent = englishSourceText(englishRead);
}
/** An address written in English, read as the Korean one of the chosen district by the dictionary worker; null otherwise. */
async function englishFrom(text, region) {
  if (!dictionaryVersion || !region.district || !looksEnglish(text)) return null;
  const read = await dictionaryCall('english', {text, region: {province: region.province, district: region.district}}).catch(() => null);
  if (!read) return null;
  englishRead = read;
  englishPlace = read.korean.slice(region.district.length).trim().split(' ').slice(0, 2).join('');
  return read.korean;
}
async function candidatesFromResult(result, region) {
  const lines = result.lines?.length ? result.lines : null;
  const english = await englishFrom(lines ? lines.map(line => line.text).join('\n') : result.text || '', region);
  if (english) {
    diag.trace = [];
    appliedCorrections = [];
    return {raw: candidatesFromBlocks([english], region), blocks: [english]};
  }
  const texts = await labelFree(lines ? lines.map(line => line.text) : [result.text]);
  diag.trace = [];
  appliedCorrections = [];
  // Road and 동 names misread by the camera are put right by the region's own data first.
  const remembered = raw => { const text = correctNames(localData, raw); if (!memoryOn()) return text; const r = memory.apply(text); appliedCorrections.push(...r.applied); return r.text; };
  if (!lines) { const text = remembered(texts[0]); return {raw: candidatesFromBlocks([text], region), blocks: [text]}; }
  const blocks = assembleElements(rowsFromBoxes(lines.map((line, i) => ({...line, text: remembered(texts[i])}))), developerMode() ? diag.trace : null);
  return {raw: candidatesFromSpatialBlocks(blocks, region), blocks: blocks.map(b => b.text)};
}

/** Photo / selection recognition: one frame, same gates as the first live frame. */
async function handleOcr(result) {
  lastOcr = result;
  const region = currentRegion();
  const {raw, blocks} = await candidatesFromResult(result, region);
  if (lastOcr !== result) return;
  latestRaw = raw;
  diag.observe(result, raw);
  const dictionary = preferRemembered(await dictionaryCandidates(blocks, raw, region));
  if (lastOcr !== result) return;
  requestSeq++; setConverting(false); selected = null; awaitingNetwork = false; apiAlternatives.clear(); tracker.clear(); autoPolicy.reset();
  renderCandidates(uniqueCandidates([...raw, ...dictionary]).slice(0, 5));
  const automatic = automaticCandidate(raw);
  specialOverride = null;
  if (automatic) { showSpecialDirect(); acceptCandidate(automatic, {manual: false}); return; }
  showDetails(''); resetResult();
  showSpecialDirect();
  if ([...raw, ...dictionary].some(c => c.completeness === COMPLETE)) { setInput(''); setStatus('인식한 주소를 선택해 주세요.'); }
  else if (raw.length || dictionary.length) { setInput(''); setStatus('부분 인식 후보입니다. 번호가 보이도록 영역을 조절하거나 후보를 눌러 입력해 주세요.'); }
  else {
    setInput(restoreStructuredText(result.text).trim());
    setStatus(result.text.trim() ? '선택한 영역에서 주소를 찾지 못했습니다. 고친 뒤 ‘주소 변환’을 눌러주세요.' : '글자를 찾지 못했습니다. 주소를 더 크게 촬영해주세요.');
  }
}

// ---- live scanning (Android: automatic frames, tracker, auto-conversion gate, continuous mode) ----
let scanning = false, scanTimer = null, scanGeneration = 0, liveReady = false;
function updateScanUi() {
  const live = liveCamera();
  $('pauseButton').hidden = !(live && continuousScan());
  $('pauseButton').textContent = scanning ? '일시정지' : '재개';
  const guide = $('liveGuide');
  guide.classList.toggle('scanning', live && scanning);
  guide.dataset.state = !live ? '' : !scanning ? (selected ? '' : '일시정지') : liveReady ? '' : '준비 중';
  updateRunLabel();
}
function startScanning() {
  if (!liveCamera() || cacheBusy) return;
  scanning = true; scanGeneration++; editing = false; updateScanUi(); scheduleFrame(0);
}
function stopScanning() { scanning = false; scanGeneration++; clearTimeout(scanTimer); autoPolicy.pause(); updateScanUi(); }
function scheduleFrame(delay) { clearTimeout(scanTimer); const gen = scanGeneration; scanTimer = setTimeout(() => { if (gen === scanGeneration) void liveFrame(gen); }, delay); }
async function liveFrame(gen) {
  if (!scanning || gen !== scanGeneration) return;
  if (!liveCamera() || busy || cacheBusy || document.hidden || editing) { scheduleFrame(600); return; }
  const canvas = guideCanvas();
  if (!canvas) { scheduleFrame(300); return; }
  const started = performance.now();
  diag.area = `실시간 ${$('video').videoWidth}×${$('video').videoHeight} · 네모칸 ${canvas.width}×${canvas.height}`;
  diag.showCrop(canvas);
  let result = null;
  try { result = await paddleRecognize(canvas, data => { if (!liveReady && gen === scanGeneration) $('liveGuide').dataset.state = data.text; }); }
  catch (e) { diag.ocrStage = `OCR 오류: ${e.message}`; }
  finally { canvas.width = 1; canvas.height = 1; }
  if (gen !== scanGeneration || !scanning) return;
  if (!liveReady) { liveReady = true; updateScanUi(); }
  const took = performance.now() - started;
  try { if (result) await onLiveResult(result, performance.now(), gen); }
  catch (e) { diag.ocrStage = `처리 오류: ${e.message}`; }
  // The next frame after a pause that grows with the phone's reading time (a 2 s read rests 1.2 s), never shorter
  // than 150 ms: a slow phone is not kept at full load.
  if (gen === scanGeneration && scanning) scheduleFrame(Math.min(2000, Math.max(150, 350 - took, took * 0.6)));
}
async function onLiveResult(result, now, gen) {
  if (editing || $('addressInput') === document.activeElement) return;
  const region = currentRegion();
  const {raw, blocks} = await candidatesFromResult(result, region);
  if (gen !== scanGeneration || editing) return;
  lastOcr = result; latestRaw = raw;
  diag.observe(result, raw);
  if (specialOn()) specialFrame(raw);
  if (continuousScan()) fadeUnseenCell(raw, now);
  if (!continuousScan() && selected) return;
  const automatic = autoPolicy.update(raw, selected, now);
  if (automatic) {
    tracker.unfreeze(true); acceptCandidate(automatic, {manual: false});
    // Android keeps the frame's dictionary alternatives selectable next to the automatic choice.
    const accepted = selected, dictionary = preferRemembered(await dictionaryCandidates(blocks, raw, region));
    if (selected !== accepted || apiAlternatives.size || !raw.some(c => !c.manualOnly && isSameAddressFamily(c, accepted))) return;
    const alternatives = uniqueCandidates([...displayed, ...raw, ...dictionary]);
    tracker.freeze(accepted, alternatives); renderCandidates(uniqueCandidates([accepted, ...alternatives]));
    return;
  }
  if (selected) return;
  const dictionary = raw.length ? await dictionaryCandidates(blocks, raw, region) : [];
  if (gen !== scanGeneration || !scanning || selected) return;
  renderCandidates(tracker.update(uniqueCandidates([...raw, ...dictionary]).slice(0, 5), now));
  if (displayed.length && !$('addressInput').value) setStatus(displayed.some(c => c.completeness === COMPLETE) ? '인식한 주소를 선택해 주세요.' : '');
}

function openMap() {
  if (!mapAddress) return;
  const query = encodeURIComponent(mapAddress), kakao = store.get(KEYS.map) === 'kakao';
  const app = kakao ? `kakaomap://search?q=${query}` : `nmap://search?query=${query}&appname=${encodeURIComponent(location.origin)}`;
  const web = kakao ? `https://map.kakao.com/link/search/${query}` : `https://map.naver.com/p/search/${query}`;
  let left = false;
  const hide = () => { if (document.hidden) left = true; };
  document.addEventListener('visibilitychange', hide);
  location.href = app;
  setTimeout(() => {
    document.removeEventListener('visibilitychange', hide);
    if (left) return;
    // App not installed: offer the web map with a real tap (timers cannot open windows on iOS).
    const link = document.createElement('a'); link.href = web; link.target = '_blank'; link.rel = 'noopener'; link.textContent = '웹 지도로 열기';
    $('statusText').replaceChildren(`${kakao ? '카카오맵' : '네이버지도'} 앱을 열지 못했습니다. `, link);
  }, 1500);
}
async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); setStatus(done); }
  catch { setStatus('복사하지 못했습니다. 길게 눌러 복사해 주세요.'); }
}

// ---- developer diagnostics (screen only, never stored or sent) ----
const diag = {
  area: '', ocrText: '', extraction: '', ocrStage: '대기', searchStage: '대기', request: '', result: '', trace: [],
  reset() { Object.assign(this, {area: '', ocrText: '', extraction: '', ocrStage: '대기', searchStage: '대기', request: '', result: '', trace: []}); this.render(); },
  observe(result, raw) {
    this.ocrText = result.text; this.extraction = raw.map(c => `기본: ${c.text} / 상세: ${c.details}`).join('\n');
    this.ocrStage = !result.text.trim() ? 'OCR: 글자 없음' : raw.some(c => c.completeness === COMPLETE) ? '기본주소 추출 완료' : '주소 추출: 완성 주소 없음';
    this.render();
  },
  begin(query) { this.request = query; this.result = ''; this.searchStage = '검색 중'; this.render(); },
  finish(stage, message) { this.searchStage = stage; this.result = message; this.render(); },
  showCrop(canvas) {
    if (!developerMode()) return;
    const target = $('devCrop'), scale = Math.min(1, 360 / Math.max(canvas.width, canvas.height));
    target.width = Math.max(1, Math.round(canvas.width * scale)); target.height = Math.max(1, Math.round(canvas.height * scale));
    target.getContext('2d').drawImage(canvas, 0, 0, target.width, target.height);
  },
  render() {
    $('devPanel').hidden = !developerMode();
    if (!developerMode()) return;
    $('devText').textContent = [`OCR 원문: ${this.ocrText}`, `실제 처리 영역: ${this.area}`, `추출 주소/상세주소: ${this.extraction}`,
      `OCR 상태: ${this.ocrStage}`, `API 요청 주소: ${this.request}`, `검색 상태: ${this.searchStage}`, `검색 결과/실패 원인: ${this.result}`,
      `줄·요소 연결 진단:\n${this.trace.join('\n')}`, '아래 이미지는 OCR 입력 영역입니다. 검색 결과가 아닙니다.'].join('\n');
  },
};

// ---- camera, guide box and photo selection ----
const seconds = ms => (ms / 1000).toFixed(2);
function error(message) { $('error').textContent = message; $('error').hidden = !message; }
function setBusy(value) {
  busy = value;
  for (const id of ['run', 'cameraButton', 'uploadButton', 'rotate', 'reset', 'engine', 'nativeButton']) $(id).disabled = value || cacheBusy;
  $('run').disabled = value || cacheBusy || !hasPhoto;
  $('convertButton').disabled = value || cacheBusy || converting;
  $('addressInput').readOnly = value; $('progressPanel').hidden = !value;
}
/** "인식하기" reads a chosen photo again (another engine, after turning it); the live camera needs no button. */
function updateRunLabel() { $('run').hidden = !hasPhoto; }
function progress(text, pct, detail) { $('status').textContent = text; if (Number.isFinite(pct)) $('progress').value = pct; else $('progress').removeAttribute('value'); if (detail) $('progressDetail').textContent = detail; }
function stopCamera() {
  stopScanning();
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null; $('video').srcObject = null; $('video').hidden = true; $('liveGuide').hidden = true; $('zoomRow').hidden = true; $('cameraButton').hidden = false; updateScanUi();
}
function clearResults() { $('results').replaceChildren(); $('resultDetails').hidden = true; $('resultDetails').open = false; clearAddressState(); }
function fitPhoto() { if (!hasPhoto) return; const scale = Math.min($('stage').clientWidth / photo.width, $('stage').clientHeight / photo.height); $('photoWrap').style.width = photo.width * scale + 'px'; $('photoWrap').style.height = photo.height * scale + 'px'; }
new ResizeObserver(fitPhoto).observe($('stage'));
function showPhoto(source) {
  stopCamera(); const sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
  if (!sw || !sh) throw new Error('사진 크기를 읽을 수 없습니다. 다른 사진을 선택해주세요.');
  const factor = Math.min(1, 2400 / Math.max(sw, sh)); photo.width = Math.round(sw * factor); photo.height = Math.round(sh * factor); ctx.drawImage(source, 0, 0, photo.width, photo.height);
  hasPhoto = true; $('empty').hidden = true; $('photoWrap').hidden = false; $('cropTools').hidden = false; $('cameraFallback').hidden = true;
  document.querySelector('.camera-pane').classList.add('has-photo'); fitPhoto(); clearResults(); error(''); setBusy(false);
  updateScanUi();
  void run();
}
async function openCamera() {
  if (busy || cacheBusy) return; error(''); stopCamera();
  if (!navigator.mediaDevices?.getUserMedia) { $('cameraFallback').hidden = false; error('Safari에서 열어주세요. 기본 카메라 촬영이나 사진 선택도 가능합니다.'); return; }
  $('cameraButton').disabled = true;
  try {
    const opened = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
    // Sent to the background while the camera was opening: let it go now and open again on return.
    if (document.hidden) { for (const t of opened.getTracks()) t.stop(); resumeCamera = true; return; }
    stream = opened;
    $('video').srcObject = stream; $('video').hidden = false; await $('video').play(); $('photoWrap').hidden = true; $('empty').hidden = true; $('cropTools').hidden = true; $('liveGuide').hidden = false; $('zoomRow').hidden = false; $('cameraButton').hidden = true; $('cameraFallback').hidden = true;
    hasPhoto = false; document.querySelector('.camera-pane').classList.remove('has-photo'); $('run').disabled = false; $('zoom').value = 1; updateZoom();
    startScanning();
  } catch (e) {
    stopCamera(); $('empty').hidden = hasPhoto; $('photoWrap').hidden = !hasPhoto; $('cropTools').hidden = !hasPhoto; $('cameraFallback').hidden = false;
    error(e.name === 'NotAllowedError' ? '카메라 권한을 허용해주세요. 사진 선택이나 기본 카메라 촬영도 가능합니다.' : '카메라를 열지 못했습니다. 기본 카메라 촬영 또는 사진 선택을 이용해주세요.');
  } finally { $('cameraButton').disabled = false; }
}
function updateZoom() { const z = Number($('zoom').value); $('video').style.transform = `scale(${z})`; $('zoomValue').value = z.toFixed(1) + '×'; }

/** Maps an on-screen rectangle to video pixels (object-fit: cover + CSS zoom around the centre). */
function videoRect(rect) {
  const v = $('video'), stage = $('stage').getBoundingClientRect(), vw = v.videoWidth, vh = v.videoHeight, z = Number($('zoom').value) || 1;
  if (!vw || !vh || !stage.width || !stage.height) return null;
  const s = Math.max(stage.width / vw, stage.height / vh), ox = (stage.width - vw * s) / 2, oy = (stage.height - vh * s) / 2;
  const cx = stage.width / 2, cy = stage.height / 2;
  const map = (x, y) => [((cx + (x - stage.left - cx) / z) - ox) / s, ((cy + (y - stage.top - cy) / z) - oy) / s];
  const [x1, y1] = map(rect.left, rect.top), [x2, y2] = map(rect.right, rect.bottom);
  const x = Math.max(0, x1), y = Math.max(0, y1), r = Math.min(vw, x2), b = Math.min(vh, y2);
  return r - x > 8 && b - y > 8 ? {x, y, w: r - x, h: b - y} : null;
}
function guideRect() { const g = $('liveGuide').getBoundingClientRect(), inset = 2; return {left: g.left + inset, top: g.top + inset, right: g.right - inset, bottom: g.bottom - inset}; }
/** Pixels inside the guide box only, like the Android scan frame. */
function guideCanvas(maxSide = 1600) {
  const r = videoRect(guideRect());
  if (!r) return null;
  const scale = Math.min(1, maxSide / Math.max(r.w, r.h)), c = document.createElement('canvas');
  c.width = Math.round(r.w * scale); c.height = Math.round(r.h * scale);
  c.getContext('2d').drawImage($('video'), r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return c;
}
async function readFile(file) {
  if (!file || busy || cacheBusy) return; error(''); const url = URL.createObjectURL(file);
  try { const img = new Image(); img.src = url; await img.decode(); showPhoto(img); } catch { error('사진을 읽지 못했습니다. JPG·PNG 사진 또는 기본 카메라 촬영을 이용해주세요.'); } finally { URL.revokeObjectURL(url); }
}
/** The whole photo, copied (the reading ends by shrinking its canvas). */
function selectedCanvas() { const c = document.createElement('canvas'); c.width = photo.width; c.height = photo.height; c.getContext('2d').drawImage(photo, 0, 0); return c; }

// ---- OCR engines (one PaddleOCR request at a time) ----
let ocrQueue = Promise.resolve();
function disposePaddle() { paddle?.terminate(); paddle = null; liveReady = false; if (paddleReject) { paddleReject(new Error('취소됨')); paddleReject = null; } }
async function disposeTess() { const current = tess; tess = null; if (current) await current.terminate(); }
function paddleRecognize(canvas, onProgress, maxSide, digits = false) {
  const run = () => new Promise((resolve, reject) => {
    if (!window.Worker || !window.OffscreenCanvas) { reject(new Error('이 Safari에서는 PaddleOCR 실행에 필요한 기능이 없습니다. iOS를 업데이트하거나 Tesseract를 선택해주세요.')); return; }
    if (!canvas.width || canvas.width < 2) { reject(new Error('취소됨')); return; }
    if (!paddle) paddle = new Worker('./paddle-worker.js');
    paddleReject = reject;
    paddle.onmessage = ({data}) => { if (data.type === 'progress') onProgress?.(data); else { paddleReject = null; data.type === 'result' ? resolve(data) : reject(new Error(data.message)); } };
    // A worker that failed to start (offline, missing file) answers nothing again: start a new one next time.
    paddle.onerror = e => { paddleReject = null; reject(new Error(e.message || '한국어 인식기를 실행하지 못했습니다. 페이지를 다시 열어주세요.')); disposePaddle(); };
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    paddle.postMessage({width: canvas.width, height: canvas.height, pixels: pixels.buffer, maxSide, digits}, [pixels.buffer]);
  });
  const task = ocrQueue.then(run, run);
  ocrQueue = task.catch(() => {});
  return task;
}
async function tesseractRun(canvas, id) {
  let loadMs = 0;
  if (!tess) {
    const t = performance.now(); progress('Tesseract 모델 불러오는 중', null);
    if (!window.Tesseract) throw new Error('비교용 OCR 파일을 불러오지 못했습니다. 인터넷 연결 후 다시 열어주세요.');
    const candidate = await Tesseract.createWorker('kor+eng', 1, {workerPath: new URL('./vendor/worker.min.js', location.href).href, corePath: new URL('./vendor/', location.href).href, langPath: new URL('./models/', location.href).href, workerBlobURL: false, cacheMethod: 'none', logger: m => { if (id === job) progress(m.status === 'recognizing text' ? '한국어 읽는 중' : 'Tesseract 준비 중', Math.round((m.progress || 0) * 100)); }});
    if (id !== job) { await candidate.terminate(); throw new Error('취소됨'); } tess = candidate;
    await tess.setParameters({tessedit_pageseg_mode: '6', preserve_interword_spaces: '1'}); loadMs = performance.now() - t;
  }
  const start = performance.now(), {data} = await tess.recognize(canvas, {}, {text: true, blocks: false});
  return {engine: 'Tesseract', text: data.text.trim(), confidence: data.confidence, loadMs, inferMs: performance.now() - start, backend: 'WASM · CPU'};
}
function showResultCard(r) {
  $('resultDetails').hidden = false;
  const card = document.createElement('article'); card.className = 'result-card';
  const head = document.createElement('div'); head.className = 'result-head'; const title = document.createElement('h2'); title.textContent = r.engine; const time = document.createElement('span'); time.className = 'time'; time.textContent = seconds(r.inferMs) + '초'; head.append(title, time);
  const meta = document.createElement('p'); meta.className = 'result-meta'; meta.textContent = `모델 준비 ${seconds(r.loadMs)}초 · 인식 ${seconds(r.inferMs)}초 · ${r.backend}`;
  const area = document.createElement('textarea'); area.readOnly = true; area.setAttribute('aria-label', r.engine + ' 인식 결과'); area.value = r.text; area.placeholder = '글자를 찾지 못했습니다.';
  const actions = document.createElement('div'); actions.className = 'result-actions'; const score = document.createElement('span'); score.textContent = r.text ? `인식 점수 ${Math.round(r.confidence)} / 100` : '인식된 글자 없음';
  const use = document.createElement('button'); use.className = 'use-result'; use.textContent = '이 결과로 주소 찾기'; use.disabled = !r.text; use.onclick = () => { void handleOcr(r); $('informationScroll').scrollTo({top: 0, behavior: 'smooth'}); };
  actions.append(score, use); card.append(head, meta, area, actions); $('results').append(card);
}
async function run() {
  if (busy || cacheBusy || !hasPhoto) return; const id = ++job, canvas = selectedCanvas(), choice = $('engine').value; clearResults(); error(''); setBusy(true); progress('인식 준비 중', null, '첫 실행에는 모델 준비 시간이 추가됩니다.');
  diag.area = `정지 사진 ${photo.width}×${photo.height} · 선택 영역 ${canvas.width}×${canvas.height}`; diag.showCrop(canvas);
  const timeout = setTimeout(() => { if (id === job) { cancel(); error('인식 시간이 90초를 넘었습니다. 주소 영역을 좁히거나 다른 인식 방식을 선택해주세요.'); } }, 90000);
  let primary = null;
  try {
    const engines = choice === 'compare' ? ['paddle', 'tesseract'] : [choice];
    for (const name of engines) {
      if (id !== job) return;
      try {
        if (name === 'paddle') await disposeTess(); else disposePaddle();
        const result = await (name === 'paddle' ? paddleRecognize(canvas, d => { if (id === job) progress(d.text, d.progress); }) : tesseractRun(canvas, id));
        if (id !== job) return; showResultCard(result); primary ??= result;
      } catch (e) { if (id !== job) return; error(`${name === 'paddle' ? 'PaddleOCR' : 'Tesseract'}: ${e.message}`); name === 'paddle' ? disposePaddle() : await disposeTess(); }
    }
  } finally { clearTimeout(timeout); canvas.width = 1; canvas.height = 1; if (id === job) { setBusy(false); void checkCache(); } }
  if (id === job && primary) { $('resultDetails').open = choice === 'compare'; await handleOcr(primary); }
}
function cancel() { job++; disposePaddle(); void disposeTess(); setBusy(false); }
function resumeScanning() {
  // Android "다시 인식": clear the selection and read the next address.
  $('results').replaceChildren(); $('resultDetails').hidden = true; clearAddressState(); error(''); $('informationScroll').scrollTop = 0;
  if (liveCamera()) startScanning();
  else {
    hasPhoto = false; photo.width = 1; photo.height = 1;
    document.querySelector('.camera-pane').classList.remove('has-photo'); $('empty').hidden = false; $('photoWrap').hidden = true; $('cropTools').hidden = true;
    setBusy(false); void openCamera();
  }
}

// ---- settings: buttons, toggles, dictionary ----
// The region (now the header's line) and "화면 정지·인식하기" had switches before 3.1.0; their saved values are ignored.
const BUTTONS = [['mapButton', '지도에서 보기', 'map'], ['convertButton', '주소 변환', 'convert'], ['copy', '주소 복사', 'copy']];
const COPY_BUTTONS = ['copyAddress', 'copyResult'];
const hiddenButtons = () => {
  let hidden = [];
  try { hidden = JSON.parse(store.get(KEYS.hidden) || '[]'); } catch {}
  // Before 3.1.0 each copy button had its own switch: one of them off counts as copy off.
  return COPY_BUTTONS.some(id => hidden.includes(id)) && !hidden.includes('copy') ? [...hidden, 'copy'] : hidden;
};
function applyButtonVisibility() {
  const hidden = hiddenButtons();
  for (const [id] of BUTTONS) for (const target of id === 'copy' ? COPY_BUTTONS : [id]) $(target).classList.toggle('user-hidden', hidden.includes(id));
}
function renderButtonSettings() {
  const hidden = hiddenButtons(), list = $('buttonSettings');
  list.replaceChildren(...BUTTONS.map(([id, label, icon]) => {
    const row = document.createElement('label'); row.className = 'toggle'; row.dataset.icon = icon; const box = document.createElement('input');
    box.type = 'checkbox'; box.checked = !hidden.includes(id);
    box.onchange = () => {
      const next = hiddenButtons().filter(x => x !== id && !(id === 'copy' && COPY_BUTTONS.includes(x)));
      if (!box.checked) next.push(id);
      store.set(KEYS.hidden, next.length ? JSON.stringify(next) : ''); applyButtonVisibility();
    };
    row.append(box, label); return row;
  }));
}
function bindToggle(id, key, after) {
  $(id).checked = flag(key);
  $(id).onchange = () => { store.set(key, $(id).checked ? '1' : ''); after?.(); };
}
async function updateDictionary(manual) {
  if (!online()) { if (manual) $('dictionaryMessage').textContent = '인터넷 연결이 필요합니다.'; return; }
  if (manual) $('dictionaryMessage').textContent = '주소 사전을 확인하고 있습니다…';
  try {
    const result = await dictionaryCall('update');
    store.set(KEYS.dictionaryChecked, '1');
    if (result.status === 'updated') { dictionaryTree = result.tree; dictionaryVersion = result.version; $('dictionaryVersion').textContent = result.version; }
    if (manual) $('dictionaryMessage').textContent = result.status === 'updated' ? `주소 사전을 ${result.version} 버전으로 업데이트했습니다.` : '최신 주소 사전을 사용 중입니다.';
  } catch (e) { if (manual) $('dictionaryMessage').textContent = `주소 사전 업데이트 실패: ${e.message}`; }
}

// ---- wiring ----
$('cameraButton').onclick = openCamera; $('zoom').oninput = updateZoom;
$('pauseButton').onclick = () => { if (scanning) stopScanning(); else startScanning(); };
$('uploadButton').onclick = () => $('upload').click(); $('nativeButton').onclick = () => $('nativeCapture').click();
for (const id of ['upload', 'nativeCapture']) $(id).onchange = e => { readFile(e.target.files[0]); e.target.value = ''; };
$('rotate').onclick = () => { const c = document.createElement('canvas'); c.width = photo.height; c.height = photo.width; const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(photo, 0, 0); showPhoto(c); };
$('reset').onclick = resumeScanning;
$('run').onclick = () => { if (!busy && !cacheBusy) void run(); };
$('cancel').onclick = cancel;
$('convertButton').onclick = () => { $('addressInput').blur(); submitManualAddress(); };
$('candidateList').addEventListener('pointerdown', () => { candidateTouch = true; });
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) $('candidateList').addEventListener(type, () => setTimeout(() => { candidateTouch = false; }, 0));
let focusValue = '';
$('addressInput').addEventListener('focus', () => { editing = true; focusValue = $('addressInput').value; showRecent(); });
// Tapping into the field and leaving it unchanged must not keep live scanning paused.
$('addressInput').addEventListener('blur', () => { if ($('addressInput').value === focusValue) editing = false; });
$('addressInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('addressInput').blur(); submitManualAddress(); } });
$('addressInput').oninput = () => {
  // Editing cancels pending lookups; an old response must not replace the edited address.
  editing = true; requestSeq++; setConverting(false); awaitingNetwork = false; showDetails(''); resetResult(); setStatus(''); diag.finish('편집 중 · 검색 취소', '');
  $('englishSource').hidden = true;
  $('copyAddress').disabled = !$('addressInput').value.trim();
  showNote();
  showRecent();
};

// ---- "주소 메모": the user's own words for an address (a field with no road name, a gate to use), in this browser ----
/** The note of the address in the box, else of the address it was converted to, under the box. */
function showNote() {
  const input = $('addressInput').value, note = notes.find(input, shownResult?.recognizedAddress, shownResult?.convertedAddress);
  $('noteButton').disabled = !noteKey(input);
  $('noteText').hidden = !note;
  $('noteText').textContent = note ? `메모 · ${note}` : '';
}
let noteAddress = '';
$('noteButton').onclick = () => {
  noteAddress = $('addressInput').value.trim();
  if (!noteKey(noteAddress)) return;
  $('noteTitle').textContent = noteAddress;
  $('noteInput').value = notes.find(noteAddress) || '';
  $('noteDialog').showModal();
};
function saveNote(text) {
  notes.put(noteAddress, text);
  store.set(KEYS.notes, notes.serialize());
  $('noteDialog').close(); showNote();
}
$('saveNote').onclick = () => saveNote($('noteInput').value);
$('deleteNote').onclick = () => saveNote('');
$('closeNote').onclick = () => $('noteDialog').close();

// ---- "최근 기록": under the empty, focused input, newest first; a tap converts it again ----
const recentLines = () => Math.min(10, Math.max(2, parseInt(store.get(KEYS.recentLines), 10) || 3));
const recentLimit = () => Math.max(0, parseInt(store.get(KEYS.recentLimit), 10) || 0);
function recentAll() { try { return JSON.parse(store.get(KEYS.recentAddresses) || '[]'); } catch { return []; } }
const saveRecent = list => store.set(KEYS.recentAddresses, list.length ? JSON.stringify(list) : '');
const recentEntries = () => visibleRecent(recentAll(), recentLimit(), flag(KEYS.recentMidnight));
const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
/** "→ 우정안길 28": the result without its 시·도 and 시·군·구. */
function shortResult(converted) {
  const parts = parseParts(converted);
  const short = parts ? [parts.name, parts.number].filter(v => v != null && v !== '').join(' ') : '';
  return short || converted || '';
}
/** "08:42" today, "어제", else "10/24". */
function recentTime(at) {
  const then = new Date(at), now = new Date(), yesterday = new Date(now - 864e5);
  if (then.toDateString() === now.toDateString()) return `${String(then.getHours()).padStart(2, '0')}:${String(then.getMinutes()).padStart(2, '0')}`;
  if (then.toDateString() === yesterday.toDateString()) return '어제';
  return `${then.getMonth() + 1}/${then.getDate()}`;
}
function recentRow(e, onPick) {
  const row = document.createElement('button'), text = document.createElement('span'), sub = document.createElement('small');
  row.type = 'button'; row.className = 'recent-item';
  row.insertAdjacentHTML('afterbegin', CLOCK);
  text.append(e.recognized);
  sub.textContent = [e.converted && e.converted !== e.recognized ? `→ ${shortResult(e.converted)}` : '', recentTime(e.at)].filter(Boolean).join('   ');
  text.append(sub); row.append(text);
  if (onPick) row.onclick = () => onPick(e);
  return row;
}
/** "우정동 228-2": an address without its 시·도 and 시·군·구. */
function shortAddress(address) {
  const parts = parseParts(address);
  return (parts ? [parts.name, parts.number].filter(v => v != null && v !== '').join(' ') : '') || address;
}
/** One line: "우정동 228-2  → 우정안길 28" and the time on the right. */
function recentLine(e, onPick) {
  const row = document.createElement('button'), text = document.createElement('span'), time = document.createElement('small');
  row.type = 'button'; row.className = 'recent-line';
  text.append(shortAddress(e.recognized));
  if (e.converted && e.converted !== e.recognized) text.append(Object.assign(document.createElement('em'), {textContent: `→ ${shortResult(e.converted)}`}));
  time.textContent = recentTime(e.at);
  row.append(text, time);
  row.setAttribute('aria-label', `최근 기록 ${e.recognized}`);
  row.onclick = () => onPick(e);
  return row;
}
/**
 * "최근 기록" under the input while it has addresses: folded, a thin divider ("── 최근 기록 ──── ▾"); opened, one
 * line per address, at most three in sight and the rest scrolled inside, so the result below is never pushed off the
 * screen. Opened or folded stays as chosen.
 */
function showRecent() {
  const list = $('recentList'), entries = recentEntries(), open = flag(KEYS.recentOpen);
  const header = document.createElement('button');
  header.type = 'button'; header.className = 'recent-header';
  header.setAttribute('aria-expanded', String(open));
  header.setAttribute('aria-label', open ? '최근 기록 접기' : '최근 기록 펼치기');
  header.append(Object.assign(document.createElement('span'), {className: 'recent-title', textContent: '최근 기록'}),
    Object.assign(document.createElement('span'), {className: 'recent-fold', textContent: open ? '▴' : '▾'}));
  header.onclick = () => { store.set(KEYS.recentOpen, open ? '' : '1'); showRecent(); };
  list.replaceChildren(header);
  if (open && entries.length) {
    // Made only while opened (typing calls this at every key).
    const rows = document.createElement('div');
    rows.className = 'recent-rows';
    rows.append(...entries.map(e => recentLine(e, pick => {
      $('addressInput').value = pick.recognized; $('addressInput').blur();
      $('copyAddress').disabled = false; submitManualAddress();
    })));
    // At most the chosen number of lines in sight (3 unless set, 2~10); more scroll inside.
    rows.style.maxHeight = `${recentLines() * 40 + 20}px`;
    list.append(rows);
  }
  list.hidden = !entries.length;
}
function renderRecentPage() {
  const entries = recentEntries();
  $('recentItems').replaceChildren(...(entries.length ? entries.map(e => recentRow(e, null)) : [Object.assign(document.createElement('p'), {className: 'cache-message', textContent: '최근 기록이 없습니다.'})]));
}
$('recentLimit').onchange = () => {
  const limit = Math.min(999, Math.max(0, parseInt($('recentLimit').value, 10) || 0));
  store.set(KEYS.recentLimit, limit ? String(limit) : '');
  saveRecent(recentAll().slice(0, limit));
  settingsValues(); showRecent();
};
$('recentLines').onchange = () => {
  const lines = parseInt($('recentLines').value, 10);
  store.set(KEYS.recentLines, lines ? String(Math.min(10, Math.max(2, lines))) : '');
  settingsValues(); showRecent();
};
$('recentMidnight').onchange = () => store.set(KEYS.recentMidnight, $('recentMidnight').checked ? '1' : '');
$('clearRecent').onclick = () => { if (!confirm('최근 기록을 모두 지울까요?')) return; saveRecent([]); $('recentMessage').textContent = '최근 기록을 지웠습니다.'; settingsValues(); showRecent(); };

/** "기억 목록": corrections ("우저4긱 → 우정4길") and names, newest first; × forgets one. */
function renderMemoryList() {
  const item = (text, forget) => {
    const row = document.createElement('div'), remove = document.createElement('button');
    row.className = 'memory-item'; row.append(Object.assign(document.createElement('span'), {textContent: text}));
    remove.className = 'secondary'; remove.textContent = '지우기'; remove.setAttribute('aria-label', `${text} 지우기`);
    remove.onclick = () => { forget(); store.set(KEYS.memory, memory.serialize()); renderMemoryList(); settingsValues(); };
    row.append(remove);
    return row;
  };
  const rows = [...[...memory.pairs].reverse().map(([misread, corrected]) => item(`${misread} → ${corrected}`, () => memory.pairs.delete(misread))),
    ...[...memory.names.keys()].reverse().map(name => item(name, () => memory.names.delete(name)))];
  $('memoryItems').replaceChildren(...(rows.length ? rows : [Object.assign(document.createElement('p'), {className: 'cache-message', textContent: '기억한 것이 없습니다.'})]));
}

// ---- "아파트 사전설정" of the active rack: name, main address, shops' addresses with commas, and the 동별 칸 table ----
let editingApartment = null;
// ---- 구수 편집: each 구 with its table; a photo of the 구분표 is read into its 구 (one PaddleOCR pass, split by
// the 구 numbers down the left side), any 구 corrected, added or removed by hand. ----
let editingSpecial = null;
function renderSpecial() {
  const {tables, dates, learned} = specialState(), numbers = Object.keys(tables).map(Number).sort((a, b) => a - b), kept = specialKept();
  const overlaps = specialOverlaps(tables, localData, kept);
  $('specialList').replaceChildren(...numbers.map(number => {
    const row = document.createElement('button'), {problems, missing} = checkSpecial(tables[number], localData, kept);
    const title = Object.assign(document.createElement('b'), {textContent: `${number}구`});
    if (dates[number]) title.append(Object.assign(document.createElement('small'), {textContent: dates[number]}));
    const twice = overlaps.filter(o => o.includes(` ${number}구`) || o.endsWith(`: ${number}구`));
    row.append(title,
      Object.assign(document.createElement('span'), {textContent: tables[number]}));
    if (problems.length) row.append(Object.assign(document.createElement('em'), {textContent: `못 읽음: ${problems.join(', ')}`}));
    if (missing.length) row.append(Object.assign(document.createElement('em'), {textContent: `주소 조회 안됨: ${missing.join(', ')}`}));
    if (twice.length) row.append(Object.assign(document.createElement('em'), {textContent: `겹침: ${twice.join(' / ')}`}));
    row.onclick = () => { editingSpecial = number; showSettingsPage('specialGu'); };
    return row;
  }));
  $('specialClearCard').hidden = !numbers.length;
  // What the user put in another 구 by hand, kept before every table.
  $('specialLearnedCard').hidden = !learned.length;
  $('specialLearned').replaceChildren(...learned.map((l, i) => {
    const row = document.createElement('div'), remove = Object.assign(document.createElement('button'), {textContent: '지우기', className: 'danger-row'});
    row.append(Object.assign(document.createElement('span'), {textContent: `${l.text} → ${l.cell}구`}), remove);
    remove.onclick = () => { const state = specialState(); state.learned.splice(i, 1); saveSpecial(state); renderSpecial(); showSorting(); };
    return row;
  }));
  showSpecialSearch();
}
/** 찾기: where the tables (and the corrections) have an address or a name. */
function showSpecialSearch() {
  const q = $('specialSearch').value.trim(), state = specialState();
  if (!q) { $('specialFound').replaceChildren(); return; }
  const rows = searchSpecial(state.tables, q, localData, specialKept());
  const learned = state.learned.filter(l => l.text.replace(/\s/g, '').includes(q.replace(/\s/g, ''))).map(l => ({cell: l.cell, by: `${l.text} (기억)`}));
  const verdict = judgeSpecial(state.tables, {texts: [q]}, {data: localData, kept: specialKept(), learned: state.learned});
  const all = [...learned, ...rows];
  $('specialFound').replaceChildren(...(all.length ? all : [{none: true}]).map(r => Object.assign(document.createElement('p'), {
    textContent: r.none ? (verdict.cell ? `${verdict.cell}구 · ${verdict.by}` : '없음') : `${r.cell}구 · ${r.by}${r.missing ? ' (주소 조회 안됨)' : ''}`,
  })));
}
$('specialSearch').oninput = showSpecialSearch;
/** Every 구, its date and corrections as one file, to keep or to take to another phone. */
$('specialExport').onclick = () => {
  const {tables, dates, learned, kept} = specialState();
  const blob = new Blob([JSON.stringify({type: 'roadname-special', version: 1, tables, dates, learned, kept}, null, 1)], {type: 'application/json'});
  const a = Object.assign(document.createElement('a'), {href: URL.createObjectURL(blob), download: `특수실-${new Date().toISOString().slice(0, 10)}.json`});
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  $('specialMessage').textContent = `${Object.keys(tables).length}개 구를 파일로 저장했어요`;
};
$('specialImport').onclick = () => $('specialImportFile').click();
$('specialImportFile').onchange = async e => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  try {
    const saved = JSON.parse(await file.text());
    if (saved?.type !== 'roadname-special' || !saved.tables || typeof saved.tables !== 'object') throw new Error('특수실 파일이 아니에요');
    if (Object.keys(specialState().tables).length && !confirm(`지금 구를 파일의 ${Object.keys(saved.tables).length}개 구로 바꿀까요?`)) return;
    const state = specialState();
    Object.assign(state, {tables: saved.tables, dates: saved.dates || {}, learned: saved.learned || [], kept: saved.kept || []});
    saveSpecial(state); renderSpecial(); settingsValues(); showSorting();
    $('specialMessage').textContent = `${Object.keys(saved.tables).length}개 구를 불러왔어요`;
  } catch (error) { $('specialMessage').textContent = `불러오지 못했어요: ${error.message}`; }
};
/** Buttons that keep table entries the region's data does not have (a road since renamed), in `box`. */
function keepButtons(box, missing, after) {
  box.replaceChildren(...missing.map(name => {
    const b = Object.assign(document.createElement('button'), {className: 'keep-button', textContent: `${name} 그대로 쓰기`});
    b.onclick = () => { const state = specialState(); if (!state.kept.includes(name)) state.kept.push(name); saveSpecial(state); after(); showSorting(); };
    return b;
  }));
}
function renderSpecialGu() {
  const text = editingSpecial != null ? specialState().tables[editingSpecial] || '' : '';
  $('settingsTitle').textContent = editingSpecial != null ? `${editingSpecial}구` : '구 추가';
  $('specialNumber').value = editingSpecial ?? '';
  $('specialText').value = text;
  $('deleteSpecial').hidden = editingSpecial == null;
  showSpecialProblems();
}
function showSpecialProblems() {
  // Only real addresses of the region count (a name is used as written: the mail is read for it).
  const {problems, missing} = checkSpecial($('specialText').value, localData, specialKept());
  $('specialProblems').textContent = [
    problems.length && `못 읽음: ${problems.join(', ')}`,
    missing.length && `주소 조회 안됨: ${missing.join(', ')}`,
    !localData && '지역 자료를 받으면 주소를 확인합니다',
  ].filter(Boolean).join('\n');
  keepButtons($('specialKeep'), missing, showSpecialProblems);
}
$('specialText').oninput = showSpecialProblems;
$('specialAdd').onclick = () => { editingSpecial = null; showSettingsPage('specialGu'); };
$('saveSpecial').onclick = () => {
  const number = parseInt($('specialNumber').value, 10), text = $('specialText').value.trim();
  if (!(number > 0)) { $('specialNumber').focus(); return; }
  const state = specialState(), date = editingSpecial != null ? state.dates[editingSpecial] : null;
  if (editingSpecial != null) { delete state.tables[editingSpecial]; delete state.dates[editingSpecial]; }
  if (text) { state.tables[number] = text; if (date) state.dates[number] = date; } else delete state.tables[number];
  saveSpecial(state); showSorting(); showSettingsPage('special');
};
$('deleteSpecial').onclick = () => {
  const state = specialState();
  delete state.tables[editingSpecial]; delete state.dates[editingSpecial]; saveSpecial(state); showSorting(); showSettingsPage('special');
};
$('specialClear').onclick = () => {
  if (!confirm('구를 모두 지울까요?')) return;
  const state = specialState(); state.tables = {}; state.dates = {}; saveSpecial(state); showSorting(); renderSpecial(); settingsValues();
};
$('specialPhoto').onclick = () => { specialMerge = null; $('specialCapture').click(); };
$('specialPick').onclick = () => { specialMerge = null; $('specialUpload').click(); };
$('specialCapture').onchange = $('specialUpload').onchange = e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void openSpecialPhoto(file); };
// The photo first, then the part to read: the table found on it is boxed already (the whole photo when none is), and
// the box's edges can still be dragged, so a neighbouring sheet or a shelf label at the edge stays out.
let specialImage = null, specialArea = null, specialGlare = null, specialMerge = null;
/** Where light reflects off the acrylic, shaded on the photo, with a word when it covers part of the table. */
function showSpecialGlare() {
  const layer = $('specialGlareLayer'), note = $('specialGlareNote');
  note.hidden = true;
  if (!specialGlare) { layer.width = layer.height = 1; return; }
  const {glare, width, height, k} = specialGlare;
  layer.width = width; layer.height = height;
  const image = layer.getContext('2d').createImageData(width, height);
  for (let i = 0, p = 0; i < glare.length; i++, p += 4) if (glare[i]) { image.data[p] = 255; image.data[p + 1] = 140; image.data[p + 2] = 0; image.data[p + 3] = 120; }
  layer.getContext('2d').putImageData(image, 0, 0);
  const area = specialArea ? {x: specialArea.x * k, y: specialArea.y * k, w: specialArea.w * k, h: specialArea.h * k} : {x: 0, y: 0, w: width, h: height};
  note.hidden = glareShare(glare, width, height, area) < 0.01;
}
/** The table's outline on the photo, with its date line below it, or null. */
function sheetArea(canvas) {
  const k = Math.min(1, 1200 / Math.max(canvas.width, canvas.height)), small = cutCanvas(canvas, {x: 0, y: 0, w: canvas.width, h: canvas.height}, k);
  const {width, height} = small, rgba = small.getContext('2d').getImageData(0, 0, width, height).data;
  const gray = grayOf(rgba, width, height), glare = glareOf(gray, width, height);
  specialGlare = {glare, width, height, k};
  const table = findTable(inkOf(gray, width, height), width, height, glare);
  if (!table) return null;
  const first = table.lines[0], last = table.lines.at(-1), margin = width * 0.02;
  const top = Math.min(lineY(first, table.left), lineY(first, table.right)) - margin;
  const bottom = Math.max(lineY(last, table.left), lineY(last, table.right)) + height * 0.05;
  const left = Math.min(lineX(table, table.left, top), lineX(table, table.left, bottom)) - margin;
  const right = Math.max(table.right + table.rightLean * top, table.right + table.rightLean * bottom) + margin;
  const x = Math.max(0, left), y = Math.max(0, top);
  return {x: x / k, y: y / k, w: (Math.min(width, right) - x) / k, h: (Math.min(height, bottom) - y) / k};
}
async function openSpecialPhoto(file) {
  const message = $('specialMessage');
  message.textContent = '사진 여는 중…';
  try {
    const bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'});
    const factor = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height)), canvas = $('specialCanvas');
    canvas.width = Math.round(bitmap.width * factor); canvas.height = Math.round(bitmap.height * factor);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close?.();
    specialImage = canvas;
    specialGlare = null;
    specialArea = sheetArea(canvas) || {x: 0, y: 0, w: canvas.width, h: canvas.height};
    message.textContent = '';
    showSettingsPage('specialCrop');
    showSpecialGlare();
    requestAnimationFrame(showSpecialArea);
  } catch (error) {
    message.textContent = `사진을 열지 못했어요: ${error?.message || error}`;
  }
}
function showSpecialArea() {
  const canvas = $('specialCanvas'), box = $('specialBox'), k = canvas.clientWidth / canvas.width;
  if (!specialArea || !k) return;
  Object.assign(box.style, {left: `${specialArea.x * k}px`, top: `${specialArea.y * k}px`, width: `${specialArea.w * k}px`, height: `${specialArea.h * k}px`});
}
// The box's edges and corners are dragged in or out (the photo itself still scrolls the page).
{
  let edge = null;
  const at = e => {
    const canvas = $('specialCanvas'), rect = canvas.getBoundingClientRect(), k = canvas.width / rect.width;
    return {x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * k)), y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * k))};
  };
  for (const grip of document.querySelectorAll('#specialBox .grip')) {
    grip.onpointerdown = e => { edge = grip.dataset.edge; grip.setPointerCapture(e.pointerId); e.preventDefault(); };
    grip.onpointermove = e => {
      if (!edge || !specialArea) return;
      const p = at(e), min = Math.max(40, $('specialCanvas').width / 20);
      let left = specialArea.x, top = specialArea.y, right = specialArea.x + specialArea.w, bottom = specialArea.y + specialArea.h;
      if (edge.includes('n')) top = Math.min(p.y, bottom - min);
      if (edge.includes('s')) bottom = Math.max(p.y, top + min);
      if (edge.includes('w')) left = Math.min(p.x, right - min);
      if (edge.includes('e')) right = Math.max(p.x, left + min);
      specialArea = {x: left, y: top, w: right - left, h: bottom - top};
      showSpecialArea();
    };
    grip.onpointerup = grip.onpointercancel = () => { edge = null; };
  }
}
$('specialRetake').onclick = $('specialReviewRetake').onclick = () => { specialMerge = null; $('specialCapture').click(); };
// Another photo of the same sheet from another angle: each 구 is then taken from the photo less washed out there.
$('specialReviewMore').onclick = () => { specialMerge = specialReview?.sheet || null; $('specialCapture').click(); };
$('specialRead').onclick = () => {
  if (!specialImage || !specialArea) return;
  const crop = cutCanvas(specialImage, specialArea);
  showSettingsPage('special');
  void readSpecialArea(crop);
};
/** Part of a canvas as a canvas of its own, `zoom` times as large; the part is kept inside the canvas. */
function cutCanvas(source, box, zoom = 1) {
  const x = Math.max(0, Math.round(box.x)), y = Math.max(0, Math.round(box.y));
  const w = Math.max(1, Math.min(source.width - x, Math.round(box.w))), h = Math.max(1, Math.min(source.height - y, Math.round(box.h)));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(w * zoom)); out.height = Math.max(1, Math.round(h * zoom));
  out.getContext('2d').drawImage(source, x, y, w, h, 0, 0, out.width, out.height);
  return out;
}
/** The lines read on a canvas, in its own pixels ({text, confidence, left, top, right, bottom}). */
async function specialLines(canvas, onProgress, digits = false) {
  const result = await paddleRecognize(canvas, onProgress, Math.min(1600, Math.max(canvas.width, canvas.height)), digits);
  const kx = canvas.width / (result.mapWidth || canvas.width), ky = canvas.height / (result.mapHeight || canvas.height);
  return (result.lines || []).map(l => ({text: l.text, confidence: l.confidence, left: l.box.left * kx, right: l.box.right * kx, top: l.box.top * ky, bottom: l.box.bottom * ky}));
}
/**
 * The sheet read 구 by 구: the table's lines found first, then each 구's number (digits only) and its text read in a
 * cut of their own, from a copy without the faint marks behind the sheet. Lines read are kept only where they stand
 * inside their 구's cell. Returns {cells: [{number, text, unsure}], date} or null when no table is found.
 */
async function readSheet(canvas, say) {
  const {width, height} = canvas, rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const gray = grayOf(rgba, width, height), glare = glareOf(gray, width, height);
  const ink = inkOf(gray, width, height), table = findTable(ink, width, height, glare);
  if (!table) return null;
  const clean = document.createElement('canvas'); clean.width = width; clean.height = height;
  clean.getContext('2d').putImageData(new ImageData(cleanPixels(rgba, ink), width, height), 0, 0);
  const cells = cellsOf(table), out = [];
  for (const [i, cell] of cells.entries()) {
    const middle = (lineY(cell.top, table.left) + lineY(cell.bottom, table.left)) / 2;
    const columnX = lineX(table, table.column, middle), rightX = Math.min(width, table.right + table.rightLean * middle + width * 0.02);
    say(`${i + 1}/${cells.length}구 읽는 중`);
    const numberBox = boxOf(cell, lineX(table, table.left, middle) + 3, columnX - 3, -3);
    const digits = (await specialLines(cutCanvas(clean, numberBox, 2), null, true)).map(l => l.text).join('').replace(/\D/g, '');
    const textBox = boxOf(cell, columnX + 3, rightX, 4), cut = cutCanvas(clean, textBox);
    const lines = (await specialLines(cut, null)).map(l => ({...l, left: l.left + textBox.x, right: l.right + textBox.x, top: l.top + textBox.y, bottom: l.bottom + textBox.y}))
      .filter(l => inCell(cell, (l.left + l.right) / 2, (l.top + l.bottom) / 2));
    out.push({number: digits ? +digits.slice(0, 3) : null, text: specialRows(lines, width), unsure: lines.filter(l => l.confidence < 0.8).map(l => l.text.trim()),
      glare: glareShare(glare, width, height, textBox)});
  }
  // The date line under the table (특수발착실/이름/2026-12-03): the day the sheet was printed.
  let date = '';
  const last = table.lines.at(-1), below = Math.max(lineY(last, table.left), lineY(last, table.right)) + 3;
  if (height - below > 12) {
    const footer = await specialLines(cutCanvas(clean, {x: 0, y: below, w: width, h: Math.min(height - below, height * 0.08)}), null);
    const m = /(\d{4})\s*[-.]\s*(\d{1,2})\s*[-.]\s*(\d{1,2})/.exec(footer.map(l => l.text).join(' '));
    if (m) date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  // A strip between a double line and the paper's edge is no 구.
  return {cells: out.filter(c => c.number || c.text.trim()), date};
}
/** A photo read: shown first for checking, saved only from there. */
let specialReview = null;
async function readSpecialArea(canvas) {
  const message = $('specialMessage');
  message.textContent = '읽는 중…';
  try {
    const say = text => { message.textContent = text; };
    let sheet = await readSheet(canvas, say), lined = true;
    if (!sheet) {
      // No ruled table found (blurred, cut off): the old way, by where the text stands.
      lined = false;
      const lines = await specialLines(canvas, data => say(data.text));
      const read = readSpecialTable(lines, canvas.width);
      sheet = {cells: (read.order || Object.keys(read).map(Number)).map(number => ({number, text: read[number], unsure: []})), date: ''};
    }
    if (!sheet.cells.length) { message.textContent = '구를 찾지 못했어요. 표가 다 나오게 다시 찍어 주세요'; return; }
    const merged = !!specialMerge;
    if (specialMerge) { sheet = mergeSheets(specialMerge, sheet); specialMerge = null; }
    specialReview = {date: sheet.date, lined, merged, sheet, items: sheet.cells.map(c => {
      const fixed = correctSpecialTable(fixSpecialReading(c.text), localData);
      return {number: c.number, text: fixed.text, fixes: fixed.fixes, unsure: c.unsure, glare: (c.glare || 0) >= 0.03};
    })};
    message.textContent = '';
    showSettingsPage('specialReview');
  } catch (error) {
    message.textContent = error?.message === '취소됨' ? '' : `읽지 못했어요: ${error?.message || error}`;
  }
}
/** A number is doubtful when missing, given twice, or out of the sheet's order (numbers grow down the sheet). */
function reviewDoubts(items) {
  const numbers = items.map(i => i.number);
  return numbers.map((n, i) => !(n > 0) || numbers.indexOf(n) !== i || numbers.lastIndexOf(n) !== i ||
    (i > 0 && numbers[i - 1] > 0 && n <= numbers[i - 1]) || (i + 1 < numbers.length && numbers[i + 1] > 0 && n >= numbers[i + 1]));
}
function renderSpecialReview() {
  if (!specialReview) { showSettingsPage('special'); return; }
  const {tables, dates} = specialState(), items = specialReview.items;
  $('specialReviewMessage').textContent = [
    `${items.length}개 구${specialReview.date ? ` · ${specialReview.date}` : ''}`,
    !specialReview.lined && '표 선을 못 찾아 글 위치로 나눴어요',
    specialReview.merged && '두 장을 합쳤어요',
    items.some(i => i.glare) && '빛 반사가 있는 구는 한 장 더 찍으면 다른 사진에서 읽어요',
    items.some(i => i.number > 0 && reviewOlder(i.number)) && '저장된 표보다 옛 표가 있어요',
    !localData && '지역 자료가 없어 주소는 확인하지 않았어요',
  ].filter(Boolean).join('\n');
  const issues = [];
  const refresh = () => {
    const doubts = reviewDoubts(items);
    const merged = {...tables};
    for (const item of items) if (item.number > 0 && item.text.trim()) merged[item.number] = item.text;
    const overlaps = specialOverlaps(merged, localData);
    items.forEach((item, i) => {
      const {input, status, box, fixes, unsure} = issues[i];
      input.classList.toggle('doubt', doubts[i]);
      const before = item.number > 0 ? tables[item.number] : undefined;
      const older = item.number > 0 && reviewOlder(item.number);
      status.textContent = !(item.number > 0) ? '번호 없음' : older ? `옛 표 (저장된 표 ${dates[item.number]})` : before == null ? '새 구' : before.trim() === item.text.trim() ? '그대로' : '바뀜';
      status.className = older || (before != null && before.trim() !== item.text.trim()) ? 'changed' : '';
      const {problems, missing} = checkSpecial(item.text, localData, specialKept());
      keepButtons(issues[i].keep, missing, refresh);
      box.textContent = [
        doubts[i] && '번호 확인',
        problems.length && `못 읽음: ${problems.join(', ')}`,
        missing.length && `주소 조회 안됨: ${missing.join(', ')}`,
        overlaps.filter(o => o.includes(` ${item.number}구`)).map(o => `겹침: ${o}`).join('\n'),
      ].filter(Boolean).join('\n');
      fixes.textContent = item.fixes.length ? `고침: ${item.fixes.map(([a, b]) => `${a} → ${b}`).join(', ')}` : '';
      unsure.textContent = [item.glare && '반사로 안 보이는 곳이 있어요', item.unsure.length && `흐림: ${item.unsure.join(', ')}`].filter(Boolean).join('\n');
    });
  };
  $('specialReviewList').replaceChildren(...items.map((item, i) => {
    const section = document.createElement('section'), header = document.createElement('header');
    const input = Object.assign(document.createElement('input'), {type: 'text', inputMode: 'numeric', maxLength: 3, value: item.number ?? '', autocomplete: 'off'});
    input.setAttribute('aria-label', '구 번호');
    const status = document.createElement('span');
    header.append(input, Object.assign(document.createElement('b'), {textContent: '구'}), status);
    const area = Object.assign(document.createElement('textarea'), {rows: Math.min(10, Math.max(3, item.text.split('\n').length + 1)), value: item.text, spellcheck: false});
    area.setAttribute('aria-label', `${i + 1}번째 구 주소·건물`);
    const box = Object.assign(document.createElement('p'), {className: 'special-problems'});
    const fixes = Object.assign(document.createElement('p'), {className: 'special-fixes'});
    const unsure = Object.assign(document.createElement('p'), {className: 'special-unsure'});
    const keep = Object.assign(document.createElement('div'), {className: 'keep-buttons'});
    input.oninput = () => { item.number = parseInt(input.value, 10) || null; refresh(); };
    area.oninput = () => { item.text = area.value; refresh(); };
    issues.push({input, status, box, fixes, unsure, keep});
    section.append(header, area, box, keep, fixes, unsure);
    return section;
  }));
  refresh();
}
/** Whether the sheet read is older than the one saved for that 구 (by the dates printed under them). */
function reviewOlder(number) {
  const saved = specialState().dates[number];
  return !!(saved && specialReview?.date && specialReview.date < saved);
}
$('specialReviewSave').onclick = () => {
  const items = specialReview?.items || [];
  const missing = items.findIndex(i => !(i.number > 0) && i.text.trim());
  if (missing >= 0) { $('specialReviewList').children[missing]?.querySelector('input')?.focus(); return; }
  const older = items.filter(i => i.text.trim() && reviewOlder(i.number)).map(i => `${i.number}구`);
  if (older.length && !confirm(`${older.join(', ')}는 저장된 표보다 옛 표예요. 그래도 바꿀까요?`)) return;
  const state = specialState();
  for (const item of items) {
    if (!item.text.trim()) continue;
    state.tables[item.number] = item.text.trim();
    if (specialReview.date) state.dates[item.number] = specialReview.date;
  }
  saveSpecial(state);
  $('specialMessage').textContent = `${items.filter(i => i.text.trim()).length}개 구를 저장했어요`;
  specialReview = null;
  showSorting(); showSettingsPage('special');
};
function renderApartments() {
  const rack = activeRack();
  $('apartmentList').replaceChildren(...(rack?.apartments || []).map((a, i) => {
    const row = document.createElement('button');
    row.append(a.name, Object.assign(document.createElement('span'), {className: 'row-end', textContent: apartmentAddresses(a)[0] || ''}));
    row.onclick = () => { editingApartment = i; showSettingsPage('apartment'); };
    return row;
  }));
  $('addApartment').disabled = !rack;
}
function renderApartment() {
  const rack = activeRack(), a = rack?.apartments?.[editingApartment] || {name: '', main: '', shops: ''};
  $('settingsTitle').textContent = a.name || '아파트 추가';
  $('aptName').value = a.name; $('aptMain').value = a.main || ''; $('aptShops').value = a.shops || '';
  $('deleteApartment').hidden = editingApartment == null;
  // "동별 칸": a 동 ("101", "상가", "전체") and its cell per line; saving writes them into the cells' labels.
  const cells = a.name && rack ? apartmentCells(rack.labels, a.name) : [];
  $('aptTable').replaceChildren();
  for (const [unit, cell] of cells) addUnitLine(unit, cell);
  for (let i = cells.length ? 1 : 2; i > 0; i--) addUnitLine('', '');
}
function addUnitLine(unit, cell) {
  const line = document.createElement('div'), u = document.createElement('input'), c = document.createElement('input');
  line.className = 'apt-line';
  u.placeholder = '동 (101, 상가, 전체)'; u.value = unit; u.setAttribute('aria-label', '동');
  c.placeholder = '칸'; c.value = cell; c.inputMode = 'numeric'; c.setAttribute('aria-label', '칸');
  line.append(u, c); $('aptTable').append(line);
}
$('aptAddUnit').onclick = () => addUnitLine('', '');
$('addApartment').onclick = () => { editingApartment = null; showSettingsPage('apartment'); };
$('saveApartment').onclick = () => {
  const rack = activeRack(), name = $('aptName').value.trim();
  if (!rack || !name) return;
  const apartment = {name, main: $('aptMain').value.trim(), shops: $('aptShops').value.trim()};
  const old = editingApartment != null ? rack.apartments?.[editingApartment] : null;
  const cells = [...$('aptTable').querySelectorAll('.apt-line')].map(l => [l.children[0].value.trim(), parseInt(l.children[1].value, 10)]).filter(([u, c]) => u && c > 0);
  changeRack(rack.id, r => {
    r.apartments = r.apartments || [];
    if (editingApartment != null) r.apartments[editingApartment] = apartment; else r.apartments.push(apartment);
    // A renamed complex leaves its old name's pieces behind: they go too.
    const labels = old && old.name !== name ? assignApartment(r.labels, old.name, []) : r.labels;
    r.labels = assignApartment(labels, name, cells, cellCount(r));
  });
  showSorting(); showSettingsPage('apartments');
};
$('deleteApartment').onclick = () => {
  const rack = activeRack();
  if (!rack || editingApartment == null) return;
  if (!confirm(`${rack.apartments[editingApartment]?.name || '이 아파트'} 설정을 지울까요?`)) return;
  changeRack(rack.id, r => { r.apartments.splice(editingApartment, 1); });
  showSorting(); showSettingsPage('apartments');
};

$('copyAddress').onclick = () => copyText($('addressInput').value, '인식한 주소를 복사했습니다.');
$('copyResult').onclick = () => { if (mapAddress) { void copyText(mapAddress, '변환 주소를 복사했습니다.'); confirmUse(); } };
// The whole result is the copy target: easier than the small icon with one hand.
$('convertedText').onclick = () => $('copyResult').onclick();
$('mapButton').onclick = () => { openMap(); if (mapAddress) confirmUse(); };
// ---- settings: a list of rows; "›" rows open a page of the same dialog, ← (or Esc / back) returns to the list ----
let settingsPage = 'main', settingsBackTo = 'main';
function settingsValues() {
  const region = currentRegion();
  $('regionValue').textContent = regionLine(region) || '설정 안 됨';
  $('alertValue').textContent = alertSummary();
  $('assistValue').textContent = memoryOn() ? '켜짐' : '꺼짐';
  $('offlineValue').textContent = flag(KEYS.offlineMode) ? '켜짐' : '꺼짐';
  $('memoryCount').textContent = `${memory.pairs.size + memory.names.size}개`;
  $('recentLimit').value = recentLimit() || '';
  $('recentMidnight').checked = flag(KEYS.recentMidnight);
  $('recentLines').value = recentLines();
  $('recentCount').textContent = `${recentEntries().length}개`;
  $('apartmentsValue').textContent = `${(activeRack()?.apartments || []).length}곳`;
  sortingValues();
  $('apiValue').textContent = store.get(KEYS.vworld) || store.get(KEYS.kakao) ? '개인 키' : store.get(KEYS.vworldDefault) ? '기본 키' : '설정 안 됨';
}
let mainScroll = 0;
function showSettingsPage(name) {
  const pages = [...document.querySelectorAll('#settingsDialog .settings-page')], page = pages.find(p => p.dataset.page === name) || pages[0];
  // Back to the list returns where it was; a page opened from it starts at the top.
  const from = settingsPage, to = page.dataset.page;
  if (from === 'main' && to !== 'main') mainScroll = $('settingsDialog').scrollTop;
  const scroll = to === from ? $('settingsDialog').scrollTop : to === 'main' ? mainScroll : 0;
  for (const p of pages) p.hidden = p !== page;
  settingsPage = page.dataset.page;
  const main = settingsPage === 'main';
  $('settingsTitle').textContent = page.dataset.title || '설정';
  settingsBackTo = page.dataset.back || 'main';
  $('settingsBack').hidden = main; $('settingsIcon').hidden = !main;
  if (settingsPage === 'feedback') $('feedbackMessage').textContent = '';
  if (settingsPage === 'racks') renderRackList();
  if (settingsPage === 'rack') renderRack(true);
  if (settingsPage === 'assign') renderAssign();
  if (settingsPage === 'import') { $('importText').value = ''; $('importMessage').textContent = ''; }
  if (settingsPage === 'memoryList') renderMemoryList();
  if (settingsPage === 'recentPage') renderRecentPage();
  if (settingsPage === 'apartments') renderApartments();
  if (settingsPage === 'apartment') renderApartment();
  if (settingsPage === 'special') renderSpecial();
  if (settingsPage === 'specialGu') renderSpecialGu();
  if (settingsPage === 'specialCrop') requestAnimationFrame(showSpecialArea);
  if (settingsPage === 'specialReview') renderSpecialReview();
  if (settingsPage === 'specialLearn') renderSpecialLearn();
  settingsValues();
  $('settingsDialog').scrollTop = scroll;
}
function openSettings(page = 'main') {
  $('vworldKey').value = store.get(KEYS.vworld); $('kakaoKey').value = store.get(KEYS.kakao); $('keyMessage').textContent = ''; $('dictionaryMessage').textContent = '';
  $('vworldKey').placeholder = store.get(KEYS.vworldDefault) ? '기본 키 사용 중' : '설정 안 됨';
  $('mapProvider').value = store.get(KEYS.map) || 'naver'; renderButtonSettings();
  showSettingsPage(page);
  $('settingsDialog').showModal(); void loadRegions();
}
for (const button of document.querySelectorAll('#settingsDialog [data-open]')) button.onclick = () => showSettingsPage(button.dataset.open);
$('settingsBack').onclick = () => showSettingsPage(settingsBackTo);
$('settingsDialog').addEventListener('cancel', e => { if (settingsPage !== 'main' && settingsPage !== 'assign') { e.preventDefault(); showSettingsPage(settingsBackTo); } });
$('settingsButton').onclick = () => openSettings(); $('regionButton').onclick = () => openSettings(specialOn() ? 'special' : sortingOn() ? 'racks' : 'region'); $('closeSettings').onclick = () => $('settingsDialog').close();
$('regionProvince').onchange = () => { renderCities(); saveRegion(); };
$('regionCity').onchange = () => { renderGus(); saveRegion(); };
$('regionGu').onchange = () => { renderLocalities(); saveRegion(); };
$('regionLocality').onchange = saveRegion;
$('saveKeys').onclick = () => {
  store.set(KEYS.vworld, $('vworldKey').value.trim()); store.set(KEYS.kakao, $('kakaoKey').value.trim());
  $('keyMessage').textContent = $('vworldKey').value.trim() ? '개인 VWorld 키를 저장했습니다.' : store.get(KEYS.vworldDefault) ? '기본 VWorld 키를 사용합니다.' : 'API 키를 저장했습니다.';
};
$('mapProvider').onchange = () => store.set(KEYS.map, $('mapProvider').value);
$('engine').value = store.get(KEYS.engine) || 'paddle'; $('engine').onchange = () => { store.set(KEYS.engine, $('engine').value); updateScanUi(); };
bindToggle('continuousScan', KEYS.continuous, () => { if (liveCamera() && !scanning && !selected) startScanning(); updateScanUi(); });
// The developer mode lasts one run (off at every launch); three quick taps on the version switch it.
store.set(KEYS.developer, '');
let versionTaps = [];
$('appVersionRow').onclick = () => {
  const now = Date.now();
  versionTaps = [...versionTaps.filter(t => now - t < 1500), now];
  if (versionTaps.length < 3) return;
  versionTaps = [];
  store.set(KEYS.developer, developerMode() ? '' : '1');
  $('cacheMessage').textContent = developerMode() ? '개발자 모드를 켰습니다.' : '개발자 모드를 껐습니다.';
  diag.render();
};
// "변환 알림": both alerts are on until switched off; a browser that cannot vibrate (iPhone) shows only the sound switch.
for (const [id, key] of [['alertVibration', KEYS.alertVibrationOff], ['alertSound', KEYS.alertSoundOff]]) {
  $(id).checked = !flag(key);
  $(id).onchange = () => { store.set(key, $(id).checked ? '' : '1'); settingsValues(); };
}
/** The row's value: "진동 · 소리", "진동", "소리" or "꺼짐". */
function alertSummary() {
  const on = [navigator.vibrate && !flag(KEYS.alertVibrationOff) ? '진동' : '', !flag(KEYS.alertSoundOff) ? '소리' : ''].filter(Boolean);
  return on.length ? on.join(' · ') : '꺼짐';
}
$('alertVibrationRow').hidden = !navigator.vibrate;
$('memoryToggle').checked = memoryOn();
$('memoryToggle').onchange = () => { store.set(KEYS.memoryOff, $('memoryToggle').checked ? '' : '1'); settingsValues(); };
$('clearMemory').onclick = () => { if (!confirm('기억한 이름과 고친 글자를 모두 지울까요?')) return; memory.clear(); store.set(KEYS.memory, ''); $('memoryMessage').textContent = '기억을 지웠습니다.'; };
// Keep the screen on while the app is in front (mail in the other hand); the browser releases it when hidden.
let wakeLock = null;
async function keepAwake() {
  if (wakeLock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } catch {}
}
document.addEventListener('visibilitychange', keepAwake);
addEventListener('pointerdown', keepAwake, {passive: true});
void keepAwake();
// "의견 보내기" (a settings page): the text, a contact if the user leaves one and the app description go to the
// feedback form, nothing else. The open chat link sits under it.
const FEEDBACK_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdc_SGkk0MCH3nE05VGCSXsT0bUU2O7EC75uylUyge7TiA1Cw/formResponse';
$('sendFeedback').onclick = async () => {
  const text = $('feedbackText').value.trim().slice(0, 1000), contact = $('feedbackContact').value.trim().slice(0, 100);
  if (!text) { $('feedbackMessage').textContent = '의견을 입력해 주세요.'; return; }
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const info = `도로명변환기 웹 ${APP_VERSION} · ${standalone ? '홈 화면 앱' : '브라우저'} · ${navigator.userAgent}`.slice(0, 300);
  $('sendFeedback').disabled = true;
  try {
    if (!online()) throw new Error('offline');
    // The form answers another site, so the reply cannot be read: an accepted request is taken as sent.
    const fields = {'entry.166744206': text, 'entry.187592757': info};
    if (contact) fields['entry.1726801074'] = contact;
    await fetch(FEEDBACK_FORM, {method: 'POST', mode: 'no-cors', body: new URLSearchParams(fields)});
    $('feedbackText').value = ''; $('feedbackContact').value = ''; $('settingsDialog').close(); setStatus('의견을 보냈습니다.');
  } catch { $('feedbackMessage').textContent = '보내지 못했습니다. 인터넷 연결을 확인해 주세요.'; }
  $('sendFeedback').disabled = false;
};
store.set(KEYS.offline, ''); // the manual offline mode was removed; never leave an old setting active
$('checkDictionary').onclick = () => updateDictionary(true);
// ---- "업데이트 내역": once on the first opening after an update (never on a first visit), and from the settings ----
function showWhatsNew() {
  const body = $('whatsNewBody');
  body.replaceChildren();
  let list = null;
  const inline = (parent, text) => text.split('**').forEach((part, i) => parent.append(i % 2 ? Object.assign(document.createElement('b'), {textContent: part}) : part));
  for (const line of WHATS_NEW.split('\n').map(l => l.trim())) {
    // A "##" title is the dialog's own; ">" lines are notes for the release page only.
    if (!line || line.startsWith('## ') || line.startsWith('>')) continue;
    if (line.startsWith('### ')) { list = null; body.append(Object.assign(document.createElement('h3'), {textContent: line.slice(4)})); continue; }
    if (line.startsWith('- ')) { list ??= body.appendChild(document.createElement('ul')); inline(list.appendChild(document.createElement('li')), line.slice(2)); continue; }
    list = null; inline(body.appendChild(document.createElement('p')), line);
  }
  $('whatsNewTitle').textContent = `v${APP_VERSION} 업데이트 내역`;
  $('whatsNewDialog').showModal();
}
$('whatsNewButton').onclick = () => { $('settingsDialog').close(); showWhatsNew(); };
$('closeWhatsNew').onclick = $('okWhatsNew').onclick = () => $('whatsNewDialog').close();
{
  // Before this existed nothing was recorded: a visitor who used the app before is no first visit.
  const seen = store.get(KEYS.seenVersion), returning = [KEYS.vworldDefault, KEYS.dictionaryChecked, KEYS.memory, KEYS.region].some(store.get);
  store.set(KEYS.seenVersion, APP_VERSION);
  if (WHATS_NEW.trim() && (seen ? seen !== APP_VERSION : returning)) showWhatsNew();
}

// ---- "순로구분": which rack cell a converted address goes into (대구분). Several racks may be kept (내 구역, a
// round covered for a colleague), one in use; each is named, exported as text and imported back (the app reads the
// same text). Same rules as the Android app, in sorting.mjs. Kept in this browser only. ----
// sortingSource: the text the shown result was read from (the camera's frame then, or what was typed): its 동 places
// the letter, not whatever the camera reads afterwards (as on Android).
let sortingSource = '', shownResult = null, lastCell = null, cellSeenAt = null, editingRack = null, editingCell = 1, rackResizing = false, rackGuideOpen = null, assignPieceText = null;
function sortingState() {
  try {
    const s = JSON.parse(store.get(KEYS.sorting) || '{}');
    return {enabled: !!s.enabled, active: s.active || null, changeSound: !!s.changeSound, racks: Array.isArray(s.racks) ? s.racks : []};
  } catch { return {enabled: false, active: null, changeSound: false, racks: []}; }
}
const saveSorting = state => store.set(KEYS.sorting, JSON.stringify(state));
/** "통상구: 내 구역": the 시·군·구 the rack was made in, then its name. */
function rackTitle(rack) { return rack.district ? `${rack.district}: ${rack.name}` : rack.name; }
const sortingOn = () => sortingState().enabled || specialOn();

// ---- "특수실": the room's 구 and their 구분표 (read from a photo, corrected by hand), as on Android
// (special-room.mjs). Kept in this browser only. One mode at a time: 변환기, 순로구분 or 특수실. ----
function specialState() {
  try {
    const s = JSON.parse(store.get(KEYS.special) || '{}');
    return {enabled: !!s.enabled, tables: s.tables && typeof s.tables === 'object' ? s.tables : {}, dates: s.dates && typeof s.dates === 'object' ? s.dates : {},
      learned: Array.isArray(s.learned) ? s.learned.filter(l => l && l.text && l.cell > 0) : [], kept: Array.isArray(s.kept) ? s.kept : []};
  } catch { return {enabled: false, tables: {}, dates: {}, learned: [], kept: []}; }
}
const saveSpecial = state => store.set(KEYS.special, JSON.stringify(state));
/** The table entries kept although the region's data does not have them ("원곡성당길", a road since renamed). */
const specialKept = () => new Set(specialState().kept);
const specialOn = () => specialState().enabled;
const appMode = () => (specialOn() ? 'special' : sortingState().enabled ? 'sorting' : 'converter');
const activeRack = (state = sortingState()) => state.racks.find(r => r.id === state.active) || state.racks[0] || null;
function changeRack(id, change) { const state = sortingState(), rack = state.racks.find(r => r.id === id); if (rack) { change(rack); saveSorting(state); } }
/** A new rack, named; a name already used gets "(2)", so an imported rack never replaces one. */
function addRack(name, from = {}) {
  const state = sortingState(), base = String(name || '').trim() || `구분대 ${state.racks.length + 1}`;
  let unique = base;
  for (let n = 2; state.racks.some(r => r.name === unique); n++) unique = `${base} (${n})`;
  const rack = {columns: 0, rows: 0, labels: {}, priority: PRIORITY.ROAD, outside: null, ...from, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: unique, district: currentRegion().district || ''};
  state.racks.push(rack); state.active = rack.id; saveSorting(state);
  return rack;
}
const roadForm = r => (r.recognizedKind === Kind.ROAD ? r.recognizedAddress : r.convertedAddress);
const parcelForm = r => (r.recognizedKind === Kind.ROAD ? r.convertedAddress : r.recognizedAddress);
const preferredForm = (r, rack) => (rack?.priority === PRIORITY.PARCEL ? parcelForm(r) : roadForm(r));
const cellTone = cell => (cell % 2 ? 'odd' : 'even');
function cellText(cell, tail = '') {
  return [document.createTextNode(String(cell)), Object.assign(document.createElement('small'), {textContent: `칸${tail}`})];
}

/**
 * The cell card over the converted address: "9칸" large in the cell's color (odd and even cells alternate, so
 * moving on to the next cell always changes the color). `fresh` (a letter just read): a cell other than the last
 * letter's deepens the card for a moment and the number pulses either way. Returns whether the cell changed.
 */
/**
 * 49 · 54: in sorting mode the cell card is the first thing under the camera and the recognition candidates come right
 * after it, so neither is below the fold on a small phone; otherwise both go back to their places.
 */
const sortingHome = {card: null, candidates: null};
function placeSortingCard(top) {
  const card = $('sortingCard'), candidates = $('candidatePanel'), scroll = $('informationScroll');
  sortingHome.card ??= {parent: card.parentNode, next: card.nextSibling};
  sortingHome.candidates ??= {parent: candidates.parentNode, next: candidates.nextSibling};
  if (top) {
    const first = scroll.querySelector('section.field');
    if (card.parentNode !== scroll) { scroll.insertBefore(card, first); scroll.insertBefore(candidates, first); card.classList.add('top'); }
  } else if (card.parentNode === scroll) {
    sortingHome.card.parent.insertBefore(card, sortingHome.card.next); sortingHome.candidates.parent.insertBefore(candidates, sortingHome.candidates.next);
    card.classList.remove('top');
  }
}
/** 50: an address not found says so, large, where the cell would be (and nowhere else). */
function showNoAddress() {
  const card = $('sortingCard'), cell = $('sortingCell');
  placeSortingCard(true);
  cell.textContent = '주소 없음'; cell.removeAttribute('aria-label'); cell.onclick = null; cell.hidden = false;
  card.className = 'sorting-card not-mine state top';
  $('sortingAssign').hidden = true;
}
function showSorting(fresh = false) {
  const card = $('sortingCard'), cell = $('sortingCell'), assign = $('sortingAssign'), state = sortingState(), r = shownResult;
  const special = specialOn(), on = state.enabled || special;
  placeSortingCard(on);
  $('appTitle').textContent = special ? '특수실' : on ? '순로구분' : '도로명변환기';
  showRegion();
  // 특수실 needs no converted address: what was read on the letter is looked up in the tables as it is.
  const direct = special ? specialOverride || (r || !(latestRaw.length || lastOcr || $('addressInput').value.trim()) ? null : specialVerdict(null)) : null;
  if (r && !specialOverride) directKey = null;
  if (!on || (!r && !direct?.cell && !direct?.reason)) { card.className = on ? 'top' : ''; cell.hidden = true; assign.hidden = true; return false; }
  const rack = special ? null : activeRack(state);
  const source = `${sortingSource}\n${$('addressInput').value}\n${$('detailText').textContent}`;
  const verdict = special ? direct || specialVerdict(r)
    : rack ? locate(rack, roadForm(r), parcelForm(r), source) : {state: 'notConfigured'};
  shownSpecial = special ? verdict : null;
  cell.onclick = null;
  let tone;
  if (verdict.cell && special) {
    tone = cellTone(verdict.cell);
    cell.replaceChildren(document.createTextNode(String(verdict.cell)), Object.assign(document.createElement('small'), {textContent: '구'}));
    // What chose it, and another 구 the letter also fits (an address of one, a name of another).
    const why = [verdict.by, verdict.others?.length ? `또는 ${verdict.others.map(o => `${o.cell}구 (${o.by})`).join(', ')}` : ''].filter(Boolean).join(' · ');
    if (why) cell.append(Object.assign(document.createElement('span'), {className: 'cell-why', textContent: why}));
    cell.setAttribute('aria-label', `${verdict.cell}구`);
  } else if (verdict.cell) {
    tone = cellTone(verdict.cell);
    cell.replaceChildren(...cellText(verdict.cell, verdict.outside ? ' 구역 밖' : ''));
    if (verdict.apartment) cell.append(Object.assign(document.createElement('span'), {className: 'cell-apartment', textContent: [verdict.apartment, verdict.unit].filter(Boolean).join(' ')}));
    cell.setAttribute('aria-label', `${verdict.cell}번 칸${verdict.outside ? ' (구역 밖)' : ''}`);
  } else {
    tone = {notMine: 'not-mine', unassigned: 'unassigned'}[verdict.state] || 'setup';
    cell.textContent = special ? (verdict.state === 'notMine' ? '구 없음' : '구수 편집 ›')
      : {notMine: '구역 아님', unassigned: '칸 미지정'}[verdict.state] || '구분대 설정 ›';
    if (special && verdict.reason) cell.append(Object.assign(document.createElement('span'), {className: 'cell-why', textContent: verdict.reason}));
    cell.removeAttribute('aria-label');
    if (verdict.state === 'notConfigured') {
      cell.onclick = () => { if (special) openSettings('special'); else if (rack) { editingRack = rack.id; openSettings('rack'); } else openSettings('racks'); };
    }
  }
  card.className = `sorting-card ${tone}${verdict.cell ? '' : ' state'}${card.parentNode === $('informationScroll') ? ' top' : ''}`;
  cell.hidden = false;
  assign.textContent = special ? '구 바꾸기' : '칸 지정';
  assign.hidden = special ? verdict.state === 'notConfigured' : verdict.state === 'notConfigured' || (verdict.cell && !verdict.outside);
  if (!fresh || !verdict.cell) return false;
  const signal = cellSignal(lastCell, verdict.cell);
  lastCell = verdict.cell;
  // The same cell again pulses twice, so a letter for the same cell still shows it was read.
  const pulse = signal === 'again' ? 'again' : 'pulse';
  cell.classList.remove('pulse', 'again'); void cell.offsetWidth; cell.classList.add(pulse);
  if (signal !== 'again') { card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash'); }
  return signal === 'changed';
}

/**
 * Continuous scan: the cell fades while the camera no longer sees its letter (the next one not read yet). Only a
 * letter the camera has seen fades: an address typed in stays.
 */
/**
 * 특수실, a live frame: with no address shown, the letter's 구 straight from what was read; with one shown, a frame
 * of another letter whose name or address chooses a 구 (no address to convert, as "신길동 남안산IC") shows that 구.
 */
function specialFrame(raw) {
  if (!shownResult) { showSpecialDirect(); return; }
  if (selected && raw.some(c => !c.manualOnly && isSameAddressFamily(c, selected))) { if (specialOverride) { specialOverride = null; showSorting(); } return; }
  const v = specialVerdict(null);
  if (!v.cell || (specialOverride && specialOverride.cell === v.cell)) return;
  specialOverride = v;
  $('sortingCard').classList.remove('stale');
  showSorting(true);
}
function fadeUnseenCell(raw, now) {
  const card = $('sortingCard');
  if (!sortingOn() || !shownResult || !selected) { card.classList.remove('stale'); return; }
  if (raw.some(c => !c.manualOnly && isSameAddressFamily(c, selected))) { cellSeenAt = now; card.classList.remove('stale'); return; }
  card.classList.toggle('stale', cellSeenAt !== null && staleCell(cellSeenAt, now));
}
/**
 * 특수실: the 구 for what was read, from the converted address (r) or straight from the letter. With r, its two forms
 * are the address (other addresses read, as a sender's, are not); names are looked for in the text either way.
 */
let shownSpecial = null, specialOverride = null, directKey = null;
function specialVerdict(r) {
  const s = specialState(), typed = $('addressInput').value;
  const read = r ? sortingSource : lastOcr?.text || '';
  const found = r ? [] : [...latestRaw.filter(c => !c.manualOnly).map(c => c.text), typed];
  const input = {roads: [r && roadForm(r), ...found].filter(Boolean), parcels: [r && parcelForm(r), ...found].filter(Boolean),
    texts: [read, typed, $('detailText').textContent], buildingName: r?.buildingName || '', readAddresses: !r};
  return judgeSpecial(s.tables, input, {data: localData, kept: new Set(s.kept), learned: s.learned});
}
/** A letter read with no address converted (yet): its 구 from what was read, shown when it changes. */
function showSpecialDirect() {
  if (!specialOn() || shownResult) return;
  const v = specialVerdict(null), key = v.cell ?? v.reason ?? null;
  if (!v.cell && !v.reason) shownSpecial = null;
  if (key === directKey) return;
  directKey = key;
  showSorting(!!v.cell);
}
/** The correction to remember for this letter: the address as read, else the name that chose its 구, else its first line. */
function learnText() {
  const r = shownResult;
  if (r) { const f = sortingAddressOf(roadForm(r)) || sortingAddressOf(parcelForm(r)); if (f) return f; }
  if (shownSpecial?.by && !/\d/.test(shownSpecial.by)) return shownSpecial.by;
  for (const t of [...latestRaw.map(c => c.text), $('addressInput').value]) { const f = sortingAddressOf(t); if (f) return f; }
  return (lastOcr?.text || $('addressInput').value).split('\n').map(l => l.trim()).find(Boolean) || '';
}
function sortingAddressOf(text) {
  const parts = parseParts(extract(text || '') ?? text ?? '');
  return parts?.number != null ? `${parts.name} ${parts.mountain ? '산' : ''}${parts.number}` : '';
}
function renderSpecialLearn() {
  const {tables, learned} = specialState();
  const numbers = [...new Set([...Object.keys(tables).map(Number), ...learned.map(l => +l.cell)])].sort((a, b) => a - b);
  $('specialLearnCells').replaceChildren(...numbers.map(n => {
    const b = Object.assign(document.createElement('button'), {textContent: `${n}구`, className: shownSpecial?.cell === n ? 'chosen' : ''});
    b.onclick = () => {
      const text = $('specialLearnText').value.trim();
      if (!text) { $('specialLearnText').focus(); return; }
      const state = specialState();
      state.learned = [{text, cell: n}, ...state.learned.filter(l => l.text !== text)];
      saveSpecial(state); specialOverride = null; directKey = null;
      $('settingsDialog').close(); showSorting(true); setStatus(`${text} → ${n}구로 기억했어요`);
    };
    return b;
  }));
}
$('sortingAssign').onclick = () => {
  if (specialOn()) { $('specialLearnText').value = learnText(); openSettings('specialLearn'); return; }
  const rack = activeRack(), text = shownResult && rack ? piece(preferredForm(shownResult, rack)) : null;
  if (!text) return;
  assignPieceText = text; openSettings('assign');
};

function sortingValues() {
  const state = sortingState(), rack = activeRack(state);
  $('appMode').value = appMode();
  $('specialValue').textContent = `${Object.keys(specialState().tables).length}개 구`;
  $('rackValue').textContent = rack ? `${rackTitle(rack)}${configured(rack) ? ` · ${rack.columns}×${rack.rows}` : ''}` : '설정 안 됨';
  $('rackListValue').textContent = `${state.racks.length}개`;
  $('sortingPriority').value = rack?.priority || PRIORITY.ROAD;
  $('sortingOutside').value = rack?.outside || '';
  $('sortingChangeSound').checked = state.changeSound;
}
$('appMode').onchange = () => {
  const mode = $('appMode').value, state = sortingState(), special = specialState();
  state.enabled = mode === 'sorting'; saveSorting(state);
  special.enabled = mode === 'special'; saveSpecial(special);
  // 48: both read letter after letter, so continuous scan comes on with them (it can be turned off again).
  if (mode !== 'converter' && !continuousScan()) { store.set(KEYS.continuous, '1'); $('continuousScan').checked = true; if (liveCamera() && !scanning && !selected) startScanning(); updateScanUi(); }
  showSorting();
  // Switched on with nothing to go by: straight to making it.
  if (mode === 'sorting' && !activeRack()) { editingRack = addRack('내 구역').id; showSettingsPage('rack'); }
  if (mode === 'special' && !Object.keys(special.tables).length) showSettingsPage('special');
};
$('openImportFromSorting').onclick = () => showSettingsPage('import');
$('exportActiveRack').onclick = async () => {
  const rack = activeRack();
  if (!rack) { $('sortingExportMessage').textContent = '구분대가 없습니다.'; return; }
  const text = exportText(rack);
  try {
    if (navigator.share) await navigator.share({title: rack.name, text});
    else { await navigator.clipboard.writeText(text); $('sortingExportMessage').textContent = '복사했습니다. 메모나 카톡에 붙여 넣어 두세요.'; }
  } catch (e) {
    if (e?.name === 'AbortError') return;
    try { await navigator.clipboard.writeText(text); $('sortingExportMessage').textContent = '복사했습니다.'; } catch { $('sortingExportMessage').textContent = '내보내지 못했습니다.'; }
  }
};
$('sortingPriority').onchange = () => { const rack = activeRack(); if (rack) changeRack(rack.id, r => { r.priority = $('sortingPriority').value; }); };
$('sortingOutside').onchange = () => {
  const rack = activeRack(), value = parseInt($('sortingOutside').value, 10);
  if (rack) changeRack(rack.id, r => { r.outside = value >= 1 && value <= cellCount(r) ? value : null; });
  sortingValues();
};
$('sortingChangeSound').onchange = () => { const state = sortingState(); state.changeSound = $('sortingChangeSound').checked; saveSorting(state); };

function renderRackList() {
  const state = sortingState(), active = activeRack(state);
  $('rackList').replaceChildren(...state.racks.map(rack => {
    const row = document.createElement('div'), pick = document.createElement('button'), edit = document.createElement('button');
    row.className = 'rack-row';
    pick.className = `rack-pick${rack === active ? ' active' : ''}`;
    pick.setAttribute('aria-pressed', String(rack === active));
    pick.append(rackTitle(rack), Object.assign(document.createElement('small'), {textContent: configured(rack) ? `${rack.columns}×${rack.rows} · ${filledCount(rack)}칸` : '크기 설정 전'}));
    pick.onclick = () => { const s2 = sortingState(); s2.active = rack.id; saveSorting(s2); renderRackList(); showSorting(); };
    edit.className = 'secondary'; edit.textContent = '편집';
    edit.setAttribute('aria-label', `${rackTitle(rack)} 편집`);
    edit.onclick = () => { editingRack = rack.id; showSettingsPage('rack'); };
    row.append(pick, edit);
    return row;
  }));
}
$('newRack').onclick = () => { editingRack = addRack('').id; showSettingsPage('rack'); showSorting(); };
$('openImport').onclick = () => showSettingsPage('import');

const rackInEdit = () => sortingState().racks.find(r => r.id === editingRack) || null;
function renderRack(load) {
  const rack = rackInEdit();
  if (!rack) { showSettingsPage('racks'); return; }
  $('settingsTitle').textContent = rackTitle(rack);
  if (load) {
    $('rackName').value = rack.name; rackResizing = false; rackGuideOpen = null; editingCell = 1;
    $('rackColumns').value = rack.columns || ''; $('rackRows').value = rack.rows || '';
    $('rackSizeMessage').textContent = ''; $('exportMessage').textContent = ''; $('cellMessage').textContent = '';
  }
  const ok = configured(rack), filled = filledCount(rack), open = rackGuideOpen ?? filled === 0;
  $('rackSizeSummary').hidden = !ok || rackResizing; $('rackSizeRow').hidden = ok && !rackResizing;
  $('rackSizeText').textContent = ok ? `${rack.columns} × ${rack.rows}` : '';
  $('rackGuideBody').hidden = !open; $('rackGuideTitle').textContent = `적는 법${open ? '' : '  ›'}`;
  $('rackCells').hidden = !ok;
  if (!ok) return;
  editingCell = Math.min(Math.max(editingCell, 1), cellCount(rack));
  $('rackCount').textContent = `${cellCount(rack)}칸 중 ${filled}칸`;
  $('rackBar').style.width = `${Math.round(filled / cellCount(rack) * 100)}%`;
  renderGrid($('rackGrid'), rack, editingCell, chooseCell);
  $('cellEditor').className = `cell-editor ${cellTone(editingCell)}`;
  $('cellTitle').replaceChildren(...cellText(editingCell));
  $('cellTitle').setAttribute('aria-label', `${editingCell}번 칸`);
  $('cellLabel').setAttribute('aria-label', `${editingCell}번 칸 주소`);
  if (load || $('cellLabel').dataset.cell !== String(editingCell)) { $('cellLabel').value = rack.labels?.[editingCell] || ''; $('cellLabel').dataset.cell = String(editingCell); }
  $('cellPrevious').disabled = editingCell <= 1;
  renderChips();
}
/** Numbers only (a 6×6 rack leaves no room for text): cells with addresses in their color, the chosen one outlined. */
function renderGrid(grid, rack, chosen, choose) {
  // A cell never narrower than a finger: with many columns the grid scrolls sideways.
  grid.style.gridTemplateColumns = `repeat(${rack.columns}, minmax(44px, 1fr))`;
  grid.replaceChildren(...Array.from({length: cellCount(rack)}, (_, i) => {
    const cell = i + 1, label = String(rack.labels?.[cell] || '').trim(), button = document.createElement('button');
    button.textContent = String(cell);
    button.className = [label ? cellTone(cell) : '', cell === chosen ? 'chosen' : ''].filter(Boolean).join(' ');
    button.style.setProperty('--cell-accent', cell % 2 ? '#23407A' : '#16794C');
    button.setAttribute('aria-label', `${cell}번 칸${label ? `, ${label}` : ''}`);
    button.onclick = () => choose(cell);
    return button;
  }));
}
function renderChips() {
  const {entries, problems, apartments} = parseRackLabel($('cellLabel').value, rackInEdit());
  $('cellChips').replaceChildren(...apartments.map(a => Object.assign(document.createElement('span'), {textContent: describeApartment(a)})),
    ...entries.map(e => Object.assign(document.createElement('span'), {textContent: describeEntry(e)})),
    ...problems.map(p => Object.assign(document.createElement('span'), {className: 'problem', textContent: `읽지 못함 · ${p}`})));
}
/** Saves the chosen cell's addresses; the same address written just as narrowly in another cell is told. */
function saveCell() {
  const rack = rackInEdit();
  if (!rack || !configured(rack)) return false;
  const text = $('cellLabel').value.trim(), cell = editingCell;
  const others = overlaps(rack, cell, text);
  changeRack(rack.id, r => { r.labels = r.labels || {}; if (text) r.labels[cell] = text; else delete r.labels[cell]; });
  $('cellMessage').textContent = others.length ? `${others.join(', ')}칸과 겹칩니다` : '';
  return true;
}
function chooseCell(cell) {
  if (cell === editingCell) return;
  saveCell(); editingCell = cell; renderRack(false);
  // The box of the cell just chosen comes into view (it is below the grid).
  $('cellEditor').scrollIntoView({block: 'nearest', behavior: 'smooth'});
}
$('cellLabel').oninput = renderChips;
$('cellNext').onclick = () => {
  if (!saveCell()) return;
  const rack = rackInEdit();
  if (editingCell < cellCount(rack)) editingCell++; else $('cellMessage').textContent ||= '저장했습니다';
  renderRack(false);
};
$('cellPrevious').onclick = () => { if (saveCell() && editingCell > 1) { editingCell--; renderRack(false); } };
$('rackGuideTitle').onclick = () => { rackGuideOpen = $('rackGuideBody').hidden; renderRack(false); };
$('rackResize').onclick = () => { rackResizing = true; renderRack(false); };
$('rackApply').onclick = () => {
  const columns = parseInt($('rackColumns').value, 10), rows = parseInt($('rackRows').value, 10);
  if (!(columns >= 1 && columns <= 12 && rows >= 1 && rows <= 12)) { $('rackSizeMessage').textContent = '가로·세로는 1~12칸'; return; }
  const before = rackInEdit();
  // 57: cells are numbered from the top left, so another size moves every label to another place.
  if (before && configured(before) && filledCount(before) > 0 && (before.columns !== columns || before.rows !== rows) &&
    !confirm('칸 번호는 왼쪽 위부터 매겨서, 크기를 바꾸면 적어 둔 칸이 다른 자리로 가요. 바꿀까요?')) return;
  changeRack(editingRack, r => { r.columns = columns; r.rows = rows; });
  rackResizing = false; $('rackSizeMessage').textContent = ''; renderRack(false); showSorting();
};
$('rackName').onchange = () => {
  const name = $('rackName').value.trim();
  if (name) changeRack(editingRack, r => { r.name = name; });
  $('settingsTitle').textContent = rackInEdit() ? rackTitle(rackInEdit()) : ''; showSorting();
};
$('exportRack').onclick = async () => {
  saveCell();
  const text = exportText(rackInEdit());
  try {
    if (navigator.share) await navigator.share({title: rackInEdit().name, text});
    else { await navigator.clipboard.writeText(text); $('exportMessage').textContent = '복사했습니다. 메모나 카톡에 붙여 넣어 두세요.'; }
  } catch (e) {
    if (e?.name === 'AbortError') return;
    try { await navigator.clipboard.writeText(text); $('exportMessage').textContent = '복사했습니다. 메모나 카톡에 붙여 넣어 두세요.'; } catch { $('exportMessage').textContent = '내보내지 못했습니다.'; }
  }
};
$('deleteRack').onclick = () => {
  const rack = rackInEdit();
  if (!rack || !confirm(`${rackTitle(rack)}을(를) 지울까요?`)) return;
  const state = sortingState();
  state.racks = state.racks.filter(r => r.id !== rack.id);
  if (state.active === rack.id) state.active = state.racks[0]?.id || null;
  saveSorting(state); showSorting(); showSettingsPage('racks');
};
$('importText').oninput = () => {
  const read = importText($('importText').value);
  $('importMessage').textContent = !$('importText').value.trim() ? '' : !read ? '도로명변환기 구분대 글이 아닙니다.'
    : `${read.rack.name} · ${read.rack.columns}×${read.rack.rows} · ${filledCount(read.rack)}칸을 불러옵니다.${read.problems.length ? ` 읽지 못한 줄 ${read.problems.length}개` : ''}`;
};
$('importConfirm').onclick = () => {
  const read = importText($('importText').value);
  if (!read) { $('importMessage').textContent = '도로명변환기 구분대 글이 아닙니다.'; return; }
  addRack(read.rack.name, read.rack);
  showSorting(); showSettingsPage('racks');
};
// ---- "아파트 지정": a long press then a drag over the rack's cells picks several; the apartment's 동 are spread over them ----
let pickTimer = null, picking = null, pickFrom = null, pickCells = [], swallowClick = false;
const rackGridCell = (x, y) => { const b = document.elementFromPoint(x, y)?.closest('#rackGrid button'); return b ? [...$('rackGrid').children].indexOf(b) + 1 : 0; };
const paintPicked = () => [...$('rackGrid').children].forEach((b, i) => b.classList.toggle('picked', !!picking?.has(i + 1)));
function pickDown(x, y) {
  const cell = rackGridCell(x, y);
  if (!cell) return;
  pickFrom = {x, y}; clearTimeout(pickTimer);
  pickTimer = setTimeout(() => { picking = new Set([cell]); navigator.vibrate?.(20); paintPicked(); }, 450);
}
function pickMove(x, y, e) {
  if (picking) { e.preventDefault(); const cell = rackGridCell(x, y); if (cell && !picking.has(cell)) { picking.add(cell); paintPicked(); } }
  else if (pickFrom && Math.hypot(x - pickFrom.x, y - pickFrom.y) > 10) { clearTimeout(pickTimer); pickFrom = null; }
}
function pickUp(e) {
  clearTimeout(pickTimer); pickFrom = null;
  if (!picking) return;
  e?.preventDefault();
  const cells = [...picking].sort((a, b) => a - b);
  picking = null; paintPicked(); swallowClick = true; setTimeout(() => { swallowClick = false; }, 400);
  openPick(cells);
}
function pickCancel() { clearTimeout(pickTimer); pickFrom = null; picking = null; paintPicked(); }
{
  const grid = $('rackGrid');
  grid.addEventListener('touchstart', e => pickDown(e.touches[0].clientX, e.touches[0].clientY), {passive: true});
  grid.addEventListener('touchmove', e => pickMove(e.touches[0].clientX, e.touches[0].clientY, e), {passive: false});
  grid.addEventListener('touchend', pickUp);
  grid.addEventListener('touchcancel', pickCancel);
  grid.addEventListener('mousedown', e => { if (e.button === 0) pickDown(e.clientX, e.clientY); });
  window.addEventListener('mousemove', e => { if (pickFrom || picking) pickMove(e.clientX, e.clientY, e); });
  window.addEventListener('mouseup', e => { if (pickFrom || picking) pickUp(e); });
  grid.addEventListener('contextmenu', e => e.preventDefault());
  grid.addEventListener('click', e => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); swallowClick = false; } }, true);
}
function openPick(cells) {
  saveCell();
  pickCells = cells;
  $('pickName').value = ''; $('pickMain').value = ''; $('pickUnits').value = ''; $('pickMessage').textContent = '';
  showSettingsPage('pick');
  $('pickCells').textContent = `${cells.join('·')}칸`;
  $('pickChips').replaceChildren(...(rackInEdit()?.apartments || []).map(a => {
    const chip = Object.assign(document.createElement('button'), {type: 'button', textContent: a.name});
    chip.onclick = () => { $('pickName').value = a.name; renderPick(); };
    return chip;
  }));
  renderPick();
}
const pickKnown = () => (rackInEdit()?.apartments || []).find(a => a.name === $('pickName').value.trim());
function renderPick() {
  const name = $('pickName').value.trim();
  $('pickMainGroup').hidden = !name || !!pickKnown();
  const byCell = new Map();
  for (const [unit, cell] of spreadUnits(apartmentUnits($('pickUnits').value), pickCells)) byCell.set(cell, [...(byCell.get(cell) || []), unit]);
  $('pickPreview').textContent = [...byCell].map(([cell, list]) => list[0] === '전체' ? `${cell}칸 ${name} 전체` : `${cell}칸 ${list.join('·')}`).join('\n');
}
for (const id of ['pickName', 'pickUnits']) $(id).oninput = () => { $('pickMessage').textContent = ''; renderPick(); };
$('pickSave').onclick = () => {
  const rack = rackInEdit(), name = $('pickName').value.trim(), main = $('pickMain').value.trim(), unitList = apartmentUnits($('pickUnits').value);
  if (!rack) return;
  const problem = !name ? '아파트 이름을 적어 주세요' : !pickKnown() && !main ? '새 아파트는 본주소가 필요해요' : !unitList.length && pickCells.length > 1 ? '여러 칸에는 동을 적어 주세요' : '';
  if (problem) { $('pickMessage').textContent = problem; return; }
  const known = !!pickKnown();
  changeRack(rack.id, r => {
    if (!known) r.apartments = [...(r.apartments || []), {name, main, shops: ''}];
    r.labels = placeApartment(r.labels, name, pickCells, unitList, cellCount(r));
  });
  const keep = editingCell;
  showSettingsPage('rack'); editingCell = keep; renderRack(false); showSorting();
  $('cellMessage').textContent = `${name} 지정했습니다`;
};

function renderAssign() {
  const rack = activeRack();
  $('assignPiece').textContent = assignPieceText || '';
  if (!rack || !configured(rack)) { $('assignGrid').replaceChildren(); return; }
  renderGrid($('assignGrid'), rack, 0, cell => {
    changeRack(rack.id, r => { r.labels = r.labels || {}; const old = String(r.labels[cell] || '').trim(); r.labels[cell] = old ? `${old}, ${assignPieceText}` : assignPieceText; });
    $('settingsDialog').close(); showSorting(); setStatus(`${cell}칸에 넣었습니다`);
  });
}
showSorting();

// ---- "내 지역 주소 자료": the default region's 시·군·구 file (public road address data, served with the app), kept in
// this browser so its addresses convert without the address servers. Taken again when the region changes. ----
const LOCAL_CACHE = 'roadname-local';
const localMeta = () => { try { return JSON.parse(store.get(KEYS.local) || 'null'); } catch { return null; } };
function localValues() {
  const meta = localMeta();
  // The district and the month of the data taken, chosen or found by itself alike.
  $('localDataValue').textContent = meta ? `${meta.district} · ${meta.version.slice(0, 4)}.${meta.version.slice(4)}` : '받기';
}
/**
 * No region chosen: the 시·군·구 most of the lately converted addresses are in (3 or more of the last 20 different
 * addresses) is taken by itself, and followed when the round moves. A chosen region always comes first.
 */
function noteDistrict(r) {
  let recent = [];
  try { recent = JSON.parse(store.get(KEYS.recent) || '[]'); } catch {}
  store.set(KEYS.recent, JSON.stringify(rememberDistrict(recent, r)));
  if (currentRegion().district) return;
  const found = autoDistrict(JSON.parse(store.get(KEYS.recent) || '[]')), meta = localMeta();
  if (!found || (meta && meta.district === found.district && meta.province === found.province)) return;
  // Once per district a session: a district without data, or no network, is not asked after every conversion.
  const key = `${found.province} ${found.district}`;
  if (autoTried.has(key)) return;
  autoTried.add(key);
  void downloadLocalData(true, found, true);
}
const autoTried = new Set();
async function loadLocalData() {
  const meta = localMeta();
  if (!meta) return;
  try {
    // One district, or every 구 of a whole 시 ("41271+41273") joined.
    const cache = await caches.open(LOCAL_CACHE), texts = [];
    for (const code of meta.code.split('+')) {
      const saved = await cache.match(`./local/${code}.tsv.gz`);
      if (!saved) return;
      texts.push(await gunzipText(new Uint8Array(await saved.arrayBuffer())));
    }
    localData = parseLocal(mergeLocal(texts));
  } catch { localData = null; }
}
/**
 * Takes the default region's district file; `quiet` (a region change) tells nothing unless it fails and never asks.
 * Only the newest request keeps what it took, so quick region changes cannot leave another region's data behind.
 */
let localRequest = 0;
async function downloadLocalData(quiet = false, chosen = null, auto = false) {
  const request = ++localRequest;
  let region = chosen || currentRegion();
  // Without a chosen region the button takes the region found from the converted addresses, if any.
  if (!region.district && !chosen) { try { const found = autoDistrict(JSON.parse(store.get(KEYS.recent) || '[]')); if (found) { region = found; auto = true; } } catch {} }
  if (!region.province || !region.district) { if (!quiet) askRegion(); return; }
  if (!navigator.onLine) { $('localMessage').textContent = '인터넷 연결이 필요합니다.'; return; }
  if (!quiet) $('localMessage').textContent = '받는 중…';
  try {
    const index = await (await fetch('./local/index.json', {cache: 'no-store'})).json();
    const entries = localEntries(index.districts, region);
    if (!entries.length) { $('localMessage').textContent = '이 지역 자료가 없습니다.'; return; }
    const code = entries.map(e => e.code).join('+');
    const name = entries.length === 1 && entries[0].district ? entries[0].district : region.district;
    const meta = localMeta();
    if (meta?.code === code && meta.version === index.version && localData) {
      if (!!meta.auto !== auto) { store.set(KEYS.local, JSON.stringify({...meta, auto})); localValues(); }
      if (!quiet) $('localMessage').textContent = '최신 자료입니다.';
      return;
    }
    const responses = [], texts = [];
    for (const e of entries) {
      const response = await fetch(`./local/${e.code}.tsv.gz`, {cache: 'no-store'});
      if (!response.ok) throw new Error(String(response.status));
      texts.push(await gunzipText(new Uint8Array(await response.clone().arrayBuffer())));
      responses.push([e.code, response]);
    }
    const data = parseLocal(mergeLocal(texts));
    if (!data) throw new Error('format');
    if (request !== localRequest) return;
    await replaceLocalFiles(await caches.open(LOCAL_CACHE), responses, () =>
      store.set(KEYS.local, JSON.stringify({code, version: index.version, province: region.province, district: name, auto})));
    localData = data;
    $('localMessage').textContent = `${name} 자료를 받았습니다. 이 지역 주소는 인터넷 없이 변환됩니다.`;
  } catch { $('localMessage').textContent = '받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'; }
  localValues();
}
/** A region to take the data of: the chosen one, or the one found from the converted addresses. */
function hasRegion() {
  if (currentRegion().district || localMeta()?.auto) return true;
  try { return !!autoDistrict(JSON.parse(store.get(KEYS.recent) || '[]')); } catch { return false; }
}
/** Without a region the region page opens, with the reason on it. */
function askRegion() { showSettingsPage('region'); $('regionMessage').textContent = '지역을 먼저 정해 주세요.'; }
$('offlineMode').checked = flag(KEYS.offlineMode);
$('offlineMode').onchange = () => {
  if ($('offlineMode').checked && !hasRegion()) { $('offlineMode').checked = false; askRegion(); return; }
  store.set(KEYS.offlineMode, $('offlineMode').checked ? '1' : '');
  network();
};
$('localDataButton').onclick = () => downloadLocalData();
void loadLocalData().then(localValues);

// ---- keyboard: some iPhones (home-screen app) do not shrink the page for the keyboard, so the box being edited
// could stay behind it. While the keyboard is up the app and its dialogs take the visible height only, and the
// box is scrolled into the middle of it. ----
if (window.visualViewport) {
  const view = window.visualViewport, root = document.documentElement;
  const editable = el => el?.tagName === 'TEXTAREA' || (el?.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'file', 'range'].includes(el.type));
  let frame = 0;
  const fit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const keyboard = innerHeight - view.height > 120 && editable(document.activeElement);
      root.classList.toggle('keyboard', keyboard);
      if (!keyboard) { root.style.removeProperty('--visible-height'); root.style.removeProperty('--visible-top'); return; }
      root.style.setProperty('--visible-height', `${Math.round(view.height)}px`);
      root.style.setProperty('--visible-top', `${Math.round(view.offsetTop)}px`);
      const box = document.activeElement.getBoundingClientRect();
      if (box.top < view.offsetTop + 8 || box.bottom > view.offsetTop + view.height - 8) document.activeElement.scrollIntoView({block: 'center'});
    });
  };
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
  document.addEventListener('focusin', () => setTimeout(fit, 300));
  document.addEventListener('focusout', () => setTimeout(fit, 300));
}
// iPhone Safari has no install prompt: show a one-line hint until closed; never inside the home-screen app.
{
  const ios = /iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (ios && !standalone && !store.get(KEYS.installHint)) {
    if (/KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\//.test(navigator.userAgent)) $('installText').textContent = 'Safari로 열어야 홈 화면에 추가할 수 있어요';
    $('installHint').hidden = false;
    $('closeInstallHint').onclick = () => { $('installHint').hidden = true; store.set(KEYS.installHint, '1'); };
  }
}
// The camera stops in the background (battery) and comes back by itself, e.g. after opening a map app.
let resumeCamera = false;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (stream) { resumeCamera = true; stopCamera(); $('empty').hidden = hasPhoto; setBusy(busy); } }
  else if (resumeCamera) { resumeCamera = false; if (!stream && !hasPhoto && !busy) void openCamera(); }
});
window.addEventListener('pagehide', () => { stopCamera(); cancel(); });
function network() {
  $('offlineState').textContent = navigator.onLine ? '온라인' : '오프라인';
  if (!online() && converting) { requestSeq++; setConverting(false); showLocalResult(true); }
  else if (awaitingNetwork) setStatus(online() ? '인터넷 연결됨 · ‘주소 변환’을 눌러 주세요.' : '오프라인 · 인터넷이 되면 ‘주소 변환’을 눌러 주세요.');
  else if (!online() && !$('statusText').textContent) setStatus(offlineStatus());
  else if (online() && /^오프라인/.test($('statusText').textContent)) setStatus('');
}
window.addEventListener('online', () => { network(); void loadDefaultKey(); }); window.addEventListener('offline', network);
applyButtonVisibility(); showRegion(); clearAddressState(); network(); void loadDefaultKey(); updateScanUi();
// Load the dictionary in the background; the first Android launch also checks for a newer one once.
void loadDictionary().then(() => { if (!flag(KEYS.dictionaryChecked)) void updateDictionary(false); }).catch(() => {});
// Start the camera on launch. iOS home-screen apps do not remember the permission, so iOS may ask
// each launch; one "허용" tap is then all that is needed. Only an explicit denial keeps the button.
Promise.resolve(navigator.permissions?.query?.({name: 'camera'})).catch(() => null)
  .then(p => { if (p?.state !== 'denied' && !stream && !hasPhoto) void openCamera(); });

// ---- offline readiness (required files only; Tesseract is cached when first used) ----
// The service worker's own cache name (sw.js), so files prepared here are the ones it serves.
const CACHE = 'roadname-assets-v48', CACHE_NAME = `${CACHE}@${new URL('./', location.href).pathname}`; let swReady = null, cacheReady = false, updateReady = false;
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
if ('serviceWorker' in navigator) swReady = navigator.serviceWorker.register('./sw.js').then(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 15000))])).catch(() => { $('cacheMessage').textContent = '오프라인 준비를 사용할 수 없습니다. 온라인 인식은 가능합니다.'; return null; });
async function cacheFiles() { const res = await fetch('./cache-list.json'); if (!res.ok) throw new Error('파일 목록을 읽을 수 없습니다.'); return res.json(); }
function showBadge(text, state) { if (updateReady && state !== 'update') return; const b = $('offlineBadge'); b.hidden = false; b.textContent = text; b.dataset.state = state; }
// A new deploy activated while this page was open: offer a one-tap reload instead of running mixed versions.
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { showBadge('새 버전 · 눌러서 적용', 'update'); updateReady = true; });
}
async function checkCache() {
  if (!('caches' in window) || !('serviceWorker' in navigator) || cacheBusy) return;
  try {
    const {required} = await cacheFiles(), cache = await caches.open(CACHE_NAME); let found = 0;
    for (const url of required) if (await cache.match(url)) found++;
    cacheReady = found === required.length;
    if (cacheReady) { showBadge('오프라인 준비됨', 'ready'); $('cacheMessage').textContent = '오프라인 준비 완료'; }
    else showBadge(`오프라인 준비 ${found}/${required.length}`, 'pending');
  } catch {}
}
async function prepare() {
  if (busy || cacheBusy) return; cacheBusy = true; setBusy(false); error('');
  try {
    const reg = await swReady; if (!reg) throw new Error('Safari에서 이 페이지를 열어 다시 시도해주세요.');
    const {required, optional = []} = await cacheFiles(), cache = await caches.open(CACHE_NAME); let done = 0;
    for (const url of required) {
      showBadge(`받는 중 ${++done}/${required.length}`, 'busy'); $('cacheMessage').textContent = `오프라인 준비 중 ${done}/${required.length} · 약 32 MB`;
      if (!await cache.match(url)) {
        const res = await fetch(url, {cache: 'reload', signal: AbortSignal.timeout(120000)});
        if (!res.ok || res.type === 'opaque' || new URL(res.url).origin !== location.origin) throw new Error('파일 다운로드에 실패했습니다. 인터넷 연결을 확인해주세요.');
        await cache.put(url, res);
      }
    }
    for (const url of optional) { try { if (!await cache.match(url)) { const res = await fetch(url); if (res.ok) await cache.put(url, res); } } catch {} }
    await navigator.storage?.persist?.();
  } catch (e) { $('cacheMessage').textContent = '준비가 중단되었습니다. 다시 누르면 이어서 받습니다.'; error(e.message); }
  finally { cacheBusy = false; setBusy(false); await checkCache(); if (liveCamera() && !scanning && !selected) startScanning(); }
}
$('offlineBadge').onclick = () => { if (updateReady) location.reload(); else if (!cacheReady) void prepare(); };
void (async () => {
  await swReady; await checkCache();
  // Home-screen apps keep their own storage on iOS, so download once inside the installed app.
  if (!cacheReady && standalone() && navigator.onLine) setTimeout(() => { if (!cacheReady) void prepare(); }, 1500);
})();

// Optional WebMCP support uses the same UI action and transient result state.
if (document.modelContext?.registerTool) {
  const lifecycle = new AbortController(); window.addEventListener('pagehide', () => lifecycle.abort(), {once: true});
  Promise.resolve(document.modelContext.registerTool({name: 'read_ocr_results', title: '인식 결과 읽기', description: '현재 사진의 OCR 결과와 주소 변환 결과를 읽습니다. 사진을 촬영하거나 인식을 시작하지 않습니다.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}, annotations: {readOnlyHint: true, untrustedContentHint: true}, execute(input) {
    if (!input || typeof input !== 'object' || Object.keys(input).length) throw new Error('빈 객체만 입력할 수 있습니다.');
    return {busy, address: $('addressInput').value, converted: mapAddress, results: [...$('results').querySelectorAll('article')].map(e => ({engine: e.querySelector('h2').textContent, text: e.querySelector('textarea').value}))};
  }}, {signal: lifecycle.signal})).catch(() => {});
}
showRecent();
