// "특수실" 구분표 사진의 표 구조: the ruled table found in the photo's pixels, before any text is read.
// The sheet's left column holds the 구 numbers, each in a cell as tall as all the rows of its 구; only the lines that
// cross that column part one 구 from the next (the lines inside a 구 start right of it). The sheet may lean a little
// and be photographed at an angle, so every line keeps its own slope.

/** Grey values (0 black … 255 white) of RGBA pixels. */
export function grayOf(rgba, width, height) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
  return gray;
}

/** Sums of the grey values above and left of each pixel, for local means. */
function integralOf(gray, width, height) {
  const sum = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      sum[(y + 1) * (width + 1) + x + 1] = sum[y * (width + 1) + x + 1] + row;
    }
  }
  return sum;
}

/**
 * Light reflected off the acrylic the sheet stands behind: patches blown out to near white (1 = glare). A patch counts
 * where most of the pixels around are at the top of the scale; a white sheet in good light stays below it.
 */
export function glareOf(gray, width, height) {
  const r = Math.max(4, Math.round(Math.max(width, height) / 120)), W = width + 1;
  const bright = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) bright[i] = gray[i] >= 248 ? 1 : 0;
  const sum = integralOf(bright, width, height), glare = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1);
      const share = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      if (share >= 0.4) glare[y * width + x] = 1;
    }
  }
  return glare;
}

/** The share of a box ({x, y, w, h}) the glare covers. */
export function glareShare(glare, width, height, box) {
  const x0 = Math.max(0, Math.round(box.x)), y0 = Math.max(0, Math.round(box.y));
  const x1 = Math.min(width, Math.round(box.x + box.w)), y1 = Math.min(height, Math.round(box.y + box.h));
  let on = 0, all = 0;
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { all++; on += glare[y * width + x]; }
  return all ? on / all : 0;
}

/**
 * Printed ink: clearly darker than the paper around it. The "KOREA POST" mark and the date stamped faintly behind
 * the sheet are only a little darker, and the shelf around the sheet is no paper, so neither is ink. Where the paper
 * is washed out by reflected light, the letters left are faint too: there a smaller step counts.
 */
export function inkOf(gray, width, height, contrast = 45) {
  const r = Math.max(6, Math.round(Math.max(width, height) / 70));
  const sum = integralOf(gray, width, height), ink = new Uint8Array(width * height), W = width + 1;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(width, x + r + 1);
      const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      const g = gray[y * width + x];
      const step = mean > 225 ? Math.max(16, contrast * (255 - mean) / 30) : contrast;
      if (mean > 140 && g < mean - Math.min(contrast, step)) ink[y * width + x] = 1;
    }
  }
  return ink;
}

/** The OCR's copy: everything that is not ink made white, so the faint marks behind the sheet are not read. */
export function cleanPixels(rgba, ink) {
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0, p = 0; i < ink.length; i++, p += 4) if (!ink[i]) { out[p] = out[p + 1] = out[p + 2] = 255; }
  return out;
}

const DEG = Math.PI / 180;

/** Ink pixels as coordinates (every `step`th, so the slope search stays quick on a 2400px photo). */
function points(ink, width, height, step) {
  const xs = [], ys = [];
  let n = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (ink[y * width + x] && n++ % step === 0) { xs.push(x); ys.push(y); }
  return {xs: Int32Array.from(xs), ys: Int32Array.from(ys)};
}

/**
 * The slope (as a tangent) at which the ink lines up best: rows ("y - x·t") for the horizontal lines, columns
 * ("x - y·t") for the vertical ones. Long straight lines make the sharpest histogram.
 */
function slopeOf({xs, ys}, along, size, other) {
  let best = 0, bestScore = -1;
  for (let a = -6; a <= 6.0001; a += 0.1) {
    const t = Math.tan(a * DEG), offset = Math.ceil(other * Math.abs(t)) + 1, hist = new Float64Array(size + 2 * offset + 2);
    for (let i = 0; i < xs.length; i++) {
      const v = along ? ys[i] - xs[i] * t : xs[i] - ys[i] * t;
      hist[Math.round(v) + offset]++;
    }
    let score = 0;
    for (const c of hist) score += c * c;
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

/** Runs of values at or above `min`, as [start, end] pairs. */
function runs(hist, min) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= hist.length; i++) {
    const on = i < hist.length && hist[i] >= min;
    if (on && start < 0) start = i;
    if (!on && start >= 0) { out.push([start, i - 1]); start = -1; }
  }
  return out;
}

/** Runs closer than `gap` joined into one (a printed double line is one line). */
function joined(list, gap) {
  const out = [];
  for (const r of list) {
    const last = out.at(-1);
    if (last && r[0] - last[1] <= gap) last[1] = r[1];
    else out.push([...r]);
  }
  return out;
}

/**
 * The table in the photo: {left, column, right} are the vertical lines (x at the top of the photo, each leaning by
 * `lean` per pixel down) of the outer left edge, the right edge of the number column and the outer right edge;
 * `lines` the horizontal lines that cross the number column, top to bottom, each {x, y, slope} (y at x). Null when
 * no such table is there.
 */
export function findTable(ink, width, height, glare = null) {
  const all = points(ink, width, height, Math.max(1, Math.round(width * height / 400000)));
  if (all.xs.length < 200) return null;
  // Vertical lines: narrow columns of ink nearly as long as the table, each at its own lean (seen from the side,
  // the two edges of the sheet lean differently). Columns are counted where they cross the middle of the photo.
  const mid = height / 2, cols = new Float64Array(width + 1), leans = new Float64Array(width + 1);
  for (let a = -6; a <= 6.0001; a += 0.1) {
    const t = Math.tan(a * DEG), hist = new Float64Array(width + 1);
    for (let i = 0; i < all.xs.length; i++) {
      const c = Math.round(all.xs[i] - (all.ys[i] - mid) * t);
      if (c >= 0 && c <= width) hist[c]++;
    }
    for (let c = 0; c <= width; c++) if (hist[c] > cols[c]) { cols[c] = hist[c]; leans[c] = t; }
  }
  const sampled = all.xs.length / Math.max(1, ink.reduce((s, v) => s + v, 0));
  // A ruled line is unbroken for most of the table; a column of text is broken at every gap between letters.
  const unbroken = (x, t) => {
    let best = 0, run = 0, gap = 0;
    for (let y = 0; y < height; y++) {
      const px = Math.round(x + (y - mid) * t);
      const inside = px > 0 && px < width - 1;
      const hit = inside && (ink[y * width + px] || ink[y * width + px - 1] || ink[y * width + px + 1]);
      if (hit) { run += gap + 1; gap = 0; if (run > best) best = run; }
      // Washed out by reflected light: the line goes on under it, so the gap does not part it.
      else if (inside && glare?.[y * width + px]) gap++;
      else if (++gap > 4) { run = 0; gap = 0; }
    }
    return best;
  };
  const candidates = [];
  for (let c = 1; c < width; c++) {
    if (cols[c] < height * 0.15 * sampled) continue;
    let top = true;
    for (let d = -3; d <= 3 && top; d++) if (d && cols[c + d] > cols[c]) top = false;
    if (!top) continue;
    let length = 0, lean = 0;
    for (let a = -6; a <= 6.0001; a += 0.2) {
      const t = Math.tan(a * DEG), l = unbroken(c, t);
      if (l > length) { length = l; lean = t; }
    }
    if (length >= height * 0.3) candidates.push({x: c, lean, length});
  }
  // The two strokes of a double line are one line.
  const vertical = [];
  for (const line of candidates) {
    const last = vertical.at(-1);
    if (last && line.x - last.x <= Math.max(4, width * 0.006)) { if (line.length > last.length) vertical[vertical.length - 1] = line; }
    else vertical.push(line);
  }
  if (vertical.length < 2) return null;
  const tilt = slopeOf(all, true, height, width);
  // The number column: a narrow gap between two vertical lines (a 구 number is two or three digits) with the lines
  // of the 구 crossing it. The first such gap from the left: an edge of the photo or of the paper may come before it.
  for (let k = 0; k + 1 < vertical.length; k++) {
    const gap = vertical[k + 1].x - vertical[k].x;
    if (gap < width * 0.015 || gap > width * 0.2) continue;
    const table = tableAt(vertical[k], vertical[k + 1], vertical.at(-1));
    if (table) return table;
  }
  return null;

  function tableAt(leftLine, columnLine, rightLine) {
    if (rightLine.x - columnLine.x < width * 0.2) return null;
    // As the rest of this file has them: x at the top of the photo, leaning by `lean` per pixel down.
    const lean = (leftLine.lean + columnLine.lean) / 2;
    const left = leftLine.x - mid * lean, column = columnLine.x - mid * lean;
    const right = rightLine.x - mid * rightLine.lean, rightLean = rightLine.lean;
    // Horizontal lines: rows where ink crosses the number column from side to side.
    const pad = Math.max(2, (column - left) * 0.15), from = left + pad, to = column - pad, span = to - from;
    const rows = new Float64Array(height + 1), glared = new Float64Array(height + 1);
    const middle = (from + to) / 2;
    for (let y = 0; y < height; y++) {
      const shift = y * lean;
      const x0 = Math.max(0, Math.floor(from + shift)), x1 = Math.min(width - 1, Math.ceil(to + shift));
      for (let x = x0; x <= x1; x++) {
        const on = ink[y * width + x], washed = !on && glare?.[y * width + x];
        if (!on && !washed) continue;
        const r = Math.round(y - (x - middle - shift) * tilt);
        if (r >= 0 && r <= height) { if (on) rows[r]++; else glared[r]++; }
      }
    }
    // Fully across (a 구 number has strokes across part of it, never all) and thin. A line broken by reflected light
    // counts when what is missing is washed out, and the rest of it runs on across the sheet.
    const whole = joined(runs(rows, span * 0.9).filter(([a, b]) => b - a <= Math.max(6, height * 0.005)), Math.max(2, height * 0.006)).map(([a, b]) => (a + b) / 2);
    const broken = [];
    if (glare) {
      const seen = rows.map((v, i) => v >= span * 0.15 && v + glared[i] >= span * 0.9 ? v : 0);
      for (const [a, b] of joined(runs(seen, 1).filter(([a, b]) => b - a <= Math.max(6, height * 0.005)), Math.max(2, height * 0.006))) {
        const y = (a + b) / 2;
        if (whole.some(w => Math.abs(w - y) < Math.max(8, height * 0.015))) continue;
        if (acrossSheet(y) >= 0.6) broken.push(y);
      }
    }
    const across = [...whole, ...broken].sort((a, b) => a - b);
    if (across.length < 2) return null;
    // Each line followed across the whole sheet for its own slope (the photo is seldom taken square on).
    const lines = across.map(y => {
      const x = middle + y * lean;
      let best = tilt, bestHits = -1;
      for (let d = -0.03; d <= 0.0301; d += 0.0015) {
        const t = tilt + d;
        let hits = 0;
        for (let px = Math.round(left + y * lean); px <= right + y * rightLean; px += 2) {
          const py = Math.round(y + (px - x) * t);
          if (px < 0 || px >= width || py < 1 || py >= height - 1) continue;
          if (ink[py * width + px] || ink[(py - 1) * width + px] || ink[(py + 1) * width + px]) hits++;
        }
        if (hits > bestHits) { bestHits = hits; best = t; }
      }
      return {x, y, slope: best};
    });
    // Lines too close to the one before are the two strokes of a double line.
    const minCell = Math.max(8, height * 0.015);
    const kept = lines.filter((l, i) => i === 0 || l.y - lines[i - 1].y >= minCell);
    return kept.length >= 2 ? {left, column, right, lean, rightLean, lines: kept} : null;

    /** The share of the sheet right of the number column a row at y crosses in ink (or glare). */
    function acrossSheet(y) {
      let hits = 0, all = 0;
      for (let px = Math.round(column + y * lean); px <= right + y * rightLean; px += 2) {
        const py = Math.round(y + (px - middle - y * lean) * tilt);
        if (px < 0 || px >= width || py < 1 || py >= height - 1) continue;
        all++;
        if (ink[py * width + px] || ink[(py - 1) * width + px] || ink[(py + 1) * width + px] || glare[py * width + px]) hits++;
      }
      return all ? hits / all : 0;
    }
  }
}

/** y of a horizontal line at x. */
export const lineY = (line, x) => line.y + (x - line.x) * line.slope;
/** x of a vertical line (as findTable gives it) at y. */
export const lineX = (table, at, y) => at + y * table.lean;

/** The 구 cells: between each two lines that cross the number column, top to bottom. */
export function cellsOf(table) {
  const cells = [];
  for (let i = 0; i + 1 < table.lines.length; i++) cells.push({top: table.lines[i], bottom: table.lines[i + 1]});
  return cells;
}

/** Whether a point lies in the cell (between its lines where it stands). */
export const inCell = (cell, x, y) => y > lineY(cell.top, x) && y < lineY(cell.bottom, x);

/** The box to cut out of the photo for part of a cell: from x0 to x1 between the cell's lines, with a margin. */
export function boxOf(cell, x0, x1, margin = 0) {
  const ys = [lineY(cell.top, x0), lineY(cell.top, x1), lineY(cell.bottom, x0), lineY(cell.bottom, x1)];
  const top = Math.min(ys[0], ys[1]) - margin, bottom = Math.max(ys[2], ys[3]) + margin;
  return {x: Math.round(x0 - margin), y: Math.round(top), w: Math.round(x1 - x0 + 2 * margin), h: Math.round(bottom - top)};
}

/**
 * Two reads of the same sheet (photographed from two angles, so the light reflects elsewhere) as one: each 구 from the
 * read where less of its cell was washed out. Cells are matched by their 구 number; a 구 only one read has is kept.
 * Reads are {cells: [{number, text, unsure, glare}], date}.
 */
export function mergeSheets(a, b) {
  const better = (x, y) => (x.glare ?? 0) < (y.glare ?? 0) - 0.01 ? x : (y.glare ?? 0) < (x.glare ?? 0) - 0.01 ? y
    : (y.unsure?.length ?? 0) < (x.unsure?.length ?? 0) ? y : x;
  const byNumber = new Map(b.cells.filter(c => c.number > 0).map(c => [c.number, c]));
  const used = new Set();
  const cells = a.cells.map((c, i) => {
    const other = c.number > 0 ? byNumber.get(c.number) : !b.cells.some(o => o.number > 0) || a.cells.length === b.cells.length ? b.cells[i] : null;
    if (!other) return c;
    used.add(other);
    return better(c, other);
  });
  for (const c of b.cells) if (!used.has(c) && c.number > 0 && !cells.some(x => x.number === c.number)) cells.push(c);
  const numbered = cells.every(c => c.number > 0);
  return {cells: numbered ? cells.sort((x, y) => x.number - y.number) : cells, date: a.date > b.date ? a.date : b.date || a.date};
}
