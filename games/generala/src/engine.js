// Generala / Yacht (2–8 players): 5 dice, up to 3 rolls a turn, then fill one box of your score sheet.
// Pure, host-authoritative engine on shared/core.js. Nothing is hidden: all dice are rolled in the open.
//
// A turn: roll all five dice, then up to two more times re-roll any of them (keep the others). Then score the
// dice in one empty box of your sheet — or score 0 in a box ("scratch"). When every sheet is full, the highest
// total wins. Two scoring sheets (lobby option):
//  Generala (default): 1s…6s (sum of that face), Straight 20 (1-2-3-4-5 or 2-3-4-5-6), Full house 30,
//    Four of a kind 40, Generala (five of a kind) 50, Double Generala 100 (a second five of a kind after
//    scoring the Generala). Straight / full house / four of a kind made on the first roll ("served") score +5.
//    Option: a served Generala wins the game at once.
//  Yacht: 1s…6s, Full house (sum of the dice), Four of a kind (sum of the four), Little straight 1-5 = 30,
//    Big straight 2-6 = 30, Choice (sum of the dice), Yacht (five of a kind) 50.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 8, ROLLS = 3;
  const OPTIONS = [
    { key: 'sheet', label: 'Score sheet', values: [['generala', 'Generala', '1s–6s, straight, full house, four of a kind, Generala, double Generala'], ['yacht', 'Yacht', '1s–6s, full house, four of a kind, two straights, choice, Yacht']], def: 'generala' },
    { key: 'served', label: 'Served Generala', values: [['off', 'Scores 50', 'Five of a kind on the first roll is an ordinary Generala'], ['wins', 'Wins the game', 'Five of a kind on the first roll wins at once (Generala sheet)']], def: 'off' },
  ];
  const NUM = [1, 2, 3, 4, 5, 6].map(n => ({ id: 'n' + n, name: ['Ones', 'Twos', 'Threes', 'Fours', 'Fives', 'Sixes'][n - 1], help: `Sum of the ${n}s` }));
  const SHEETS = {
    generala: NUM.concat([
      { id: 'straight', name: 'Straight', help: '1-2-3-4-5 or 2-3-4-5-6: 20 (25 served)' },
      { id: 'full', name: 'Full house', help: 'Three of a kind + a pair: 30 (35 served)' },
      { id: 'four', name: 'Four of a kind', help: '40 (45 served)' },
      { id: 'generala', name: 'Generala', help: 'Five of a kind: 50' },
      { id: 'double', name: 'Double Generala', help: 'A second five of a kind after scoring the Generala: 100' }]),
    yacht: NUM.concat([
      { id: 'full', name: 'Full house', help: 'Three of a kind + a pair: sum of the dice' },
      { id: 'four', name: 'Four of a kind', help: 'Sum of the four matching dice' },
      { id: 'little', name: 'Little straight', help: '1-2-3-4-5: 30' },
      { id: 'big', name: 'Big straight', help: '2-3-4-5-6: 30' },
      { id: 'choice', name: 'Choice', help: 'Sum of the dice' },
      { id: 'yacht', name: 'Yacht', help: 'Five of a kind: 50' }]),
  };
  const cats = g => SHEETS[g.options.sheet] || SHEETS.generala;

  const newGame = options => C.base(OPTIONS, options, { turn: 0, dice: [0, 0, 0, 0, 0], held: [false, false, false, false, false], rolls: 0, round: 1, last: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ sheet: {} }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  const counts = d => { const c = [0, 0, 0, 0, 0, 0, 0]; d.forEach(v => c[v]++); return c; };
  const sum = d => d.reduce((s, v) => s + v, 0);
  // the score dice d would get in box cat, for a sheet (generala needs to know if the Generala box holds 50)
  function scoreFor(g, sheet, cat, d, served) {
    const c = counts(d), max = Math.max(...c), s = d.slice().sort().join('');
    const full = c.includes(3) && c.includes(2), straightLo = s === '12345', straightHi = s === '23456';
    if (cat[0] === 'n') return c[+cat[1]] * +cat[1];
    if (g.options.sheet === 'yacht') {
      switch (cat) {
        case 'full': return full ? sum(d) : 0;
        case 'four': { const f = c.findIndex(x => x >= 4); return f > 0 ? 4 * f : 0; }
        case 'little': return straightLo ? 30 : 0;
        case 'big': return straightHi ? 30 : 0;
        case 'choice': return sum(d);
        case 'yacht': return max === 5 ? 50 : 0;
      }
    } else {
      const bonus = served ? 5 : 0;
      switch (cat) {
        case 'straight': return straightLo || straightHi ? 20 + bonus : 0;
        case 'full': return full ? 30 + bonus : 0;
        case 'four': return max >= 4 ? 40 + bonus : 0;
        case 'generala': return max === 5 ? 50 : 0;
        case 'double': return max === 5 && sheet.generala === 50 ? 100 : 0;
      }
    }
    throw new Error('Unknown box');
  }
  const total = (g, p) => cats(g).reduce((s, c) => s + (p.sheet[c.id] || 0), 0);
  const filled = (g, p) => cats(g).every(c => p.sheet[c.id] !== undefined);

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    g.turn = C.randInt(g, g.players.length);
    g.phase = 'play';
    C.log(g, `${g.players[g.turn].name} rolls first.`);
  }
  const actors = g => g.phase === 'play' ? [g.players[g.turn].id] : [];

  function finish(g, instant) {
    g.phase = 'over';
    const rows = g.players.map(p => ({ id: p.id, name: p.name, score: total(g, p) }));
    if (instant) rows.sort((a, b) => (b.id === instant) - (a.id === instant) || b.score - a.score);
    else rows.sort((a, b) => b.score - a.score);
    let place = 0;
    g.results = rows.map((r, k) => { if (k === 0 || r.score !== rows[k - 1].score || rows[k - 1].id === instant) place = k + 1; return { id: r.id, name: r.name, score: r.score, place, detail: r.id === instant ? 'served Generala!' : '' }; });
    const tied = !instant && rows[1] && rows[1].score === rows[0].score;
    g.winner = tied ? null : rows[0].id;
    g.resultText = instant ? `${rows[0].name} rolls a served Generala and wins!` : tied ? `A tie at ${rows[0].score} points!` : `${rows[0].name} wins with ${rows[0].score} points!`;
    C.log(g, g.resultText);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (i !== g.turn) throw new Error('Not your turn');
    if (a.type === 'roll') {
      if (g.rolls >= ROLLS) throw new Error('No rolls left: score your dice');
      const hold = g.rolls === 0 ? [false, false, false, false, false] : [0, 1, 2, 3, 4].map(k => !!(a.hold && a.hold[k]));
      if (hold.every(Boolean)) throw new Error('Choose at least one die to roll again');
      g.dice = g.dice.map((v, k) => hold[k] ? v : 1 + C.randInt(g, 6));
      g.held = hold; g.rolls++;
      C.log(g, `${p.name} ${g.rolls === 1 ? 'rolls' : 're-rolls ' + hold.filter(x => !x).length}: ${g.dice.join(' ')}.`);
    } else if (a.type === 'score') {
      if (!g.rolls) throw new Error('Roll first');
      const cat = cats(g).find(c => c.id === a.cat);
      if (!cat) throw new Error('Unknown box');
      if (p.sheet[cat.id] !== undefined) throw new Error(`${cat.name} is already filled`);
      const served = g.rolls === 1, pts = scoreFor(g, p.sheet, cat.id, g.dice, served);
      p.sheet[cat.id] = pts;
      g.last = { id: pid, cat: cat.id, pts, dice: g.dice.slice() };
      C.log(g, `${p.name} scores ${pts} in ${cat.name}${pts === 0 ? ' (scratch)' : ''}.`);
      const five = counts(g.dice).includes(5);
      g.rolls = 0; g.held = [false, false, false, false, false];
      if (served && five && g.options.sheet === 'generala' && g.options.served === 'wins') { finish(g, pid); g.seq++; return; }
      g.turn = (i + 1) % g.players.length;
      if (g.players.every(q => filled(g, q))) finish(g, null);
      else if (g.turn === 0) g.round++;
    } else throw new Error('Unknown action');
    g.seq++;
  }

  function view(g, pid) {
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, dice: g.dice, held: g.held, rolls: g.rolls, round: g.round, last: g.last,
      cats: cats(g), rollsMax: ROLLS,
      players: g.players.map(p => Object.assign(C.pub(p), { sheet: p.sheet, total: total(g, p) })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, ROLLS, SHEETS, newGame, addPlayer, start, act, view, actors, rematch, scoreFor, cats, total, filled, counts };
})();
if (typeof module !== 'undefined') module.exports = Engine;
