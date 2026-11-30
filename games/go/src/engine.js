// Go (2 players) on 9 × 9, 13 × 13 or 19 × 19, area scoring, ko rule. Pure, host-authoritative engine on
// shared/core.js + shared/board.js. Nothing is hidden.
//
// Black plays first; players take turns placing a stone on an empty point, or pass. A group of stones with no
// empty neighbouring point (liberty) is captured. A move that leaves your own group without liberties is not
// allowed unless it captures (no suicide). Ko: you may not play a move that recreates the position as it was
// before your opponent's last move. Two passes in a row end play. Then both players mark dead groups (click to
// toggle) and accept; either may resume play instead. Area scoring: your stones on the board + empty points
// surrounded only by your stones (dead stones are removed first); white adds komi.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2;
  const OPTIONS = [
    { key: 'size', label: 'Board', values: [[9, '9 × 9', 'A quick game'], [13, '13 × 13', 'A medium game'], [19, '19 × 19', 'The full board']], def: 9 },
    { key: 'komi', label: 'Komi (white)', values: [[7.5, '7.5', 'The usual compensation for moving second'], [6.5, '6.5', 'A little less'], [0.5, '0.5', 'Almost none (handicap-style)']], def: 7.5 },
  ];
  const opp = c => c === 'b' ? 'w' : 'b';

  const newGame = options => C.base(OPTIONS, options, { n: 9, cells: [], turn: 'b', black: 0, prev: null, passes: 0, caps: { b: 0, w: 0 }, last: null, plies: 0, dead: [], accepted: {}, score: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // place colour c at i on a copy of cells: { cells, captured } or an error string
  function play(cells, n, i, c, prev) {
    if (cells[i]) return 'That point is taken';
    const nc = cells.slice(); nc[i] = c;
    let captured = 0;
    for (const j of Bd.neighbours(i, n, n)) {
      if (nc[j] === opp(c)) { const gr = Bd.group(nc, j, n, n); if (!gr.liberties.size) { gr.stones.forEach(s => nc[s] = null); captured += gr.stones.length; } }
    }
    if (!Bd.group(nc, i, n, n).liberties.size) return 'Suicide: that stone would have no liberties';
    if (prev && nc.join() === prev) return 'Ko: you may not retake at once — play elsewhere first';
    return { cells: nc, captured };
  }
  const legal = (g, i) => typeof play(g.cells, g.n, i, g.turn, g.prev) !== 'string';
  // area score with the given dead stones removed: { b, w, territory: {i: 'b'|'w'} }
  function score(cells, n, dead, komi) {
    const c = cells.slice(); (dead || []).forEach(i => c[i] = null);
    const terr = {}, seen = new Set(); let b = 0, w = 0;
    c.forEach(v => { if (v === 'b') b++; else if (v === 'w') w++; });
    for (let i = 0; i < n * n; i++) {
      if (c[i] || seen.has(i)) continue;
      const region = [], borders = new Set(), stack = [i]; seen.add(i);
      while (stack.length) { const x = stack.pop(); region.push(x); for (const y of Bd.neighbours(x, n, n)) { if (c[y]) borders.add(c[y]); else if (!seen.has(y)) { seen.add(y); stack.push(y); } } }
      if (borders.size === 1) { const o = [...borders][0]; region.forEach(x => terr[x] = o); if (o === 'b') b += region.length; else w += region.length; }
    }
    return { b, w: w + komi, territory: terr };
  }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Go needs 2 players');
    C.seedGame(g, seed);
    g.n = g.options.size; g.cells = Array(g.n * g.n).fill(null); g.black = C.randInt(g, 2); g.turn = 'b'; g.phase = 'play';
    C.log(g, `${g.players[g.black].name} plays black and moves first. Komi ${g.options.komi}.`);
  }
  const seatOf = (g, c) => c === 'b' ? g.black : 1 - g.black;
  const colourOf = (g, i) => i === g.black ? 'b' : 'w';
  function actors(g) {
    if (g.phase === 'play') return [g.players[seatOf(g, g.turn)].id];
    if (g.phase === 'score') return g.players.filter(p => !g.accepted[p.id]).map(p => p.id);
    return [];
  }
  function finish(g, winnerColour, why) {
    g.phase = 'over';
    const s = g.score;
    const w = winnerColour ? seatOf(g, winnerColour) : -1;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: w < 0 ? 1 : i === w ? 1 : 2, score: s ? s[colourOf(g, i)] : 0, detail: colourOf(g, i) === 'b' ? 'black' : `white (komi ${g.options.komi})` })).sort((a, b) => a.place - b.place);
    g.winner = w < 0 ? null : g.players[w].id;
    g.resultText = why;
    C.log(g, why);
  }
  function endByScore(g) {
    g.score = score(g.cells, g.n, g.dead, g.options.komi);
    const d = g.score.b - g.score.w, wc = d > 0 ? 'b' : d < 0 ? 'w' : null;
    finish(g, wc, wc ? `${g.players[seatOf(g, wc)].name} (${wc === 'b' ? 'black' : 'white'}) wins by ${Math.abs(d)} points — ${g.score.b} to ${g.score.w}.` : `A draw — ${g.score.b} to ${g.score.w}.`);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    const p = C.player(g, pid), i = g.players.indexOf(p), c = colourOf(g, i);
    if (a.type === 'resign' && (g.phase === 'play' || g.phase === 'score')) { g.score = score(g.cells, g.n, g.dead, g.options.komi); finish(g, opp(c), `${p.name} resigns.`); g.seq++; return; }
    if (g.phase === 'play') {
      if (c !== g.turn) throw new Error('Not your turn');
      if (a.type === 'pass') {
        g.passes++; g.prev = null; g.last = { pass: true, colour: c }; g.plies++;
        C.log(g, `${p.name} passes.`);
        g.turn = opp(c);
        if (g.passes >= 2) { g.phase = 'score'; g.dead = []; g.accepted = {}; g.score = score(g.cells, g.n, [], g.options.komi); C.log(g, 'Two passes: mark dead groups (click them), then accept the score.'); }
      } else if (a.type === 'play') {
        const at = a.at | 0;
        if (at < 0 || at >= g.n * g.n) throw new Error('Off the board');
        const r = play(g.cells, g.n, at, c, g.prev);
        if (typeof r === 'string') throw new Error(r);
        g.prev = g.cells.join(); g.cells = r.cells; g.caps[c] += r.captured; g.passes = 0; g.plies++;
        g.last = { at, colour: c, captured: r.captured };
        g.turn = opp(c);
        if (g.plies >= g.n * g.n * 4) { C.log(g, 'Move limit reached: counting.'); endByScore(g); }
      } else throw new Error('Play a stone or pass');
    } else if (g.phase === 'score') {
      if (a.type === 'toggle') {
        const at = a.at | 0; if (!g.cells[at]) throw new Error('Click a group of stones');
        const gr = Bd.group(g.cells, at, g.n, g.n).stones, isDead = g.dead.includes(at);
        g.dead = isDead ? g.dead.filter(x => !gr.includes(x)) : g.dead.concat(gr.filter(x => !g.dead.includes(x)));
        g.accepted = {}; g.score = score(g.cells, g.n, g.dead, g.options.komi);
      } else if (a.type === 'accept') {
        g.accepted[pid] = true; C.log(g, `${p.name} accepts the score.`);
        if (g.players.every(q => g.accepted[q.id])) endByScore(g);
      } else if (a.type === 'resume') {
        g.phase = 'play'; g.passes = 0; g.dead = []; g.accepted = {}; g.score = null;
        g.turn = opp(g.last && g.last.colour ? g.last.colour : 'w');
        C.log(g, `${p.name} resumes play.`);
      } else throw new Error('Mark dead groups, accept or resume');
    } else throw new Error('The game is not running');
    g.seq++;
  }

  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), n: g.n, cells: g.cells, turn: g.turn, prev: g.prev, caps: g.caps, last: g.last, passes: g.passes,
      dead: g.dead, accepted: g.accepted, score: g.score, myColour: me >= 0 ? colourOf(g, me) : null,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: colourOf(g, i) })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, newGame, addPlayer, start, act, view, actors, rematch, play, legal, score };
})();
if (typeof module !== 'undefined') module.exports = Engine;
