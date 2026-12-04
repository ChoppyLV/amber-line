// Backgammon (2 players), one game, doubling cube as a lobby option. Pure, host-authoritative engine on
// shared/core.js. Nothing is hidden; dice come from the game's seeded rng.
//
// Points 1–24. White moves 24 → 1 and bears off below 1 (home board 1–6); black moves 1 → 24 and bears off above
// 24 (home 19–24). Start: white 2 on 24, 5 on 13, 3 on 8, 5 on 6; black the mirror image. The first player is
// decided by one die each (re-rolled on a tie) and plays those two dice. Each turn: roll two dice (a double = four
// moves); move checkers by each die to a point not held by 2+ enemy checkers; a lone enemy checker there is hit to
// the bar. Checkers on the bar must enter first (white on 25 − die, black on the die). You must use both dice if
// you can (all four on a double, else as many as possible); if only one die can be used, the larger one if possible.
// Bearing off once all 15 are home: exact die, or a larger die from your highest point. First to bear off all 15
// wins 1 point; 2 (gammon) if the loser bore off none; 3 (backgammon) if the loser also has a checker on the bar
// or in the winner's home board. Doubling cube (option): before rolling you may double the stake; the opponent
// takes (and owns the cube) or drops (and loses at the current stake).
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2;
  const OPTIONS = [{ key: 'cube', label: 'Doubling cube', values: [['off', 'No cube', 'Play for 1 point (gammons and backgammons still count)'], ['on', 'Doubling cube', 'Double the stake before rolling; the opponent takes or drops']], def: 'off' }];
  const START = { 24: 2, 13: 5, 8: 3, 6: 5 };
  const opp = c => c === 'w' ? 'b' : 'w';
  const dir = c => c === 'w' ? -1 : 1;
  const BAR = c => c === 'w' ? 25 : 0, OFF = c => c === 'w' ? 0 : 25;
  const own = (pts, p, c) => c === 'w' ? pts[p] > 0 : pts[p] < 0;
  const count = (pts, p) => Math.abs(pts[p]);
  const home = (p, c) => c === 'w' ? p >= 1 && p <= 6 : p >= 19 && p <= 24;

  const newGame = options => C.base(OPTIONS, options, { pts: [], bar: { w: 0, b: 0 }, off: { w: 0, b: 0 }, turn: 'w', white: 0, dice: [], left: [], seqs: null, played: [], start: null, cube: { value: 1, owner: null }, offered: false, last: null, undo: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  function setup() {
    const pts = Array(26).fill(0);
    for (const [p, n] of Object.entries(START)) { pts[+p] += n; pts[25 - p] -= n; }
    return pts;
  }
  // ---------------- moves ----------------
  const st = g => ({ pts: g.pts.slice(), bar: { w: g.bar.w, b: g.bar.b }, off: { w: g.off.w, b: g.off.b } });
  function allHome(s, c) {
    if (s.bar[c]) return false;
    for (let p = 1; p <= 24; p++) if (own(s.pts, p, c) && !home(p, c)) return false;
    return true;
  }
  // single steps for colour c with die d: [{ from, to, die, hit }]
  function steps(s, c, d) {
    const out = [], o = opp(c);
    const open = p => !(o === 'w' ? s.pts[p] >= 2 : s.pts[p] <= -2);
    const hit = p => o === 'w' ? s.pts[p] === 1 : s.pts[p] === -1;
    if (s.bar[c]) { const to = c === 'w' ? 25 - d : d; if (open(to)) out.push({ from: BAR(c), to, die: d, hit: hit(to) }); return out; }
    const canOff = allHome(s, c);
    for (let p = 1; p <= 24; p++) {
      if (!own(s.pts, p, c)) continue;
      const to = p + dir(c) * d;
      if (to >= 1 && to <= 24) { if (open(to)) out.push({ from: p, to, die: d, hit: hit(to) }); continue; }
      if (!canOff) continue;
      const exact = c === 'w' ? to === 0 : to === 25;
      let highest = true;   // no own checker further from home than p
      if (!exact) for (let q = c === 'w' ? p + 1 : p - 1; c === 'w' ? q <= 6 : q >= 19; q += c === 'w' ? 1 : -1) if (own(s.pts, q, c)) highest = false;
      if (exact || highest) out.push({ from: p, to: OFF(c), die: d, hit: false });
    }
    return out;
  }
  function applyStep(s, c, m) {
    const sg = c === 'w' ? 1 : -1;
    // points are 1–24, so BAR(c) (white 25, black 0) and OFF(c) (white 0, black 25) are never real points
    if (m.from === BAR(c)) s.bar[c]--; else s.pts[m.from] -= sg;
    if (m.to === OFF(c)) { s.off[c]++; return; }
    if (m.hit) { s.pts[m.to] = 0; s.bar[opp(c)]++; }
    s.pts[m.to] += sg;
  }
  // every maximal sequence of steps for dice (the max-dice and larger-die rules applied)
  function sequences(s0, c, dice) {
    const out = [];
    const orders = dice.length === 2 && dice[0] !== dice[1] ? [dice, [dice[1], dice[0]]] : [dice];
    const rec = (s, rest, seq) => {
      let any = false;
      if (rest.length) for (const m of steps(s, c, rest[0])) {
        any = true; const ns = { pts: s.pts.slice(), bar: { ...s.bar }, off: { ...s.off } }; applyStep(ns, c, m);
        rec(ns, rest.slice(1), seq.concat([m]));
      }
      if (!any) out.push(seq);
    };
    orders.forEach(o => rec(s0, o, []));
    const max = Math.max(...out.map(q => q.length));
    let legal = out.filter(q => q.length === max);
    if (max === 1 && dice.length === 2 && dice[0] !== dice[1]) { const hi = Math.max(...dice), withHi = legal.filter(q => q[0].die === hi); if (withHi.length) legal = withHi; }
    // de-duplicate identical step lists
    const seen = new Set(); return legal.filter(q => { const k = q.map(m => m.from + '>' + m.to + ':' + m.die).join(','); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  const sameStep = (a, b) => a.from === b.from && a.to === b.to && a.die === b.die;
  // next steps allowed after the steps already played this turn
  function nextSteps(g) {
    if (!g.seqs) return [];
    const k = g.played.length, out = [];
    for (const q of g.seqs) if (q.length > k && g.played.every((m, j) => sameStep(m, q[j])) && !out.some(x => sameStep(x, q[k]))) out.push(q[k]);
    return out;
  }
  // the rest of every legal sequence after the steps already played (the page offers moves using several dice)
  function plans(g) {
    if (!g.seqs) return [];
    const k = g.played.length;
    return g.seqs.filter(q => q.length > k && g.played.every((m, j) => sameStep(m, q[j]))).map(q => q.slice(k));
  }
  const pip = (g, c) => { let s = g.bar[c] * 25; for (let p = 1; p <= 24; p++) if (own(g.pts, p, c)) s += count(g.pts, p) * (c === 'w' ? p : 25 - p); return s; };

  // ---------------- flow ----------------
  const seatOf = (g, c) => c === 'w' ? g.white : 1 - g.white;
  const colourOf = (g, i) => i === g.white ? 'w' : 'b';
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Backgammon needs 2 players');
    C.seedGame(g, seed);
    g.white = C.randInt(g, 2); g.pts = setup(); g.phase = 'play';
    let a, b; do { a = 1 + C.randInt(g, 6); b = 1 + C.randInt(g, 6); } while (a === b);
    g.turn = a > b ? 'w' : 'b'; g.start = { w: a, b };
    C.log(g, `Opening roll: white ${a}, black ${b} — ${g.players[seatOf(g, g.turn)].name} (${g.turn === 'w' ? 'white' : 'black'}) starts.`);
    setDice(g, [a, b]);
  }
  function setDice(g, dice) {
    g.dice = dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice();
    g.seqs = sequences(st(g), g.turn, g.dice); g.played = [];
    g.undo = st(g);
    if (!g.seqs[0].length) { C.log(g, `${g.players[seatOf(g, g.turn)].name} rolls ${dice.join('-')} and cannot move.`); endTurn(g); }
  }
  function endTurn(g) { g.turn = opp(g.turn); g.dice = []; g.seqs = null; g.played = []; g.offered = false; }
  function actors(g) {
    if (g.phase !== 'play') return [];
    if (g.offered) return [g.players[seatOf(g, opp(g.turn))].id];
    return [g.players[seatOf(g, g.turn)].id];
  }
  function finish(g, wc, mult, why) {
    g.phase = 'over'; g.seqs = null;
    const pts = g.cube.value * mult, wi = seatOf(g, wc);
    g.results = [wi, 1 - wi].map((i, k) => ({ id: g.players[i].id, name: g.players[i].name, place: k + 1, score: k ? -pts : pts, detail: (colourOf(g, i) === 'w' ? 'white' : 'black') + (k ? '' : ` · ${why}`) }));
    g.winner = g.players[wi].id;
    g.resultText = `${g.players[wi].name} wins ${pts} point${pts === 1 ? '' : 's'} (${why}${g.cube.value > 1 ? `, cube ${g.cube.value}` : ''}).`;
    C.log(g, g.resultText);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p), c = colourOf(g, i);
    if (g.offered) {
      if (c === g.turn) throw new Error('Waiting for the answer to your double');
      if (a.type === 'take') { g.cube.value *= 2; g.cube.owner = c; g.offered = false; C.log(g, `${p.name} takes: the cube is now ${g.cube.value}.`); g.seq++; return; }
      if (a.type === 'drop') { g.offered = false; C.log(g, `${p.name} drops.`); finish(g, g.turn, 1, 'double dropped'); g.seq++; return; }
      throw new Error('Take or drop the double');
    }
    if (c !== g.turn) throw new Error('Not your turn');
    switch (a.type) {
      case 'double': {
        if (g.options.cube !== 'on') throw new Error('The doubling cube is off');
        if (g.dice.length) throw new Error('Double before you roll');
        if (g.cube.owner && g.cube.owner !== c) throw new Error('Your opponent owns the cube');
        if (g.cube.value >= 64) throw new Error('The cube is at 64');
        g.offered = true; C.log(g, `${p.name} doubles to ${g.cube.value * 2}.`); break;
      }
      case 'roll': {
        if (g.dice.length) throw new Error('You already rolled');
        const d = [1 + C.randInt(g, 6), 1 + C.randInt(g, 6)];
        C.log(g, `${p.name} rolls ${d[0]}-${d[1]}.`);
        setDice(g, d); break;
      }
      case 'move': {
        if (!g.dice.length) throw new Error('Roll first');
        const ns = nextSteps(g), m = ns.find(x => x.from === a.from && x.to === a.to && (a.die === undefined || x.die === a.die));
        if (!m) throw new Error(g.bar[c] ? 'Enter from the bar first' : 'Not a legal move with these dice');
        const s = st(g); applyStep(s, c, m); Object.assign(g, s);
        g.played.push(m);
        g.last = { colour: c, from: m.from, to: m.to, hit: m.hit };
        if (!nextSteps(g).length) {
          C.log(g, `${p.name} moves ${g.played.map(x => `${x.from === BAR(c) ? 'bar' : x.from}/${x.to === OFF(c) ? 'off' : x.to}${x.hit ? '*' : ''}`).join(' ')}.`);
          if (g.off[c] === 15) {
            const o = opp(c), mult = g.off[o] ? 1 : (g.bar[o] || [...Array(24).keys()].some(k => own(g.pts, k + 1, o) && home(k + 1, c)) ? 3 : 2);
            finish(g, c, mult, mult === 3 ? 'backgammon' : mult === 2 ? 'gammon' : 'single game'); break;
          }
          endTurn(g);
        }
        break;
      }
      case 'undo': {
        if (!g.played.length) throw new Error('Nothing to undo');
        Object.assign(g, { pts: g.undo.pts.slice(), bar: { ...g.undo.bar }, off: { ...g.undo.off } }); g.played = []; break;
      }
      default: throw new Error('Unknown action');
    }
    g.seq++;
  }

  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), pts: g.pts, bar: g.bar, off: g.off, turn: g.turn, dice: g.dice, played: g.played, next: nextSteps(g), plans: plans(g), cube: g.cube, offered: g.offered,
      myColour: me >= 0 ? colourOf(g, me) : null, last: g.last, pip: { w: pip(g, 'w'), b: pip(g, 'b') },
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: colourOf(g, i), off: g.off[colourOf(g, i)] })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, newGame, addPlayer, start, act, view, actors, rematch, setup, steps, sequences, applyStep, nextSteps, plans, pip, BAR, OFF, allHome };
})();
if (typeof module !== 'undefined') module.exports = Engine;
