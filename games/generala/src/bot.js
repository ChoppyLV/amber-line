// Generala / Yacht bot: for every choice of dice to keep it samples the next roll and asks how good the best
// open box would be (score minus a par value per box, so it doesn't burn the Generala box on a pair).
// Rolls again when that is worth it, otherwise scores the best box (or scratches the least valuable one).
// Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const PAR = { n1: 2, n2: 5, n3: 8, n4: 11, n5: 14, n6: 17, straight: 12, full: 16, four: 14, generala: 14, double: 4, little: 9, big: 9, choice: 21, yacht: 12,
    kind3: 15, kind4: 9, fh: 15, ss: 18, ls: 15, five: 12, chance: 22 };
  const CFG = { samples: 16 };   // rolls sampled per choice of dice to keep (the tests use fewer, for speed)
  // best box for dice d: { cat, v } with v = score - 0.7 × par
  function bestBox(g, p, d, served) {
    let best = null;
    for (const c of E.cats(g)) {
      if (p.sheet[c.id] !== undefined) continue;
      let v = E.scoreFor(g, p.sheet, c.id, d, served) - 0.7 * PAR[c.id];
      // classic sheet: 3+ of a face in the upper section keeps the 63 bonus in reach
      if (c.id[0] === 'n' && E.bonus && g.options.sheet === 'classic') { const n = +c.id[1], k = d.filter(x => x === n).length; v += k >= 3 ? 3 + n : k <= 1 ? -n : 0; }
      if (c.id === 'five' && d.every(x => x === d[0])) v += 20;
      if (!best || v > best.v) best = { cat: c.id, v };
    }
    return best;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const p = g.players.find(q => q.id === pid);
    if (!g.rolls) return { type: 'roll' };
    const now = bestBox(g, p, g.dice, g.rolls === 1);
    if (g.rolls < E.ROLLS) {
      // every distinct set of dice to keep (as a mask; duplicates by value skipped)
      const seen = new Set(), memo = new Map(); let bestMask = null, bestEv = -1e9;
      const val = d => { const k = d.slice().sort().join(''); let v = memo.get(k); if (v === undefined) { v = bestBox(g, p, d, false).v; memo.set(k, v); } return v; };
      for (let m = 0; m < 31; m++) {   // 31 = keep all: not a roll
        const kept = g.dice.filter((v, k) => m >> k & 1).sort().join('');
        if (seen.has(kept)) continue; seen.add(kept);
        let ev = 0;
        for (let s = 0; s < CFG.samples; s++) {
          const d = g.dice.map((v, k) => m >> k & 1 ? v : 1 + Math.floor(Math.random() * 6));
          ev += val(d);
        }
        ev /= CFG.samples;
        if (ev > bestEv) { bestEv = ev; bestMask = m; }
      }
      // a little extra for the roll after this one, when there is one
      if (bestEv + (g.rolls === 1 ? 2 : 0.5) > now.v) return { type: 'roll', hold: [0, 1, 2, 3, 4].map(k => !!(bestMask >> k & 1)) };
    }
    return { type: 'score', cat: now.cat };
  }
  return { next, bestBox, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
