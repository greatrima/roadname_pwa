import test from 'node:test';
import assert from 'node:assert/strict';
import {judge, search, nameIn, recipientLines, parse, describe, checkEntry} from '../dist/special-room.mjs';
import {parseLocal} from '../dist/local-address.mjs';

// A made-up district: 별빛3로 27 (초록동 700, 해든플렉스) and 12, 별빛4로 40 (초록동 701); 초록동 1601 has no such lot.
const data = parseLocal(['# address-lens-local-v1', '# version=1', '# district=우정특별시 통상구',
  'R\t별빛3로', 'R\t별빛4로', 'L\t초록동',
  'B\t0\t27\t0\t700\t\t해든플렉스', 'B\t1\t40\t0\t701\t\t(주)누리테크노밸리', 'B\t0\t12\t0\t702'].join('\n'));
const tables = {
  53: '[남정IC], 해든플렉스, 누리 테크노밸리, 별빛4로 40',
  58: '별빛3로 2-28짝, 초록동 700, 그린숲 16단지, 별님교회',
  61: '별님로 5',
};
const at = (input, more = {}) => judge(tables, input, {data, ...more});

test('special judge: the 구 straight from what was read, with no address converted', () => {
  assert.equal(at({texts: ['우정특별시 통상구 신길동 남정IC']}).cell, 53, 'a place alone');
  assert.equal(at({texts: ['우정특별시 통상구 별빛3로 12']}).cell, 58, 'an address read off the letter');
  assert.equal(at({roads: ['우정특별시 통상구 별빛4로 40']}).cell, 53, 'a converted address');
});

test('special judge: an apartment 동-호 written as a 지번', () => {
  const v = at({texts: ['우정특별시 통상구 초록동 1601-1101']});
  assert.equal(v.cell, 58);
  assert.equal(v.by, '그린숲 16단지');
  const units = {70: '해솔 3단지 301~315동'};
  assert.equal(judge(units, {texts: ['초록동 302동 1203호']}).cell, 70, '"N단지 A~B동" on the table');
  assert.equal(describe(parse('해솔 3단지 301~315동').entries[0]), '해솔 3단지 301~315동');
});

test('special judge: names as the camera misreads them', () => {
  assert.equal(nameIn('해든플렉스', '해든풀렉스'), 'near', 'one letter misread');
  assert.equal(nameIn('별님', '벌님'), '', 'short names must be exact');
  assert.equal(at({texts: ['초록동 해든풀렉스 302호']}).cell, 53);
  assert.equal(at({texts: ['(주) 누리 테크노밸리 귀중']}).cell, 53, 'spaces, brackets and (주) do not count');
  assert.equal(checkEntry(parse('해든플렉스').entries[0], data), 'ok', 'a building name of the data is real');
});

test('special judge: the sender\'s part is left out, another 구 shown, and why none', () => {
  assert.deepEqual(recipientLines('보내는 사람\n별님교회\n받는 사람: 별님로 5'), ['별님로 5']);
  assert.equal(at({texts: ['보내는 사람\n별님교회\n받는 사람\n우정특별시 통상구 별님로 5']}, {kept: new Set(['별님로 5'])}).cell, 61);
  const both = at({texts: ['우정특별시 통상구 별빛3로 12 해든플렉스']});
  assert.equal(both.cell, 53);
  assert.equal(both.others[0].cell, 58);
  assert.deepEqual(at({texts: ['우정특별시 통상구 별빛3로 31']}), {state: 'notMine', reason: '별빛3로 31: 표에 없는 번호'});
  assert.equal(at({texts: ['우정특별시 통상구 달빛로 3']}).reason, '달빛로: 표에 없음');
});

test('special judge: corrections and entries kept come first, and the tables searched', () => {
  const learned = [{text: '별빛3로 12', cell: 61}];
  assert.equal(at({texts: ['우정특별시 통상구 별빛3로 12']}, {learned}).cell, 61);
  assert.equal(at({texts: ['우정특별시 통상구 별님로 5']}).cell, undefined, 'a road the data does not have is left out');
  assert.equal(at({texts: ['우정특별시 통상구 별님로 5']}, {kept: new Set(['별님로 5'])}).cell, 61, 'kept as it is');
  assert.deepEqual(search(tables, '별빛3로 12', data).map(r => r.cell), [58]);
  assert.deepEqual(search(tables, '테크노', data).map(r => r.cell), [53]);
});
