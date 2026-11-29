// Echo Isle engine tests: bot games with invariant checks + targeted rule checks. Run: node echoisle/tests/test.js
const E = require('../src/engine.js');
const Bot = require('../src/bot.js');
let fails = 0;
const check = (name, ok, extra) => { if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : extra); } };
const throws = fn => { try { fn(); return false; } catch (e) { return true; } };
const DECK_TOTAL = E.CARDS.reduce((s, c) => s + E.DECK_COUNT[c], 0);

function newStarted(n) { const g = E.newGame(); for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 't' + i); E.start(g); return g; }
function invariants(g, tag) {
  const cards = g.deck.length + g.discardPile.length + g.row.filter(Boolean).length + g.players.reduce((s, p) => s + E.handSize(p.hand), 0);
  if (cards !== DECK_TOTAL) check(tag + ': card count', false, cards);
  if (g.players.some(p => E.CARDS.some(c => p.hand[c] < 0))) check(tag + ': negative hand', false);
  const gold = g.bank + g.players.reduce((s, p) => s + p.gold, 0);
  if (gold !== E.TOTAL_GOLD) check(tag + ': gold count', false, gold);
  const marks = [].concat(...Object.values(g.markers));
  if (marks.length !== g.nextMarker - 1 || new Set(marks).size !== marks.length) check(tag + ': markers', false, marks);
  if (g.markers[E.CAMP]) check(tag + ': marker on base camp', false);
  // every treasure is in exactly one place
  const ts = [...g.treasureDeck, ...[].concat(...g.players.map(p => [...p.treasures, ...p.shownT])), ...(g.picks ? [].concat(...Object.values(g.picks).map(k => k.options)) : [])];
  if (new Set(ts).size !== ts.length) check(tag + ': duplicate treasure', false);
  if (g.phase !== 'over' && g.phase !== 'pick' && g.players.some(p => E.handSize(p.hand) > E.HAND_LIMIT) && g.phase !== 'discard' && g.phase !== 'draw') check(tag + ': hand limit', false);
}

// ---------------- bot games ----------------
function playGame(n) {
  const g = newStarted(n);
  let steps = 0, err = null;
  while (g.phase !== 'over' && steps < 20000) {
    const pid = Bot.actor(g), a = Bot.next(g, pid);
    if (!a) { err = 'bot stuck in ' + g.phase; break; }
    try { E.act(g, pid, a); } catch (e) { err = e.message + ' ' + JSON.stringify(a); break; }
    steps++;
    if (steps % 50 === 0) invariants(g, 'game');
  }
  return { g, err, steps };
}
const N = 600;
let stuck = 0, errors = 0, bids = [], rounds = 0, winScores = [], spread = [], campMoves = 0, river = 0, water = 0, pays = { land: 0, water: 0 };
const curseHits = [];
for (let k = 0; k < N; k++) {
  const n = 3 + (k % 4);
  const { g, err } = playGame(n);
  if (err) { errors++; if (errors < 5) console.log('ERR', err); continue; }
  if (g.phase !== 'over') { stuck++; continue; }
  invariants(g, 'end');
  check('16 markers', g.nextMarker === E.MARKERS + 1);
  bids.push(...g.stats.bids); rounds += g.stats.bids.length;
  winScores.push(g.results[0].total); spread.push(g.results[0].total - g.results[g.results.length - 1].total);
  curseHits.push(g.players.reduce((s, p) => s + p.shownC.length, 0));
  // results add up
  g.results.forEach(r => { if (r.total !== r.gold + r.treasures + r.curses) check('result sum', false); });
  const s = g.results; for (let i = 1; i < s.length; i++) if (s[i].total > s[i - 1].total) check('results sorted', false);
}
const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const nonzero = bids.filter(b => b > 0);
console.log({ games: N, stuck, errors, roundsPerGame: (rounds / (N - stuck - errors)).toFixed(1), avgWinningBid: avg(bids).toFixed(2), avgNonZeroBid: avg(nonzero).toFixed(2),
  zeroBids: (100 * (bids.length - nonzero.length) / bids.length).toFixed(0) + '%', maxBid: Math.max(...bids), avgWinner: avg(winScores).toFixed(1), avgSpread: avg(spread).toFixed(1), cursesRevealed: avg(curseHits).toFixed(1) });
check('no engine errors', errors === 0, errors);
check('games finish', stuck === 0, stuck);

// ---------------- targeted rule checks ----------------
{ // setup
  const g = newStarted(4);
  check('setup: pick phase', g.phase === 'pick' && g.pickKind === 'start');
  check('setup: 10 gold, 6 cards, 1 curse, 3 treasures offered, row of 4', g.players.every(p => p.gold === 10 && E.handSize(p.hand) === 6 && p.curses.length === 1 && g.picks[p.id].options.length === 3) && g.row.filter(Boolean).length === 4);
  check('setup: must keep exactly 2', throws(() => E.act(g, 'p0', { type: 'pick', keep: [g.picks.p0.options[0]] })));
  check('setup: can\'t keep cards you weren\'t dealt', throws(() => E.act(g, 'p0', { type: 'pick', keep: [g.picks.p0.options[0], g.picks.p1.options[0]] })));
  const opts = g.picks.p0.options.slice();
  E.act(g, 'p0', { type: 'pick', keep: opts.slice(0, 2) });
  check('setup: kept 2, third leaves the game', g.players[0].treasures.length === 2 && !g.treasureDeck.includes(opts[2]));
  check('setup: can\'t pick twice', throws(() => E.act(g, 'p0', { type: 'pick', keep: opts.slice(0, 2) })));
  ['p1', 'p2', 'p3'].forEach(id => E.act(g, id, { type: 'pick', keep: g.picks[id].options.slice(0, 2) }));
  check('setup: bidding starts with the leader', g.phase === 'bid' && g.turn === g.leader);
  invariants(g, 'setup');
}
function atBid(n) { // a game in the bidding phase, leader = p0, known hands
  const g = newStarted(n);
  g.players.forEach(p => E.act(g, p.id, { type: 'pick', keep: g.picks[p.id].options.slice(0, 2) }));
  g.leader = 0; g.turn = 0;
  g.players.forEach(p => { E.CARDS.forEach(c => { for (; p.hand[c] > 0; p.hand[c]--) g.deck.push(c); }); });
  return g;
}
const give = (g, p, c, n) => { for (let i = 0; i < n; i++) { const k = g.deck.indexOf(c); g.deck.splice(k, 1); p.hand[c]++; } };
const mv = (site, dest, type) => E.moves(site).find(m => m.dest === dest && (!type || m.type === type));
{ // bidding
  const g = atBid(3), [a, b, c] = g.players;
  const toPass = mv('camp', 'pass'), toHowler = mv('camp', 'howler'), toMist = mv('camp', 'mist');
  check('bid: leader can\'t pass first', throws(() => E.act(g, a.id, { type: 'pass' })));
  check('bid: not your turn', throws(() => E.act(g, b.id, { type: 'bid', path: toPass.path, dest: 'pass', amount: 0 })));
  check('bid: can\'t bid more than you can pay', throws(() => E.act(g, a.id, { type: 'bid', path: toPass.path, dest: 'pass', amount: 1 })));
  check('bid: only paths from here', throws(() => E.act(g, a.id, { type: 'bid', path: mv('peak', 'crag').path, dest: 'crag', amount: 0 })));
  E.act(g, a.id, { type: 'bid', path: toPass.path, dest: 'pass', amount: 0 });   // 0 is a legal opening bid
  check('bid: 0 opening', g.bid.high.amount === 0 && g.turn === 1);
  give(g, b, 'jungle', 2);
  check('bid: must raise', throws(() => E.act(g, b.id, { type: 'bid', path: toHowler.path, dest: 'howler', amount: 0 })));
  E.act(g, b.id, { type: 'bid', path: toHowler.path, dest: 'howler', amount: 1 });   // a different path is fine
  E.act(g, c.id, { type: 'pass' });
  give(g, a, 'boat', 2);
  E.act(g, a.id, { type: 'bid', path: toMist.path, dest: 'mist', amount: 3 });     // 2 canoes pay up to 4
  E.act(g, b.id, { type: 'pass' });
  check('bid: back to the player who passed earlier', g.turn === 2); E.act(g, c.id, { type: 'pass' });
  check('bid: ends after everyone else passed', g.phase !== 'bid', g.phase);
  check('bid: overpay with canoes (bid 3 = 2 canoes)', a.hand.boat === 0 && g.discardPile.filter(x => x === 'boat').length === 2);
  check('bid: winner leads, expedition moved, marker 1', g.leader === 0 && g.site === 'mist' && g.markers.mist[0] === 1);
  check('bid: draw phase starts with the new leader', g.phase === 'draw' && g.turn === 0 && g.draw.stage === 'free');
  invariants(g, 'bid');
}
{ // a passed player coming back in
  const g = atBid(3), [a, b, c] = g.players;
  give(g, b, 'jungle', 3); give(g, c, 'sand', 1);
  E.act(g, a.id, { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(g, b.id, { type: 'pass' });
  E.act(g, c.id, { type: 'bid', path: mv('camp', 'oasis').path, dest: 'oasis', amount: 1 });
  E.act(g, a.id, { type: 'pass' });
  E.act(g, b.id, { type: 'bid', path: mv('camp', 'howler').path, dest: 'howler', amount: 2 });
  check('bid: came back in', g.bid && g.bid.high.pid === b.id);
  E.act(g, c.id, { type: 'pass' }); E.act(g, a.id, { type: 'pass' });
  check('bid: comeback wins', g.site === 'howler' && b.hand.jungle === 1 && g.leader === 1);
}
{ // rivers: downstream only, may pass sites, a river move must end where the river does at the latest
  const crag = E.moves('crag').filter(m => m.type === 'river');
  check('river: from the source to both downstream sites', crag.map(m => m.dest).sort().join() === 'falls,vine' && crag.find(m => m.dest === 'falls').via.join() === 'vine');
  check('river: no upstream moves', !E.moves('falls').some(m => m.type === 'river') && !E.moves('vine').some(m => m.type === 'river' && m.dest === 'crag'));
  check('river: every river ends on a lake or the sea', E.RIVERS.every(r => E.PATHS.some(p => (p.a === r[r.length - 1] || p.b === r[r.length - 1]) && (p.type === 'lake' || p.type === 'sea'))));
  const g = atBid(3), [a, b, c] = g.players; g.site = 'crag';
  give(g, a, 'boat', 1);
  E.act(g, a.id, { type: 'bid', path: mv('crag', 'falls', 'river').path, dest: 'falls', amount: 2 });
  E.act(g, b.id, { type: 'pass' }); E.act(g, c.id, { type: 'pass' });
  check('river: passes through without a marker', g.site === 'falls' && g.markers.falls && !g.markers.vine && a.hand.boat === 0);
}
{ // map: every site reachable from camp and every site has a way out; 2..5 paths
  const seen = new Set([E.CAMP]), q = [E.CAMP];
  while (q.length) { const s = q.shift(); E.moves(s).forEach(m => { if (!seen.has(m.dest)) { seen.add(m.dest); q.push(m.dest); } }); }
  check('map: 18 sites + camp', E.SITES.length === 19);
  check('map: all reachable', seen.size === E.SITES.length);
  check('map: 2-5 paths per site', E.SITES.every(s => E.DEGREE[s.id] >= 2 && E.DEGREE[s.id] <= 5), JSON.stringify(E.DEGREE));
  check('map: all six path types', ['mountain', 'sand', 'jungle', 'river', 'lake', 'sea'].every(t => E.PATHS.some(p => p.type === t)));
  check('goals: 18 starting, 54 standard, 18 curses', E.GOALS.treasures.filter(t => t.start).length === 18 && E.GOALS.treasures.filter(t => !t.start).length === 54 && E.GOALS.curses.length === 18);
  check('goals: values in range', E.GOALS.treasures.every(t => t.start ? t.value >= 5 && t.value <= 8 : t.value >= 2 && t.value <= 8) && E.GOALS.curses.every(c => c.value <= -3 && c.value >= -8));
}
{ // curses and treasures revealed on arrival; base camp gets no marker; revisits get another marker
  const g = atBid(3), [a, b, c] = g.players;
  const t = E.GOALS.treasures.find(t => t.site === 'howler' && !g.players.some(p => p.treasures.includes(t.id)) && g.treasureDeck.includes(t.id));
  g.treasureDeck.splice(g.treasureDeck.indexOf(t.id), 1); b.treasures.push(t.id);
  const cu = E.GOALS.curses.find(x => x.site === 'howler'); g.players.forEach(p => { const k = p.curses.indexOf(cu.id); if (k >= 0) p.curses.splice(k, 1); }); c.curses.push(cu.id);
  E.act(g, a.id, { type: 'bid', path: mv('camp', 'howler').path, dest: 'howler', amount: 0 });
  E.act(g, b.id, { type: 'pass' }); E.act(g, c.id, { type: 'pass' });
  check('arrive: treasure revealed', b.shownT.includes(t.id) && !b.treasures.includes(t.id));
  check('arrive: curse revealed', c.shownC.includes(cu.id) && E.score(g, c) === 10 + cu.value);
  // finish the draw phase quickly
  while (g.phase === 'draw') { const p = g.players[g.turn]; E.act(g, p.id, g.draw.stage === 'free' ? { type: 'take', from: 'deck' } : { type: 'skip' }); }
  check('draw: everyone drew 1', g.players.every(p => E.handSize(p.hand) === 1) && g.phase === 'bid');
  E.act(g, g.players[g.leader].id, { type: 'bid', path: mv('howler', 'camp').path, dest: 'camp', amount: 0 });
  g.players.filter((p, i) => i !== g.leader).forEach(p => E.act(g, p.id, { type: 'pass' }));
  check('camp: no marker', g.site === 'camp' && !g.markers.camp && g.nextMarker === 2);
}
{ // drawing: free card, then buying for 1 gold, row refills, hand limit
  const g = atBid(3), [a, b, c] = g.players;
  E.act(g, a.id, { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(g, b.id, { type: 'pass' }); E.act(g, c.id, { type: 'pass' });
  check('draw: can\'t skip the free card', throws(() => E.act(g, a.id, { type: 'skip' })));
  const r0 = g.row[0];
  E.act(g, a.id, { type: 'take', slot: 0 });
  check('draw: took from row, row refilled', a.hand[r0] === 1 && g.row[0] && g.turn === 1);
  E.act(g, b.id, { type: 'take', from: 'deck' }); E.act(g, c.id, { type: 'take', from: 'deck' });
  check('draw: buy stage', g.draw.stage === 'buy' && g.turn === 0);
  E.act(g, a.id, { type: 'take', from: 'deck' });
  check('draw: buying costs 1 gold', a.gold === 9 && E.handSize(a.hand) === 2 && g.bank === E.TOTAL_GOLD - 29);
  b.hand.jungle += 11; g.deck.splice(0, 11);   // b way over the limit
  E.act(g, b.id, { type: 'skip' }); E.act(g, c.id, { type: 'skip' });
  check('limit: discard phase', g.phase === 'discard' && g.discard[b.id] === E.handSize(b.hand) - 10);
  check('limit: must discard exact amount', throws(() => E.act(g, b.id, { type: 'discard', cards: { jungle: 1 } })));
  E.act(g, b.id, { type: 'discard', cards: { jungle: g.discard[b.id] } });
  check('limit: back to bidding', g.phase === 'bid' && E.handSize(b.hand) === 10);
  const g2 = atBid(3); g2.players[0].gold = 0;
  E.act(g2, 'p0', { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 }); E.act(g2, 'p1', { type: 'pass' }); E.act(g2, 'p2', { type: 'pass' });
  ['p0', 'p1', 'p2'].forEach(id => E.act(g2, id, { type: 'take', from: 'deck' }));
  check('draw: no gold, no buying', throws(() => E.act(g2, 'p0', { type: 'take', from: 'deck' })));
}
{ // News at markers 4 and 9, end after marker 16
  const g = atBid(4);
  const step = () => { const L = g.players[g.leader]; const m = E.moves(g.site).find(m => m.dest !== E.CAMP);
    E.act(g, L.id, { type: 'bid', path: m.path, dest: m.dest, amount: 0 });
    g.players.filter(p => p !== L).forEach(p => E.act(g, p.id, { type: 'pass' })); };
  const finishRound = () => { while (g.phase === 'draw' || g.phase === 'discard') { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); } };
  for (let k = 1; k <= 3; k++) { step(); finishRound(); }
  const before = g.players.map(p => p.treasures.length + p.shownT.length);
  step();
  check('news 4: everyone draws 2', g.phase === 'pick' && g.pickKind === 'news' && g.players.every(p => g.picks[p.id].options.length === 2 && g.picks[p.id].keep === 1));
  const deckBefore = g.treasureDeck.length;
  g.players.forEach(p => E.act(g, p.id, { type: 'pick', keep: [g.picks[p.id].options[0]] }));
  check('news 4: kept 1, other to the deck bottom', g.players.every((p, i) => p.treasures.length + p.shownT.length === before[i] + 1) && g.treasureDeck.length === deckBefore + 4);
  check('news: then drawing', g.phase === 'draw');
  finishRound();
  for (let k = 5; k <= 8; k++) { step(); finishRound(); }
  step();
  check('news 9: draw 3 keep 2', g.phase === 'pick' && g.players.every(p => g.picks[p.id].options.length === 3 && g.picks[p.id].keep === 2));
  g.players.forEach(p => E.act(g, p.id, { type: 'pick', keep: g.picks[p.id].options.slice(0, 2) }));
  finishRound();
  for (let k = 10; k <= 15; k++) { step(); finishRound(); }
  check('end: not before marker 16', g.phase === 'bid' && g.nextMarker === 16);
  step();
  check('end: over after marker 16', g.phase === 'over' && g.results.length === 4 && g.winner === g.results[0].id);
  invariants(g, 'news');
}
{ // hidden information
  const g = atBid(3);
  const v = E.view(g, 'p1'), o = v.players.find(p => p.id === 'p0'), me = v.players.find(p => p.id === 'p1');
  check('view: other hands, treasures, curses hidden', o.hand === null && o.treasures === null && o.curses === null && typeof o.handCount === 'number' && o.curseCount === 1);
  check('view: own cards visible', me.hand && me.treasures.length === 2 && me.curses.length === 1);
  check('view: no deck order', v.deck === undefined && v.treasureDeck === undefined && JSON.stringify(v).indexOf(g.treasureDeck[0] + '"') < 0);
  const g2 = newStarted(3);
  check('view: others\' starting choices hidden', E.view(g2, 'p1').pick.options.join() === g2.picks.p1.options.join() && !JSON.stringify(E.view(g2, 'p1')).includes('"' + g2.picks.p0.options[0] + '"'));
}
{ // rematch
  const { g } = playGame(4);
  g.players[3].online = false; E.rematch(g);
  check('rematch: back to lobby with online players', g.phase === 'lobby' && g.players.length === 3 && g.players.every(p => p.gold === 0 && !p.treasures.length));
  E.start(g); check('rematch: restartable', g.phase === 'pick');
}

console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
process.exit(fails ? 1 : 0);
