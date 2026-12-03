import test from 'node:test';
import assert from 'node:assert/strict';
import {inkOf, findTable, cellsOf, inCell, lineY} from '../dist/special-sheet.mjs';

/**
 * A made-up 구분표 photo: white paper, a double outer edge, the number column, three 구 (lines across the number
 * column), a line inside the middle 구 that starts right of the column, "구 numbers" and text as strokes, and a light
 * grey diagonal like the "KOREA POST" behind the sheet. `tilt` leans every horizontal line.
 */
function sheet(tilt = 0) {
  const width = 600, height = 800, gray = new Uint8Array(width * height).fill(235);
  const dot = (x, y, v = 30) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && x < width && y >= 0 && y < height) gray[y * width + x] = v; };
  const across = (y, from, to) => { for (let x = from; x <= to; x++) { dot(x, y + x * tilt); dot(x, y + 1 + x * tilt); } };
  const down = x => { for (let y = 90; y <= 712; y++) { dot(x, y); dot(x + 1, y); } };
  down(40); down(45); down(90); down(560);
  for (const y of [90, 95, 300, 420, 700]) across(y, 40, 560); // 90 and 95: the double top edge
  across(200, 92, 560); // inside the first 구
  // "53", "57", "60": strokes across part of the column only.
  for (const y of [190, 360, 560]) for (let x = 55; x <= 78; x++) { dot(x, y + x * tilt); dot(x, y + 12 + x * tilt); }
  for (const y of [130, 250, 340, 460, 600]) for (let x = 110; x <= 400; x += 3) for (let k = 0; k < 10; k++) dot(x, y + k + x * tilt);
  for (let i = 0; i < 400; i++) dot(120 + i, 650 - i * 0.8, 205); // the faint mark behind
  return {width, height, gray};
}

for (const tilt of [0, 0.02]) {
  test(`special sheet: the 구 cells are the lines across the number column (tilt ${tilt})`, () => {
    const {width, height, gray} = sheet(tilt);
    const ink = inkOf(gray, width, height);
    assert.equal(ink[Math.round(650 - 200 * 0.8) * width + 320], 0, 'the faint mark is no ink');
    const table = findTable(ink, width, height);
    assert.ok(table, 'a table');
    assert.ok(Math.abs(table.left - 42) < 6 && Math.abs(table.column - 90) < 4, `${table.left} ${table.column}`);
    const cells = cellsOf(table);
    assert.equal(cells.length, 3, 'the line inside a 구 and the double edge part nothing');
    assert.ok(Math.abs(table.lines[1].slope - tilt) < 0.004, 'each line keeps its slope');
    assert.ok(inCell(cells[0], 500, 250 + 500 * tilt), 'below the inner line, still the first 구');
    assert.ok(inCell(cells[1], 500, 340 + 500 * tilt));
    assert.ok(!inCell(cells[1], 500, 300 + 500 * tilt - 6));
    assert.ok(Math.abs(lineY(cells[2].bottom, 300) - (700 + 300 * tilt)) < 3);
  });
}

test('special sheet: no ruled table, nothing found', () => {
  const width = 300, height = 300, gray = new Uint8Array(width * height).fill(235);
  for (let y = 50; y < 250; y += 20) for (let x = 40; x < 260; x += 2) gray[y * width + x] = 30;
  assert.equal(findTable(inkOf(gray, width, height), width, height), null);
});
