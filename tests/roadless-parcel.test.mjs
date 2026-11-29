// A lot with no road name (a field, a mountain lot): shown by its 지번, not "일치하는 주소 없음". As on Android.
// Invented places only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Kind} from '../dist/address-core.mjs';
import {AddressConverter, Source, matchRows, parseVworld, isRoadless} from '../dist/address-convert.mjs';
import {locate, PRIORITY} from '../dist/sorting.mjs';
import {rememberDistrict} from '../dist/local-address.mjs';

const lot = '우정특별시 통상구 들녘면 너른리 1556-1';
const vworld = () => ({response: {status: 'OK', record: {total: '2', current: '2'}, result: {items: [
  {address: {category: 'parcel', road: '', parcel: lot}},
  {address: {category: 'parcel', road: '', parcel: '우정특별시 통상구 들녘면 곁마을리 1556-1'}},
]}}});

test('roadless: a lot without a road is found by its parcel', () => {
  const found = parseVworld(lot, Kind.PARCEL, vworld());
  assert.equal(found.type, 'success');
  assert.equal(found.result.recognizedAddress, lot);
  assert.equal(found.result.convertedAddress, '');
  assert.ok(isRoadless(found.result));
});

test('roadless: a road query still needs its road, and a row with the road wins', () => {
  assert.equal(matchRows('우정특별시 통상구 우정로 12', Kind.ROAD, [{parcel: '', road: '우정특별시 통상구 우정로 12'}], Source.VWORLD).type, 'notFound');
  const both = matchRows(lot, Kind.PARCEL, [{parcel: lot, road: ''}, {parcel: lot, road: '우정특별시 통상구 들녘면 너른길 7'}], Source.KAKAO);
  assert.equal(both.type, 'success');
  assert.equal(both.result.convertedAddress, '우정특별시 통상구 들녘면 너른길 7');
});

test('roadless: another server with the road is asked before settling for none', async () => {
  const make = keys => new AddressConverter({getKeys: () => keys, isOnline: () => true, origin: () => 'https://example.pages.dev',
    loadJsonp: async () => vworld(),
    fetchImpl: async () => ({ok: true, status: 200, json: async () => ({documents: [
      {address: {address_name: lot}, road_address: {address_name: '우정특별시 통상구 들녘면 너른길 7'}}]})})});
  const withKakao = await make({vworld: 'K', kakao: 'R'}).convert(lot);
  assert.equal(withKakao.result.convertedAddress, '우정특별시 통상구 들녘면 너른길 7');
  const alone = await make({vworld: 'K'}).convert(lot);
  assert.equal(alone.type, 'success');
  assert.ok(isRoadless(alone.result));
});

test('roadless: the rack places it by its parcel label, the region is learned from the lot', () => {
  const rack = {name: '내 구역', columns: 6, rows: 6, labels: {4: '너른리 1500~1600'}, priority: PRIORITY.ROAD, outside: null};
  assert.deepEqual(locate(rack, '', lot), {cell: 4, outside: false});
  const result = l => ({recognizedAddress: l, convertedAddress: '', recognizedKind: Kind.PARCEL, source: Source.VWORLD});
  const recent = rememberDistrict(rememberDistrict([], result(lot)), result('우정특별시 통상구 들녘면 너른리 1557'));
  assert.equal(recent.length, 2, 'two lots are two entries, not one empty key');
});
