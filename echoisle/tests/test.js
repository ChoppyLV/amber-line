// Echo Isle engine tests: bot games with invariant checks + targeted rule checks. Run: node echoisle/tests/test.js
const E = require('../src/engine.js');
const Bot = require('../src/bot.js');
let fails = 0;
const check = (name, ok, extra) => { if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : extra); } };
const throws = fn => { try { fn(); return false; } catch (e) { return true; } };
const DECK_TOTAL = E.CARDS.reduce((s, c) => s + E.DECK_COUNT[c], 0);

function newStarted(n, mode) { const g = E.newGame(mode ? { bidding: mode } : undefined); for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 't' + i); E.start(g); return g; }
function invariants(g, tag) {
  const cards = g.deck.length + g.discardPile.length + g.row.filter(Boolean).length + g.players.reduce((s, p) => s + E.handSize(p.hand) + p.shownB.length, 0);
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
  if (g.phase === 'bid' && g.players.some(p => E.handSize(p.hand) > E.HAND_LIMIT)) check(tag + ': hand limit', false);   // only checked at bidding time
}

// ---------------- bot games ----------------
function playGame(n, mode) {
  const g = newStarted(n, mode);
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
function sims(N, mode) {
let air = 0, jokers = 0, destPts = [], seaV = [];
let stuck = 0, errors = 0, bids = [], rounds = 0, winScores = [], spread = [], backers = [], pots = [], finals = 0, hexes = 0, stale = 0;
const curseHits = [];
for (let k = 0; k < N; k++) {
  const n = 3 + (k % 4);
  const { g, err } = playGame(n, mode);
  if (err) { errors++; if (errors < 5) console.log('ERR', err); continue; }
  if (g.phase !== 'over') { stuck++; continue; }
  invariants(g, 'end');
  check('16 markers', g.nextMarker === E.MARKERS + 1);
  bids.push(...g.stats.bids); rounds += g.stats.bids.length; backers.push(...g.stats.backers); pots.push(...g.stats.pots);
  air += g.stats.air; jokers += g.stats.jokers; seaV.push(g.seaVoyages); g.results.forEach(r => destPts.push(r.destiny));
  finals += g.stats.finals; hexes += g.stats.hexes; stale += g.stats.staleRows;
  winScores.push(g.results[0].total); spread.push(g.results[0].total - g.results[g.results.length - 1].total);
  curseHits.push(g.players.reduce((s, p) => s + p.shownC.length, 0));
  // results add up
  g.results.forEach(r => { if (r.total !== r.gold + r.treasures + r.curses + r.bonus + r.destiny) check('result sum', false); });
  const s = g.results; for (let i = 1; i < s.length; i++) if (s[i].total > s[i - 1].total) check('results sorted', false);
}
const nonzero = bids.filter(b => b > 0);
console.log(mode, { games: N, stuck, errors, roundsPerGame: (rounds / (N - stuck - errors)).toFixed(1), avgWinningBid: avg(bids).toFixed(2), avgNonZeroBid: avg(nonzero).toFixed(2),
  zeroBids: (100 * (bids.length - nonzero.length) / bids.length).toFixed(0) + '%', maxBid: Math.max(...bids), avgWinner: avg(winScores).toFixed(1), avgSpread: avg(spread).toFixed(1), cursesRevealed: avg(curseHits).toFixed(1),
  multiBacker: (100 * backers.filter(x => x > 1).length / backers.length).toFixed(0) + '%', potsPerRound: avg(pots).toFixed(2), finalsPerGame: (finals / N).toFixed(2), hexesPerGame: (hexes / N).toFixed(2), staleRowsPerGame: (stale / N).toFixed(2),
  airMovesPerGame: (air / N).toFixed(2), jokerPaymentsPerGame: (jokers / N).toFixed(2), avgDestiny: avg(destPts).toFixed(1), avgSeaVoyages: avg(seaV).toFixed(1) });
check(mode + ': no engine errors', errors === 0, errors);
check(mode + ': games finish', stuck === 0, stuck);
return { backers, pots, finals, hexes, bids, air };
}
const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const S = sims(600, 'shared');
check('shared: bots cooperate (2+ backers in 20%+ of rounds)', S.backers.filter(x => x > 1).length / S.backers.length > 0.2);
check('shared: bots open rival pots', S.pots.filter(x => x > 1).length / S.pots.length > 0.3);
check('shared: Final Word and Hex get played', S.finals > 100 && S.hexes > 100, S.finals + ' ' + S.hexes);
check('shared: average winning pot in the 3-5 target', avg(S.bids) >= 3 && avg(S.bids) <= 5, avg(S.bids));
check('air travel happens but stays rare (1-5 per game)', S.air / 600 >= 1 && S.air / 600 <= 5, S.air / 600);
sims(200, 'classic');

// ---------------- targeted rule checks ----------------
{ // setup
  const g = newStarted(4);
  check('setup: pick phase', g.phase === 'pick' && g.pickKind === 'start');
  check('setup: 10 gold, 6 cards, 1 curse, 3 treasures offered, row of 4', g.players.every(p => p.gold === 10 && E.handSize(p.hand) === 6 && p.curses.length === 1 && g.picks[p.id].options.length === 3) && g.row.filter(Boolean).length === 4);
  check('setup: must keep exactly 2', throws(() => E.act(g, 'p0', { type: 'pick', keep: [g.picks.p0.options[0]] })));
  check('setup: can\'t keep cards you weren\'t dealt', throws(() => E.act(g, 'p0', { type: 'pick', keep: [g.picks.p0.options[0], g.picks.p1.options[0]] })));
  const opts = g.picks.p0.options.slice();
  E.act(g, 'p0', { type: 'pick', keep: opts.slice(0, 2), destiny: g.picks.p0.destinies[0] });
  check('setup: kept 2, third leaves the game', g.players[0].treasures.length === 2 && !g.treasureDeck.includes(opts[2]));
  check('setup: can\'t pick twice', throws(() => E.act(g, 'p0', { type: 'pick', keep: opts.slice(0, 2) })));
  ['p1', 'p2', 'p3'].forEach(id => E.act(g, id, { type: 'pick', keep: g.picks[id].options.slice(0, 2), destiny: g.picks[id].destinies[1] }));
  check('setup: bidding starts with the leader', g.phase === 'bid' && g.turn === g.leader);
  invariants(g, 'setup');
}
function atBid(n, mode) { // a game in the bidding phase, leader = p0, known hands (classic unless said otherwise)
  const g = newStarted(n, mode || 'classic');
  g.players.forEach(p => E.act(g, p.id, { type: 'pick', keep: g.picks[p.id].options.slice(0, 2), destiny: g.picks[p.id].destinies[0] }));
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
  check('arrive: curse revealed', c.shownC.includes(cu.id) && E.score(g, c) === 10 + cu.value + c.shownT.reduce((s, id) => s + E.GOAL[id].value, 0));
  // finish the draw phase quickly (plain goats on top, so no event or Press On changes the flow)
  for (let k = 0; k < 3; k++) { g.deck.splice(g.deck.indexOf('mountain'), 1); g.deck.push('mountain'); }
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
  const step = () => { const L = g.players[g.leader]; const m = E.moves(g.site, true, g.blockers).find(m => m.dest !== E.CAMP);
    E.act(g, L.id, { type: 'bid', path: m.path, dest: m.dest, amount: 0 });
    g.players.filter(p => p !== L).forEach(p => E.act(g, p.id, { type: 'pass' }));
    while (g.phase === 'move' || g.phase === 'reveal') { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); } };
  const finishRound = () => { while (['draw', 'discard', 'event'].includes(g.phase)) { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); } };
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
  // play on until marker 16 is next (a bot's Press On can place an extra marker in a round, so count markers, not rounds)
  while (g.phase !== 'over' && g.nextMarker < 16) { step(); finishRound(); }
  check('end: not before marker 16', g.phase === 'bid' && g.nextMarker === 16);
  step();
  check('end: over after marker 16', g.phase === 'over' && g.results.length === 4 && g.winner === g.results[0].id);
  invariants(g, 'news');
}
// ---------------- shared bidding (§5.1) ----------------
{ // pots, totals, the leading pot and its tie rule
  const g = atBid(4, 'shared'), [a, b, c, d] = g.players;
  give(g, a, 'mountain', 3); give(g, b, 'jungle', 3); give(g, c, 'jungle', 2); give(g, d, 'boat', 2);
  const P = mv('camp', 'pass'), H = mv('camp', 'howler'), M = mv('camp', 'mist');
  const commit = (p, m, amount, x) => E.act(g, p.id, { type: 'commit', path: m.path, dest: m.dest, amount, ...(x || {}) });
  check('pots: the leader must open first', throws(() => E.act(g, a.id, { type: 'pass' })));
  commit(a, P, 0);
  check('pots: leader may open with 0', g.bid.pots.length === 1 && g.bid.pots[0].total === 0);
  check('pots: others open with 1+', throws(() => commit(b, H, 0)));
  commit(b, H, 1);
  check('pots: a new pot need not beat the leader, and can take the lead', g.bid.pots.length === 2 && E.leadingPot(g.bid).dest === 'howler');
  commit(c, H, 1);
  check('pots: backing adds to the total', E.leadingPot(g.bid).total === 2 && E.leadingPot(g.bid).contribs.length === 2);
  commit(d, M, 2);
  check('pots: tie goes to the pot that got there first', E.leadingPot(g.bid).dest === 'howler');
  commit(a, P, 2);   // the leader raises its own pot from 0
  check('pots: raise own pot', g.bid.pots.find(x => x.dest === 'pass').total === 2 && E.leadingPot(g.bid).dest === 'howler');
  // commitment: b backs howler together with c, so b can't move to another pot
  check('commit: can\'t put cards in a second pot', throws(() => commit(b, M, 1)));
  check('commit: can\'t exceed what you can pay', throws(() => commit(b, H, 3)));
  commit(b, H, 1);
  check('commit: add to own pot', g.bid.pots.find(x => x.dest === 'howler').total === 3);
  check('view: pots are public', JSON.stringify(E.view(g, 'p3').bid.pots) === JSON.stringify(g.bid.pots) && E.view(g, 'p3').lead === g.bid.pots.find(x => x.dest === 'howler').key);
  invariants(g, 'pots');
}
{ // switching: only as the sole contributor; the whole commitment moves and the old pot disappears
  const g = atBid(3, 'shared'), [a, b, c] = g.players;
  give(g, a, 'mountain', 1); give(g, b, 'jungle', 2); give(g, b, 'boat', 2); give(g, c, 'boat', 1);
  const P = mv('camp', 'pass'), H = mv('camp', 'howler'), M = mv('camp', 'mist');
  E.act(g, a.id, { type: 'commit', path: P.path, dest: 'pass', amount: 1 });
  E.act(g, b.id, { type: 'commit', path: H.path, dest: 'howler', amount: 2 });
  E.act(g, c.id, { type: 'commit', path: M.path, dest: 'mist', amount: 1 });
  E.act(g, a.id, { type: 'pass' });
  E.act(g, b.id, { type: 'commit', path: M.path, dest: 'mist', amount: 1 });   // b leaves howler (sole contributor), joins mist with 2+1
  const mist = g.bid.pots.find(x => x.dest === 'mist');
  check('switch: old pot gone', !g.bid.pots.some(x => x.dest === 'howler'));
  check('switch: commitment moved (+ extra)', mist.total === 4 && mist.contribs.find(x => x.pid === b.id).amount === 3);
  check('switch: capacity counts the moved cards (water: 1 canoe = 2)', throws(() => E.act(g, c.id, { type: 'commit', path: M.path, dest: 'mist', amount: 2 })));
  check('switch: not when others backed your pot', throws(() => E.act(g, c.id, { type: 'commit', path: P.path, dest: 'pass', amount: 1 })));
  E.act(g, c.id, { type: 'pass' });
  E.act(g, a.id, { type: 'pass' });
  check('end: not before a full lap of passes', g.phase === 'bid');
  E.act(g, b.id, { type: 'pass' });
  check('end: a full lap of passes closes the bidding', g.phase !== 'bid', g.phase);
  // shared payment: every backer of the winning pot pays their own share (overpaying with canoes); the losing pot pays nothing
  check('payment: backers pay their share', b.hand.boat === 0 && b.hand.jungle === 2 && c.hand.boat === 0, JSON.stringify([b.hand, c.hand]));
  check('payment: losing pot pays nothing', a.hand.mountain === 1);
  check('leader: the largest contributor leads', g.leader === 1 && g.site === 'mist');
  invariants(g, 'switch');
}
{ // leader tie: whoever contributed to the winning pot first
  const g = atBid(3, 'shared'), [a, b, c] = g.players;
  give(g, b, 'jungle', 2); give(g, c, 'jungle', 2);
  const H = mv('camp', 'howler');
  E.act(g, a.id, { type: 'commit', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(g, b.id, { type: 'commit', path: H.path, dest: 'howler', amount: 1 });
  E.act(g, c.id, { type: 'commit', path: H.path, dest: 'howler', amount: 2 });
  E.act(g, a.id, { type: 'pass' });
  E.act(g, b.id, { type: 'commit', path: H.path, dest: 'howler', amount: 1 });   // b 2, c 2
  for (let k = 0; k < 3; k++) E.act(g, g.players[g.turn].id, { type: 'pass' });
  check('leader tie: first contributor leads', g.phase !== 'bid' && g.leader === 1 && b.hand.jungle === 0 && c.hand.jungle === 0);
  const h = atBid(3, 'shared');
  E.act(h, 'p0', { type: 'commit', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(h, 'p1', { type: 'pass' }); E.act(h, 'p2', { type: 'pass' }); E.act(h, 'p0', { type: 'pass' });
  check('leader: a lone 0 opening wins and the leader stays', h.phase === 'draw' && h.leader === 0 && h.site === 'pass');
}
{ // Final Word (shared): pot total >= 4, ends at once, that pot wins even if it isn't leading
  const g = atBid(3, 'shared'), [a, b, c] = g.players;
  give(g, a, 'mountain', 5); give(g, b, 'boat', 2); give(g, b, 'final', 1);
  E.act(g, a.id, { type: 'commit', path: mv('camp', 'pass').path, dest: 'pass', amount: 5 });
  check('final: needs a pot of 4+', throws(() => E.act(g, b.id, { type: 'commit', path: mv('camp', 'mist').path, dest: 'mist', amount: 3, finalWord: true })));
  E.act(g, b.id, { type: 'commit', path: mv('camp', 'mist').path, dest: 'mist', amount: 4, finalWord: true });
  check('final: ends bidding, its pot wins', g.phase !== 'bid' && g.site === 'mist' && b.hand.final === 0 && b.hand.boat === 0 && a.hand.mountain === 5);
  const h = atBid(3, 'shared'); give(h, h.players[0], 'mountain', 4);
  check('final: no card, no Final Word', throws(() => E.act(h, 'p0', { type: 'commit', path: mv('camp', 'pass').path, dest: 'pass', amount: 4, finalWord: true })));
}
{ // Hex (shared): the target is skipped for the rest of the bidding; its cards stay in the pot and it pays if the pot wins
  const g = atBid(3, 'shared'), [a, b, c] = g.players;
  give(g, a, 'hex', 1); give(g, b, 'jungle', 2); give(g, c, 'jungle', 1);
  const H = mv('camp', 'howler');
  E.act(g, a.id, { type: 'commit', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(g, b.id, { type: 'commit', path: H.path, dest: 'howler', amount: 1 });
  E.act(g, c.id, { type: 'commit', path: H.path, dest: 'howler', amount: 1 });
  check('hex: can\'t hex yourself', throws(() => E.act(g, a.id, { type: 'hex', target: a.id })));
  E.act(g, a.id, { type: 'hex', target: b.id });
  check('hex: card used, still my turn', a.hand.hex === 0 && g.turn === 0 && g.bid.hexed[b.id]);
  E.act(g, a.id, { type: 'pass' });
  check('hex: target is skipped', g.turn === 2);
  E.act(g, c.id, { type: 'pass' });
  check('hex: the lap ends without the hexed player', g.phase !== 'bid');
  check('hex: hexed backer still pays', b.hand.jungle === 1 && c.hand.jungle === 0 && g.site === 'howler');
}
{ // classic: Final Word with a bid of 4+, Hex skips the target
  const g = atBid(3), [a, b, c] = g.players;
  give(g, b, 'mountain', 4); give(g, b, 'final', 1); give(g, c, 'mountain', 6);
  E.act(g, a.id, { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(g, b.id, { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 4, finalWord: true });
  check('classic final: wins at once', g.phase !== 'bid' && g.leader === 1 && b.hand.mountain === 0);
  const h = atBid(3), [x, y, z] = h.players;
  give(h, x, 'hex', 1); give(h, y, 'mountain', 3); give(h, z, 'mountain', 1);
  E.act(h, x.id, { type: 'hex', target: z.id });
  E.act(h, x.id, { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 0 });
  E.act(h, y.id, { type: 'bid', path: mv('camp', 'pass').path, dest: 'pass', amount: 2 });
  check('classic hex: target skipped', h.turn === 0);
  E.act(h, x.id, { type: 'pass' });
  check('classic hex: everyone else passed or hexed, so it ends', h.phase !== 'bid' && h.leader === 1, h.phase);
}
{ // stale face-up row (§5.6 house rule): 4 identical cards are replaced, at most 3 times
  const g = atBid(3);
  g.row = [null, 'jungle', 'jungle', 'jungle']; g.deck.push('jungle');
  E.refillRow(g);
  check('stale row: redealt', !g.row.every(c => c === g.row[0]) && g.stats.staleRows >= 1);
  const h = atBid(3); h.discardPile = []; h.deck = Array(40).fill('sand'); h.row = [null, 'sand', 'sand', 'sand'];
  const s0 = h.stats.staleRows; E.refillRow(h);
  check('stale row: gives up after 3 redeals', h.stats.staleRows - s0 === 3 && h.row.every(c => c === 'sand'));
}
{ // lobby option
  const g = E.newGame(); ['h', 'x', 'y'].forEach(id => E.addPlayer(g, id, id, id));
  check('option: default is shared', g.options.bidding === 'shared');
  check('option: only the host may change it', throws(() => E.act(g, 'x', { type: 'setOption', key: 'bidding', value: 'classic' })));
  E.act(g, 'h', { type: 'setOption', key: 'bidding', value: 'classic' });
  E.start(g); g.players.forEach(p => E.act(g, p.id, { type: 'pick', keep: g.picks[p.id].options.slice(0, 2), destiny: g.picks[p.id].destinies[0] }));
  check('option: classic game', g.bid.mode === 'classic');
  g.phase = 'over'; E.rematch(g);
  check('option: kept for the rematch', g.options.bidding === 'classic');
}
// ---------------- milestone 2: paying with jokers and translators, air travel, destinies ----------------
{ // payment: cheapest in gold, then exact change, then fewest cards; translators only when needed
  const P = (h, gold) => ({ hand: Object.assign(Object.fromEntries(E.CARDS.map(c => [c, 0])), h), gold });
  const pay = (p, t, a) => JSON.stringify(E.bestPayment(p, t, a));
  check('pay: canoes overpay rather than spend gold', pay(P({ boat: 2, flyer: 1 }, 5), 'lake', 3) === JSON.stringify({ cards: { boat: 2 }, gold: 0 }));
  check('pay: glider as a joker on a land path costs 1 gold', pay(P({ mountain: 2, flyer: 1 }, 5), 'mountain', 3) === JSON.stringify({ cards: { flyer: 1, mountain: 1 }, gold: 1 }));
  check('pay: translator turns lizards into goats', pay(P({ sand: 3, mountain: 1, translator: 1 }, 0), 'mountain', 4) === JSON.stringify({ cards: { mountain: 1, sand: 3, translator: 1 }, gold: 0 }));
  check('pay: translator not used when not needed', pay(P({ mountain: 3, sand: 3, translator: 1 }, 0), 'mountain', 3) === JSON.stringify({ cards: { mountain: 3 }, gold: 0 }));
  check('pay: two translators, two kinds', pay(P({ sand: 2, jungle: 2, translator: 2 }, 0), 'mountain', 4) === JSON.stringify({ cards: { sand: 2, jungle: 2, translator: 2 }, gold: 0 }));
  check('pay: translators don\'t make canoes', E.capacity(P({ mountain: 3, translator: 1 }, 0), 'sea') === 0);
  check('pay: air only with gliders/airships', E.capacity(P({ mountain: 5, boat: 3 }, 9), 'air') === 0 && E.capacity(P({ flyer: 2, airship: 1 }, 9), 'air') === 9);
  check('pay: jokers need gold', E.capacity(P({ airship: 1, flyer: 1 }, 2), 'air') === 2 && E.capacity(P({ airship: 1 }, 2), 'mountain') === 0);
  check('pay: airship for air 4 when gliders would cost more gold', pay(P({ flyer: 2, airship: 1 }, 9), 'air', 4) === JSON.stringify({ cards: { flyer: 2 }, gold: 2 }));
  check('pay: nothing affordable → null', E.bestPayment(P({ mountain: 1 }, 0), 'mountain', 2) === null);
}
{ // air travel in bidding (shared + classic) and the gold it costs
  check('air: from any site to every other site', E.moves('camp').filter(m => m.type === 'air').length === 18 && !E.moves('camp').some(m => m.type === 'air' && m.dest === 'camp'));
  const g = atBid(3, 'shared'), [a, b, c] = g.players;
  give(g, a, 'flyer', 2); give(g, b, 'airship', 1);
  check('air: never 0, even for the opening leader', throws(() => E.act(g, a.id, { type: 'commit', path: 'air', dest: 'turtle', amount: 0 })));
  check('air: can\'t pay with land cards', (() => { give(g, a, 'mountain', 3); return throws(() => E.act(g, a.id, { type: 'commit', path: 'air', dest: 'turtle', amount: 5 })); })());
  E.act(g, a.id, { type: 'commit', path: 'air', dest: 'turtle', amount: 3 });
  E.act(g, b.id, { type: 'commit', path: 'air', dest: 'gull', amount: 4 });
  E.act(g, c.id, { type: 'pass' }); E.act(g, a.id, { type: 'pass' }); E.act(g, b.id, { type: 'pass' });
  check('air: flies straight to the site', g.site === 'gull' && g.markers.gull && g.lastMove.type === 'air');
  check('air: airship paid with 3 gold to the bank', b.hand.airship === 0 && b.gold === 7 && a.gold === 10 && a.hand.flyer === 2);
  invariants(g, 'air');
  const h = atBid(3); give(h, h.players[0], 'flyer', 1);
  check('air (classic): no 0 bid', throws(() => E.act(h, 'p0', { type: 'bid', path: 'air', dest: 'peak', amount: 0 })));
  E.act(h, 'p0', { type: 'bid', path: 'air', dest: 'peak', amount: 2 }); E.act(h, 'p1', { type: 'pass' }); E.act(h, 'p2', { type: 'pass' });
  check('air (classic): glider costs 1 gold', h.site === 'peak' && h.players[0].gold === 9 && h.players[0].hand.flyer === 0);
}
{ // a joker and a translator in one shared pot, paid at resolution
  const g = atBid(3, 'shared'), [a, b, c] = g.players;
  give(g, a, 'sand', 2); give(g, a, 'translator', 1); give(g, b, 'mountain', 1); give(g, b, 'flyer', 1);
  const P = mv('camp', 'pass');
  E.act(g, a.id, { type: 'commit', path: P.path, dest: 'pass', amount: 2 });   // lizards on a mountain path, through the translator
  E.act(g, b.id, { type: 'commit', path: P.path, dest: 'pass', amount: 3 });   // goat + glider
  E.act(g, c.id, { type: 'pass' }); E.act(g, a.id, { type: 'pass' }); E.act(g, b.id, { type: 'pass' });
  check('mixed pot: translator used, lizards gone', a.hand.sand === 0 && a.hand.translator === 0);
  check('mixed pot: glider + goat, 1 gold', b.hand.flyer === 0 && b.hand.mountain === 0 && b.gold === 9 && g.leader === 1);
  invariants(g, 'mixed pot');
}
{ // destinies: deal 2, keep 1 (the other to the bottom), hidden, scored at the end
  const g = newStarted(4);
  check('destiny: 2 offered each, all different', g.players.every(p => g.picks[p.id].destinies.length === 2) && new Set([].concat(...g.players.map(p => g.picks[p.id].destinies))).size === 8);
  check('destiny: must choose one of yours', throws(() => E.act(g, 'p0', { type: 'pick', keep: g.picks.p0.options.slice(0, 2), destiny: g.picks.p1.destinies[0] })));
  const [d0, d1] = g.picks.p0.destinies;
  E.act(g, 'p0', { type: 'pick', keep: g.picks.p0.options.slice(0, 2), destiny: d1 });
  check('destiny: kept, other to the bottom', g.players[0].destiny === d1 && g.destinyDeck[0] === d0);
  check('destiny: hidden from others', E.view(g, 'p1').players[0].destiny === null && E.view(g, 'p0').players[0].destiny === d1);
  check('destiny: 22 of them, values 16-24', E.DESTINIES.length === 22 && E.DESTINIES.every(d => d.full >= 16 && d.full <= 24));
  // scoring each kind on a crafted state
  const S = (id, st, hand) => E.destinyScore({ markers: st.markers || {}, site: st.site || 'camp', seaVoyages: st.sea || 0 }, id, hand);
  const mk = ids => Object.fromEntries(ids.map((s, i) => [s, [i + 1]]));
  check('destiny all: full', S('d1', { markers: mk(['peak', 'crag', 'spire', 'pass']) }) === 18);
  check('destiny all: partial', S('d1', { markers: mk(['peak', 'crag']) }) === 8);
  check('destiny avoid: full / partial', S('d9', { markers: mk(['pass']) }) === 20 && S('d9', { markers: mk(['peak']) }) === 12);
  check('destiny breadth', S('d12', { markers: mk(['peak', 'crag', 'spire', 'pass', 'gull', 'whale', 'cove', 'turtle', 'vine', 'howler']) }) === 6);
  check('destiny end: at the site / 2 steps away', S('d13', { site: 'peak' }) === 20 && S('d13', { site: 'camp' }) === 12);
  check('destiny collect (capped)', S('d17', {}, { mountain: 3 }) === 12 && S('d17', {}, { mountain: 9 }) === 24);
  check('destiny sea: landlubber', S('d21', { sea: 3 }) === 20 && S('d21', { sea: 4 }) === 10 && S('d21', { sea: 7 }) === 0);
  check('destiny sea: old salt', S('d22', { sea: 7 }) === 20 && S('d22', { sea: 5 }) === 6 && S('d22', { sea: 1 }) === 0);
  check('destiny twice', S('d4', { markers: { gull: [1, 5], whale: [2, 6], cove: [3, 7], turtle: [4, 8] } }) === 20 && S('d4', { markers: { gull: [1, 5], whale: [2] } }) === 4);
  check('destiny: every destiny has a text', E.DESTINIES.every(d => E.destinyText(d.id).length > 20));
}
// ---------------- milestone 3: Press On, Bonus, Detour, events, blockers ----------------
const moveTo = (g, dest, type) => { // the leader opens a 0 pot / bid to dest, everyone passes
  const m = E.moves(g.site, true, g.blockers).find(x => x.dest === dest && (!type || x.type === type)); const L = g.players[g.leader];
  E.act(g, L.id, g.bid.mode === 'classic' ? { type: 'bid', path: m.path, dest, amount: 0 } : { type: 'commit', path: m.path, dest, amount: 0 });
  for (let k = 0; k < g.players.length * 2 && g.phase === 'bid'; k++) E.act(g, g.players[g.turn].id, { type: 'pass' });
};
{ // Press On: only holders are asked; declining lets the expedition stop
  const g = atBid(3), [a, b, c] = g.players;
  give(g, c, 'presson', 1);
  moveTo(g, 'pass');   // mountain path from camp; Ember Pass has other mountain paths
  check('press on: response window', g.phase === 'move' && g.move.pending[c.id] && !g.move.pending[a.id] && !g.markers.pass);
  check('press on: others can\'t answer', throws(() => E.act(g, a.id, { type: 'presson' })));
  const v = E.view(g, a.id);
  check('press on: the view doesn\'t say who holds it', v.move && v.move.asked === false && !JSON.stringify(v.move).includes(c.id));
  E.act(g, c.id, { type: 'continue' });
  check('press on: declined → stops there', g.site === 'pass' && g.markers.pass[0] === 1 && c.hand.presson === 1);
}
{ // Press On played: the leader carries on along a path of the same kind; no marker on the skipped site
  const g = atBid(3), [a, b, c] = g.players;
  give(g, c, 'presson', 1);
  moveTo(g, 'pass');
  E.act(g, c.id, { type: 'presson' });
  check('press on: leader chooses', g.phase === 'move' && g.move.by === c.id && g.turn === g.leader && c.hand.presson === 0);
  check('press on: onward = same kind, not back the same path', g.move.onward.length > 0 && g.move.onward.every(o => o.type === 'mountain' && o.dest !== 'camp'));
  check('press on: only the leader picks', throws(() => E.act(g, c.id, { type: 'onward', path: g.move.onward[0].path, dest: g.move.onward[0].dest })));
  const o = g.move.onward.find(o => o.dest === 'peak');
  E.act(g, a.id, { type: 'onward', path: o.path, dest: 'peak' });
  check('press on: arrives further on, skipped site has no marker', g.site === 'peak' && g.markers.peak[0] === 1 && !g.markers.pass && g.lastMove.pressOn);
  invariants(g, 'press on');
  // water counts as one kind; after air: any neighbour; no onward path → no window
  check('press on: water continues on any water', E.onwardMoves({ blockers: {} }, E.findMove('camp', E.moves('camp').find(m => m.dest === 'mist' && m.type === 'lake').path, 'mist')).every(o => ['river', 'lake', 'sea'].includes(o.type)));
  check('press on: after a flight, any neighbour', E.onwardMoves({ blockers: {} }, { path: 'air', dest: 'peak', type: 'air', via: [] }).map(o => o.dest).sort().join() === 'crag,pass');
  const h = atBid(3); give(h, h.players[2], 'presson', 1); h.site = 'peak';
  moveTo(h, 'crag', 'mountain');   // Hollow Crag: other mountain paths exist → window
  check('press on: window when an onward path exists', h.phase === 'move');
}
{ // Bonus (symbol must match, +3), Detour (neighbour by land/river/lake, not sea), holding a treasure back
  const g = atBid(3), [a, b, c] = g.players;
  const take = (p, pred) => { const t = E.GOALS.treasures.find(x => pred(x) && g.treasureDeck.includes(x.id)); g.treasureDeck.splice(g.treasureDeck.indexOf(t.id), 1); p.treasures.push(t.id); return t; };
  // clear everyone's treasures so only ours matter
  g.players.forEach(p => { p.treasures = []; p.curses = []; });   // only our cards matter (a curse here would change the score)
  const t1 = take(b, x => x.site === 'howler'), t2 = take(b, x => x.site === 'howler' && x.id !== t1.id);
  const nb = take(c, x => x.site === 'vine');          // Vine Temple: next to Howler Grove by jungle
  const sea = take(c, x => x.site === 'cove');          // not a neighbour of Howler
  give(g, b, 'bonus_' + t1.sym, 1); give(g, c, 'detour', 1);
  const wrong = E.BONUS.find(x => x !== 'bonus_' + t1.sym); give(g, b, wrong, 1);
  moveTo(g, 'howler');
  check('reveal: window only for players with a Bonus/Detour choice', g.phase === 'reveal' && g.reveal.pending[b.id] && g.reveal.pending[c.id] && !g.reveal.pending[a.id]);
  check('reveal: bonus symbol must match', throws(() => E.act(g, b.id, { type: 'reveal', hold: [], bonus: { [t1.id]: wrong } })));
  check('reveal: can only hold back this site\'s treasures', throws(() => E.act(g, b.id, { type: 'reveal', hold: [nb.id] })));
  E.act(g, b.id, { type: 'reveal', hold: [t2.id], bonus: { [t1.id]: 'bonus_' + t1.sym } });
  check('bonus: +3 with the treasure', b.shownT.includes(t1.id) && b.shownB.length === 1 && E.score(g, b) === 10 + t1.value + 3);
  check('hold: held treasure stays in hand', b.treasures.includes(t2.id));
  check('detour: not to a sea-only neighbour', throws(() => E.act(g, c.id, { type: 'reveal', hold: [], detour: sea.id })));
  E.act(g, c.id, { type: 'reveal', hold: [], detour: nb.id });
  check('detour: scores a neighbour\'s treasure', c.shownT.includes(nb.id) && c.hand.detour === 0 && g.phase === 'draw');
  check('detour: neighbours by land, river, lake only', !E.detourSites('falls').includes('cove') && E.detourSites('falls').includes('vine'));
  invariants(g, 'bonus/detour');
}
{ // blockers: a blocked path can't be bid on; a blocked river edge stops the river further down
  const g = atBid(3), [a] = g.players;
  const P = mv('camp', 'pass');
  g.blockers.land = P.path;
  check('blocker: path gone from the routes', !E.moves('camp', false, g.blockers).some(m => m.path === P.path));
  check('blocker: can\'t bid on it', throws(() => E.act(g, a.id, { type: 'bid', path: P.path, dest: 'pass', amount: 0 })));
  const second = E.PATHS.find(p => p.type === 'river' && p.a === 'vine');
  check('blocker: river blocked further down', E.moves('crag', true, { land: null, water: second.id }).filter(m => m.type === 'river').map(m => m.dest).join() === 'vine');
}
// events: force a given event to the top of the deck and draw it
function eventGame(card) {
  const g = atBid(4), [a] = g.players;
  moveTo(g, 'pass'); while (g.phase === 'move' || g.phase === 'reveal') { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); }
  const drawer = g.players[g.turn];
  g.deck.splice(g.deck.indexOf(card), 1); g.deck.push(card);
  E.act(g, drawer.id, { type: 'take', from: 'deck' });
  return { g, p: drawer };
}
{ // event basics: never in hands or the row; counts as the draw
  const g = newStarted(6);
  check('events: none in starting hands or the row', g.players.every(p => E.EVENTS.every(e => !p.hand[e])) && g.row.every(c => !E.IS_EVENT[c]));
  const { g: h, p } = eventGame('oldmap');
  check('event: resolved by the drawer, no card gained', h.phase === 'event' && h.event.pid === p.id && E.handSize(p.hand) === 0 && h.discardPile.includes('oldmap'));
  check('event: others can\'t resolve it', throws(() => E.act(h, h.players.find(q => q !== p).id, { type: 'event', keep: h.event.options[0] })));
  const keep = h.event.options[0], other = h.event.options[1];
  E.act(h, p.id, { type: 'event', keep });
  check('old map: keep 1, other to the bottom', p.treasures.includes(keep) && h.treasureDeck[0] === other && h.phase === 'draw');
  invariants(h, 'old map');
}
{ const { g, p } = eventGame('monkeys'); const q = g.players.find(x => x !== p); give(g, q, 'jungle', 2);
  E.act(g, p.id, { type: 'event', target: q.id }); check('monkeys: steals a random card', p.hand.jungle === 1 && q.hand.jungle === 1); invariants(g, 'monkeys'); }
{ const { g, p } = eventGame('trader'); const q = g.players.find(x => x !== p && x.treasures.length); const n = q.treasures.length, m = p.treasures.length;
  E.act(g, p.id, { type: 'event', target: q.id }); check('trader: steals a secret treasure', q.treasures.length === n - 1 && p.treasures.length === m + 1); }
{ const { g, p } = eventGame('landbeast');
  check('land beast: land paths only', throws(() => E.act(g, p.id, { type: 'event', path: E.waterPaths()[0] })));
  E.act(g, p.id, { type: 'event', path: E.landPaths()[0] }); check('land beast: placed', g.blockers.land === E.landPaths()[0]); }
{ const { g, p } = eventGame('seabeast'); E.act(g, p.id, { type: 'event', path: E.waterPaths()[2] }); check('sea beast: placed (moves if already out)', g.blockers.water === E.waterPaths()[2]); }
{ const { g, p } = eventGame('fate'); const old = p.destiny, nd = g.event.destiny;
  E.act(g, p.id, { type: 'event', swap: true }); check('book of fate: swap', p.destiny === nd && g.destinyDeck[0] === old); }
{ const { g, p } = eventGame('cursegiver'); const [x, y] = g.players.filter(q => q !== p); const nx = x.curses.length, ny = y.curses.length;
  check('curse-giver: not yourself', throws(() => E.act(g, p.id, { type: 'event', targets: [p.id, x.id] })));
  E.act(g, p.id, { type: 'event', targets: [x.id, y.id] }); check('curse-giver: each draws a curse', x.curses.length === nx + 1 && y.curses.length === ny + 1, [nx, ny, x.curses.length, y.curses.length]); }
{ const { g, p } = eventGame('panda'); const q = g.players.find(x => x !== p); give(g, p, 'sand', 4); give(g, q, 'mountain', 2);
  E.act(g, p.id, { type: 'event', targets: [p.id, q.id] });
  check('panda: both discard (3, or all they have)', g.phase === 'discard' && g.discard[p.id] === 3 && g.discard[q.id] === 2);
  E.act(g, p.id, { type: 'discard', cards: { sand: 3 } }); E.act(g, q.id, { type: 'discard', cards: { mountain: 2 } });
  check('panda: then the draw goes on', g.phase === 'draw' && p.hand.sand === 1); invariants(g, 'panda'); }
{ const { g, p } = eventGame('storm');
  check('storm: everything reshuffled, new row, discard empty (except stale-row redeals)', g.discardPile.length % 4 === 0 && g.row.filter(Boolean).length === 4, g.discardPile);
  const c = g.row[1]; E.act(g, p.id, { type: 'event', slot: 1 });
  check('storm: you take one from the new row', p.hand[c] === 1 && g.phase === 'draw'); invariants(g, 'storm'); }
{ // a bought draw that is an event: the gold is spent, no replacement
  const g = atBid(3);
  moveTo(g, 'pass'); while (g.phase !== 'draw') { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); }
  while (g.draw.stage === 'free') E.act(g, g.players[g.turn].id, { type: 'take', from: 'deck' });
  while (g.phase === 'event') { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); }
  if (g.phase === 'draw' && g.draw.stage === 'buy') {
    const p = g.players[g.turn], gold = p.gold, n = E.handSize(p.hand);
    g.deck.splice(g.deck.indexOf('fate'), 1); g.deck.push('fate');
    E.act(g, p.id, { type: 'take', from: 'deck' });
    check('bought event: 1 gold spent, no card', p.gold === gold - 1 && E.handSize(p.hand) === n && g.phase === 'event');
  }
}
{ // lobby bots: only the host adds/removes them; they play through Bot.actors; rematch keeps them (and the options)
  const g = E.newGame(); E.addPlayer(g, 'host', 'Host', 'h'); E.addPlayer(g, 'x', 'X', 'x');
  check('bots: only the host', throws(() => E.act(g, 'x', { type: 'addBot' })));
  E.act(g, 'host', { type: 'addBot' }); E.act(g, 'host', { type: 'addBot' });
  check('bots: added with names', g.players.filter(p => p.bot).length === 2 && new Set(g.players.map(p => p.name)).size === 4);
  E.act(g, 'host', { type: 'removeBot' });
  check('bots: removed', g.players.filter(p => p.bot).length === 1 && g.players.length === 3);
  E.act(g, 'host', { type: 'addBot' }); E.act(g, 'host', { type: 'setOption', key: 'bidding', value: 'classic' });
  E.start(g);
  check('bots: visible as bots', E.view(g, 'x').players.filter(p => p.bot).length === 2);
  // the humans play by bot logic too, to finish the game
  let n = 0; while (g.phase !== 'over' && n++ < 30000) { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); }
  check('bots: game finishes', g.phase === 'over');
  E.rematch(g);
  check('rematch: lobby with the same players, bots and options', g.phase === 'lobby' && g.players.length === 4 && g.players.filter(p => p.bot).length === 2 && g.options.bidding === 'classic' && g.players.every(p => !p.treasures.length && !p.shownB.length));
  E.start(g); check('rematch: starts again', g.phase === 'pick');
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
