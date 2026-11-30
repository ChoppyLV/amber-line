// Grid / point board helpers (node + browser; pure) for the board games under games/.
// A board of w × h cells is a flat array; cell i = y * w + x.
const Board = (function () {
  'use strict';
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const DIRS8 = DIRS4.concat(DIAG);
  const idx = (x, y, w) => y * w + x;
  const xy = (i, w) => [i % w, Math.floor(i / w)];
  const inside = (x, y, w, h) => x >= 0 && y >= 0 && x < w && y < h;
  // indices of the neighbours of cell i
  function neighbours(i, w, h, dirs) {
    const [x, y] = xy(i, w), out = [];
    for (const [dx, dy] of dirs || DIRS4) if (inside(x + dx, y + dy, w, h)) out.push(idx(x + dx, y + dy, w));
    return out;
  }
  // the cells from i (not included) in direction (dx, dy) up to the edge
  function ray(i, dx, dy, w, h) {
    let [x, y] = xy(i, w); const out = [];
    for (;;) { x += dx; y += dy; if (!inside(x, y, w, h)) return out; out.push(idx(x, y, w)); }
  }
  // flood fill from i over cells equal to cells[i] (4-connected): { stones: [i…], liberties: Set of empty neighbours }
  function group(cells, i, w, h, empty) {
    const colour = cells[i], seen = new Set([i]), stack = [i], libs = new Set();
    while (stack.length) {
      const c = stack.pop();
      for (const n of neighbours(c, w, h)) {
        if (cells[n] === colour && !seen.has(n)) { seen.add(n); stack.push(n); }
        else if (cells[n] === (empty === undefined ? null : empty)) libs.add(n);
      }
    }
    return { stones: [...seen], liberties: libs };
  }
  // how many equal cells in a row through i along (dx, dy), counting both ways
  function lineLength(cells, i, dx, dy, w, h) {
    const v = cells[i]; let n = 1;
    for (const s of [1, -1]) for (const c of ray(i, dx * s, dy * s, w, h)) { if (cells[c] !== v) break; n++; }
    return n;
  }
  return { DIRS4, DIRS8, DIAG, idx, xy, inside, neighbours, ray, group, lineLength };
})();
if (typeof module !== 'undefined') module.exports = Board;
