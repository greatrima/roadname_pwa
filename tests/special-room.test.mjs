import test from 'node:test';
import assert from 'node:assert/strict';
import {parse, describe, locate, readTable, configured, isWatermark, check, checkEntry, fixReading, correctTable, overlapsOf} from '../dist/special-room.mjs';

// "특수실" tables written the room's way. Invented places only, in the marks of a real 구분표 (as on Android).
const t53 = `우정동 377*1, 994-6, 8, 9 [가람상가 3차],
새솔동 230-231, 337-404, 421-1209,   누리플렉스,
들빛동 768*1, 한빛테크노,        건설노조, 우정역
능길로 21-33, 바라길, 본동길, 산단로 296,[남우정IC]
누리대로 270-462짝, 풍전로 37*[9.10.24]`;
const t57 = `초록동 674-722, 723*2, 724*1,         초록 초, 중
별빛 3로 25-69홀.48, ~4로 32-74짝,
신촌로 7-15홀.1길~6길, 가온~길~1길~3길,
초록로 153.166-190짝, 화정천서로 175-199홀,`;
const t58 = `우정동 1002,(838, 839, 842, 845),    센트럴숲
초록동 667, 724*2, 725, 739,       별님초, 중, 초록고,
성광교회,        해든빌 14.16,
별빛 1로 13. ~ 2로 9.30.32.
라온로 2-28짝, 하늘 1로 9-15홀,`;
const t60 = `초록동 736, 737,                    해든빌 15. 17,
743[0](엔즈타워),
원포공원 1로71,`;
const t61 = `초록동    723*0, 724*0, 726-730,
해든빌 11, 12, 13
초록우체국, 초록동주민센터, 영광교회,`;
const room = {53: t53, 57: t57, 58: t58, 60: t60, 61: t61};

const read = text => {
  const block = parse(text);
  assert.deepEqual(block.problems, [], 'nothing left unread');
  return block.entries.map(describe);
};
const has = (list, wanted) => wanted.forEach(w => assert.ok(list.includes(w), w));

test("special room: the room's marks are read", () => {
  has(read(t53), ['우정동 377-1', '우정동 994-6', '우정동 994-8', '우정동 994-9', '가람상가3차', '새솔동 230~231', '새솔동 337~404',
    '누리플렉스', '들빛동 768-1', '우정역', '능길로 21~33', '바라길', '본동길', '산단로 296', '남우정IC',
    '누리대로 270~462 짝수', '풍전로 37-9', '풍전로 37-10', '풍전로 37-24']);
  has(read(t57), ['초록동 674~722', '초록동 723-2', '초록초', '초록중', '별빛3로 25~69 홀수', '별빛3로 48', '별빛4로 32~74 짝수',
    '신촌로 7~15 홀수', '신촌1길', '신촌6길', '가온길', '가온1길', '가온2길', '가온3길', '초록로 153', '초록로 166~190 짝수']);
  has(read(t58), ['우정동 1002', '우정동 838 (옛 지번)', '우정동 845 (옛 지번)', '센트럴숲', '별님초', '별님중', '초록고', '성광교회', '해든빌 14단지',
    '해든빌 16단지', '별빛1로 13', '별빛2로 9', '별빛2로 30', '별빛2로 32', '라온로 2~28 짝수', '하늘1로 9~15 홀수']);
  has(read(t60), ['초록동 736', '해든빌 15단지', '해든빌 17단지', '초록동 743 (부번 없음)', '엔즈타워', '원포공원1로 71']);
  has(read(t61), ['초록동 723 (부번 없음)']);
  assert.deepEqual(parse('|별빛1로 55-63홀').problems, [], 'a bar typed by hand is a comma');
  assert.deepEqual(parse('누정동 1-11, 우정길 8=9').problems, ['우정길 8=9']);
  // As the camera reads them: "흘" for "홀", a dash after the road.
  has(read('별빛 3로25-69흘.48, 풍전로-37*[9.10.24]'), ['별빛3로 25~69 홀수', '별빛3로 48', '풍전로 37-9', '풍전로 37-24']);
});

const parcel = p => locate(room, null, `우정특별시 통상구 ${p}`);
const road = r => locate(room, `우정특별시 통상구 ${r}`, null);

test('special room: the address goes to its 구', () => {
  assert.deepEqual(parcel('초록동 700'), {cell: 57});
  assert.deepEqual(parcel('초록동 723-2'), {cell: 57});
  assert.deepEqual(parcel('초록동 723'), {cell: 61}, '723 alone');
  assert.deepEqual(parcel('초록동 723-5'), {state: 'notMine'});
  assert.deepEqual(parcel('우정동 994-8'), {cell: 53});
  assert.deepEqual(parcel('새솔동 400'), {cell: 53});
  assert.deepEqual(road('별빛3로 27'), {cell: 57});
  assert.deepEqual(road('별빛3로 28'), {state: 'notMine'}, 'even, not 48');
  assert.deepEqual(road('별빛3로 48'), {cell: 57});
  assert.deepEqual(road('별빛4로 40'), {cell: 57});
  assert.deepEqual(road('별빛2로 30'), {cell: 58});
  assert.deepEqual(road('신촌4길 10'), {cell: 57});
  assert.deepEqual(road('가온2길 5'), {cell: 57});
  assert.deepEqual(road('본동길 3'), {cell: 53});
  assert.deepEqual(road('풍전로 37-10'), {cell: 53});
  assert.deepEqual(road('원포공원1로 71'), {cell: 60});
});

test('special room: places and complexes go before their address', () => {
  assert.deepEqual(locate(room, '우정특별시 통상구 해든로 5', null, '해든빌14단지'), {cell: 58});
  assert.deepEqual(locate(room, '우정특별시 통상구 해든로 5', null, '해든빌12단지'), {cell: 61});
  assert.deepEqual(locate(room, null, null, '', '초록초등학교 행정실'), {cell: 57});
  assert.deepEqual(locate(room, null, null, '별님중학교'), {cell: 58});
  assert.deepEqual(locate(room, null, '우정특별시 통상구 초록동 736', '초록우체국'), {cell: 61}, 'the post office, not its lot');
  assert.deepEqual(locate({}, null, '우정특별시 통상구 초록동 736'), {state: 'notConfigured'});
  assert.equal(configured(room), true);
  assert.equal(configured({}), false);
});

const line = (text, left, top, right = left + 600) => ({text, left, top, right, bottom: top + 40});

test('special room: a photo of the table is split into its 구', () => {
  const tables = readTable([
    line('@107동(우', 0, 820, 160), // a shelf label beside the sheet
    line('초록동 736, 737,', 270, 1200),
    line('해든빌 15. 17,', 900, 1200),
    line('743[0](엔즈타워),', 430, 1250),
    line('60 원포공원 1로71,', 222, 1330),
    line('초지 2로 11.41.43,', 270, 1380),
    line('초록동 723*0, 724*0, 726-730,', 270, 1480),
    line('해든빌 11, 12, 13', 900, 1530),
    line('61', 222, 1620, 250),
    line('초록우체국, 초록동주민센터', 340, 1590),
    line('화정천서로 157.161,', 270, 1760),
    line('특수발착실/홍길동/2026-12-03', 205, 1810),
  ], 1500);
  assert.deepEqual(Object.keys(tables), ['60', '61']);
  assert.equal(tables[60], '초록동 736, 737,, 해든빌 15. 17,\n743[0](엔즈타워),\n원포공원 1로71,\n초지 2로 11.41.43,');
  assert.ok(tables[61].startsWith('초록동 723*0'));
  assert.ok(tables[61].includes('화정천서로 157.161,'));
  assert.ok(!tables[61].includes('2026'), 'no footer');
});

test('special room: a crooked photo with the table lines read as bars', () => {
  // The sheet leans: its 구 numbers drift left going down, past where the text of the 구 above began.
  const tables = readTable([
    line('우정동 377*1, 994-6, 8, 9', 170, 150),
    line('새솔동 230-231, 337-404', 170, 220),
    line('53', 112, 290, 140),
    line('|들빛동 768*1, 한빛테크노,', 150, 280),
    line('능길로 21-33, 바라길', 165, 330),
    line('누리대로 270-462짝, 풍전로 37*[9.10.24]', 165, 430),
    line('초록동 674-722, 723*2, 724*1,', 160, 480),
    line('57', 118, 570, 145),
    line('별빛 3로 25-69홀.48, ~4로 32-74짝,', 155, 560),
    line('초록로 153.166-190짝', 155, 660),
    line('우정동 1002,(838, 839, 842, 845),', 150, 720),
    line('초록동 667, 724*2, 725, 739,', 150, 780),
    line('58', 105, 900, 132),
    line('|별빛 1로 13. ~ 2로 9.30.32.', 140, 890),
    line('라온로 2-28짝,', 140, 950),
    line('초록동 736, 737,', 140, 1150),
    line('743[0](엔즈타워),', 320, 1230),
    line('60|원포공원 1로71,', 92, 1290),
    line('초지 2로 11.41.43,', 130, 1350),
    line('|초록동', 120, 1460, 260),
    line('723*0, 724*0, 726-730,', 320, 1460),
    line('61', 80, 1610, 105),
    line('|별빛1로 55-63홀, ~2로 15.17.50-76,', 118, 1640),
    line('화정천서로 157.161,', 118, 1760),
  ], 1500);
  assert.deepEqual(Object.keys(tables), ['53', '57', '58', '60', '61']);
  assert.ok(tables[53].startsWith('우정동 377*1') && tables[53].endsWith('풍전로 37*[9.10.24]'));
  assert.ok(tables[57].startsWith('초록동 674-722') && tables[57].endsWith('초록로 153.166-190짝'));
  assert.ok(tables[58].endsWith('라온로 2-28짝,'));
  assert.equal(tables[60], '초록동 736, 737,\n743[0](엔즈타워),\n원포공원 1로71,\n초지 2로 11.41.43,');
  assert.ok(tables[61].startsWith('초록동, 723*0'));
  for (const [number, text] of Object.entries(tables)) assert.deepEqual(parse(text).problems, [], `${number}: ${text}`);
});

test('special room: the "KOREA POST" printed behind the sheet is left out', () => {
  for (const read of ['KOREAY', 'KOREA POST', 'POS1', 'KOREA', 'OREA P']) assert.ok(isWatermark(read), read);
  for (const kept of ['남우정IC', '누리플렉스', 'IC', '센트럴숲']) assert.ok(!isWatermark(kept), kept);
  const block = parse('원포공원 1로71,, KOREAY');
  assert.deepEqual(block.problems, []);
  assert.deepEqual(block.entries.map(describe), ['원포공원1로 71']);
  const tables = readTable([
    line('초록동 736, 737,', 270, 1200),
    line('60', 222, 1260, 250),
    line('원포공원 1로71, KOREAY', 270, 1250),
    line('KOREA POST', 600, 1320, 900),
  ], 1500);
  assert.equal(tables[60], '초록동 736, 737,\n원포공원 1로71');
});

test('special room: only real addresses of the region count', async () => {
  const {parseLocal} = await import('../dist/local-address.mjs');
  // A made-up district: 별빛3로 has buildings 27 and 48, 초록동 lots 700, 723, 723-2.
  const data = parseLocal(['# address-lens-local-v1', '# version=1', '# district=우정특별시 통상구',
    'R\t별빛3로', 'R\t별빛2로', 'L\t초록동',
    'B\t0\t27\t0\t700', 'B\t0\t48\t0\t723', 'B\t1\t30\t0\t723-2'].join('\n'));
  const tables = {57: '초록동 674-722, 723*2, 별빛 3로 25-69홀.48, 벌빛5로 3', 58: '별빛2로 30, 초록동 9999, 소, 센트럴숲', 61: '초록동 723*0'};
  assert.deepEqual(check(tables[57], data), {problems: [], missing: ['벌빛5로 3'], unchecked: []});
  assert.deepEqual(check(tables[58], data), {problems: [], missing: ['초록동 9999', '소'], unchecked: ['센트럴숲']});
  assert.equal(checkEntry(parse('소').entries[0], null), 'missing', 'one letter is never a name');
  assert.deepEqual(locate(tables, null, null, '', '우정연구소', data), {state: 'notMine'}, 'the stray 소 is not used');
  assert.deepEqual(locate(tables, null, null, '', '센트럴숲 관리실', data), {cell: 58}, 'a name is kept');
  assert.deepEqual(locate(tables, null, '우정특별시 통상구 초록동 723', '', '', data), {cell: 61});
  assert.deepEqual(locate(tables, '우정특별시 통상구 별빛3로 27', null, '', '', data), {cell: 57});
  assert.deepEqual(check(tables[57], null).missing, [], 'no data: nothing is checked');
});

test('special room: what the camera misreads on the sheet', () => {
  assert.equal(fixReading('초지통 674–722, 377+1, 724x0, 726-73O, 270-462작, [남정1C], 별빛 3로 1, -4로 2'),
    '초지동 674-722, 377*1, 724*0, 726-730, 270-462짝, [남정IC], 별빛 3로 1, ~4로 2');
  has(read('그린빌14.16, 원포공원 1로71'), ['그린빌 14단지', '그린빌 16단지', '원포공원1로 71']);
});

test('special room: the lots before a rebuilding, and a building after its lot', async () => {
  const {parseLocal} = await import('../dist/local-address.mjs');
  const data = parseLocal(['# address-lens-local-v1', '# version=1', '# district=우정특별시 통상구', 'R\t별빛3로', 'L\t초록동',
    'B\t0\t27\t0\t1002', 'B\t0\t31\t0\t743'].join('\n'));
  const tables = {58: '초록동 1002,(838, 839, 842), 별님로 3', 60: '초록동 743[0](해든타워)'};
  assert.deepEqual(check(tables[58], data), {problems: [], missing: ['별님로 3'], unchecked: []});
  has(read(tables[58]), ['초록동 1002', '초록동 838 (옛 지번)', '초록동 842 (옛 지번)']);
  assert.deepEqual(locate(tables, null, '우정특별시 통상구 초록동 839', '', '', data), {cell: 58}, 'the old lot is the room\'s');
  assert.deepEqual(check(tables[60], data), {problems: [], missing: [], unchecked: []}, 'the building on a real lot is real');
});

test('special room: a misread name put right by the data, and the same address in two 구', async () => {
  const {parseLocal} = await import('../dist/local-address.mjs');
  const data = parseLocal(['# address-lens-local-v1', '# version=1', '# district=우정특별시 통상구', 'R\t별빛3로', 'R\t별빛4로', 'L\t초록동',
    'B\t0\t27\t0\t700', 'B\t1\t40\t0\t701'].join('\n'));
  assert.deepEqual(correctTable('벌빛3로 27, 초륵동 700, 별빛9로 5', data),
    {text: '별빛3로 27, 초록동 700, 별빛9로 5', fixes: [['벌빛3로', '별빛3로'], ['초륵동', '초록동']]});
  assert.deepEqual(correctTable('벌빛3로 27', null), {text: '벌빛3로 27', fixes: []});
  assert.deepEqual(overlapsOf({57: '초록동 700, 723*2', 58: '초록동 723*2', 61: '초록동 723*0'}), ['초록동 723-2: 57구, 58구']);
});
