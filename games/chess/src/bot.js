// Chess bot: negamax with alpha-beta plus a capture search, scoring material and simple piece-square tables, with
// random noise at the root so it doesn't always play the same game. Four difficulty levels (p.level, picked by the
// host per bot; Engine.BOT_LEVELS has the approximate Elo shown in the page), tuned by self-play so that each level
// scores ≈85–90% against the one below (games/chess/tests/ladder.js, npm run report:chess):
//   beginner  1 ply, sees only 2 captures deep, heavy noise (±100): hangs pieces to anything longer than an exchange
//   casual    1 ply + a 4-deep capture search, noise ±40
//   club      2 plies + captures, noise ±40
//   strong    3 plies + captures, noise ±35 (the original bot, slightly noisier)
// Random-move "blunders" and a mostly-random beginner were tried and dropped: a single random move loses to any
// searching bot, so the steps came out far wider than 400 Elo. A bot without a level (tests, the records' baseline)
// plays Bot.CFG. It accepts a draw offer only when clearly worse. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const CFG = { depth: 3, noise: 25, qDepth: 6 };
  // per level: plies, capture-search depth, root noise (centipawns, ±)
  const LEVELS = {
    beginner: { depth: 1, qDepth: 2, noise: 100 },
    casual: { depth: 1, qDepth: 4, noise: 40 },
    club: { depth: 2, qDepth: 4, noise: 40 },
    strong: { depth: 3, qDepth: 6, noise: 35 },
  };
  let QD = CFG.qDepth;
  const VAL = [0, 100, 310, 325, 500, 900, 0];
  // piece-square tables from White's side, rank 8 first (a8 … h8, …, a1 … h1); mirrored for Black
  const PST = {
    1: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
    2: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
    3: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
    4: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
    5: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
    6: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  };
  // index into a table for a piece of colour c (0 white / 8 black) on 0x88 square s
  const idx = (s, c) => { const r = s >> 4, x = s & 7; return c ? r * 8 + x : (7 - r) * 8 + x; };
  // score from the side to move's point of view, in centipawns
  function evaluate(pos) {
    let s = 0;
    for (let q = 0; q < 128; q++) {
      if (q & 0x88) { q += 7; continue; }
      const v = pos.b[q]; if (!v) continue;
      const t = v & 7, c = v & 8, val = VAL[t] + PST[t][idx(q, c)];
      s += c ? -val : val;
    }
    return pos.side ? -s : s;
  }
  // captures first, most valuable victim / least valuable attacker
  const order = ms => ms.sort((a, b) => ((b.c ? VAL[b.c & 7] * 10 - VAL[b.p & 7] : 0) + (b.pr ? VAL[b.pr] : 0)) - ((a.c ? VAL[a.c & 7] * 10 - VAL[a.p & 7] : 0) + (a.pr ? VAL[a.pr] : 0)));
  const MATE = 100000;
  function quiesce(pos, alpha, beta, qd) {
    const stand = evaluate(pos);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd <= 0) return stand;
    for (const m of order(E.legal(pos, true))) {
      const u = E.make(pos, m); const v = -quiesce(pos, -beta, -alpha, qd - 1); E.unmake(pos, m, u);
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }
  function negamax(pos, depth, alpha, beta, ply) {
    const ms = E.legal(pos);
    if (!ms.length) return E.inCheck(pos) ? -MATE + ply : 0;
    if (pos.half >= 100) return 0;
    if (depth <= 0) return quiesce(pos, alpha, beta, QD);
    let best = -Infinity;
    for (const m of order(ms)) {
      const u = E.make(pos, m); const v = -negamax(pos, depth - 1, -beta, -alpha, ply + 1); E.unmake(pos, m, u);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  // root: every move searched with a full window so the noise picks among near-equal moves; repeats count as draws
  function choose(g, cfg) {
    cfg = cfg || CFG; QD = cfg.qDepth;
    const pos = E.fromFen(g.fen), ms = order(E.legal(pos));
    let best = null, bv = -Infinity;
    for (const m of ms) {
      const u = E.make(pos, m);
      // + a tenth of the immediate score: of two lines that win the same, take the gain now (promote, capture, mate sooner)
      let v = -negamax(pos, cfg.depth - 1, -Infinity, Infinity, 1) - evaluate(pos) / 10;
      if (g.keys && g.keys.includes(E.repKey(pos)) && v > 0) v = 0;          // don't walk into a repetition when ahead
      E.unmake(pos, m, u);
      v += (Math.random() - 0.5) * 2 * cfg.noise;
      if (v > bv) { bv = v; best = m; }
    }
    return { m: best, v: bv };
  }
  const chooseLevel = (g, level) => choose(g, LEVELS[level] || CFG).m;
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const i = g.players.findIndex(p => p.id === pid), me = i === g.white ? 'w' : 'b';
    if (g.drawOffer && g.drawOffer !== me && evaluate(E.fromFen(g.fen)) < -150) return { type: 'acceptDraw' };
    const m = chooseLevel(g, g.players[i].level);
    if (!m) return null;
    return { type: 'move', from: E.sqName(m.f), to: E.sqName(m.t), promo: m.pr ? ' pnbrq'[m.pr] : undefined };
  }
  return { next, evaluate, choose, chooseLevel, CFG, LEVELS };
})();
if (typeof module !== 'undefined') module.exports = Bot;
