// Driftholm engine checks: simulated bot games + targeted rule tests. Run: npm run test:drift
const E = require('../src/engine.js');
const Bot = require('../src/bot.js');
const G = E.GEO;
let fails = 0;
function check(name, ok, extra) { if (!ok) { fails++; console.log('FAIL', name, extra || ''); } }

function newStarted(n) {
  const g = E.newGame();
  for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'Bot' + i, 't' + i);
  E.start(g); return g;
}
function invariants(g, tag) {
  // resources are conserved: bank + hands = 19 of each
  E.RES.forEach(r => { const s = g.bank[r] + g.players.reduce((a, p) => a + p.res[r], 0); if (s !== 19) check(tag + ' res ' + r, false, s); });
  g.players.forEach(p => E.RES.forEach(r => { if (p.res[r] < 0 || g.bank[r] < 0) check(tag + ' negative', false); }));
  // pieces: on board + in supply = starting supply
  g.players.forEach(p => {
    const ham = Object.values(g.buildings).filter(b => b.owner === p.id && b.type === 'hamlet').length;
    const town = Object.values(g.buildings).filter(b => b.owner === p.id && b.type === 'town').length;
    const tr = Object.values(g.trails).filter(o => o === p.id).length;
    if (ham + p.left.hamlet !== 5 || town + p.left.town !== 4 || tr + p.left.trail !== 15) check(tag + ' pieces', false, p.id);
  });
  // distance rule
  for (const v in g.buildings) if (G.verts[v].adj.some(u => g.buildings[u])) check(tag + ' distance rule', false, v);
}

// ---- geometry ----
check('19 hexes', G.hexes.length === 19);
check('54 vertices', G.verts.length === 54, G.verts.length);
check('72 edges', G.edges.length === 72, G.edges.length);
check('30 coastal edges', G.coast.length === 30, G.coast.length);

// ---- board generation ----
for (let i = 0; i < 200; i++) {
  const g = newStarted(3);
  const b = g.board;
  const hot = h => h.num === 6 || h.num === 8;
  if (G.hexes.some((h, hi) => hot(b.hexes[hi]) && h.nb.some(j => hot(b.hexes[j])))) { check('no adjacent 6/8', false); break; }
  if (b.hexes[b.robber].terrain !== 'dunes' || b.hexes[b.robber].num !== null) { check('robber starts on dunes', false); break; }
}

// ---- simulated games ----
let games = 0, stuck = 0, errors = 0, turnsTot = 0, sevens = 0, trades = 0, armies = 0, longests = 0; const played = {};
for (let n = 0; n < 400; n++) {
  const N = 3 + (n % 2);
  const g = newStarted(N);
  let steps = 0;
  while (g.phase !== 'over' && steps < 20000) {
    steps++;
    const p = g.players.find(q => q.id === Bot.actor(g));
    const a = Bot.next(g, p.id);
    if (!a) { errors++; console.log('bot had no move', p.id); break; }
    try { E.act(g, p.id, a); } catch (e) { errors++; if (errors < 8) console.log('ERR', e.message, JSON.stringify(a)); break; }
    if (a.type === 'roll' && g.dice[0] + g.dice[1] === 7) sevens++;
    if (a.type === 'confirmTrade') trades++;
    if (a.type === 'playCharter') played[a.card] = (played[a.card] || 0) + 1;
    if (a.type === 'endTurn') turnsTot++;
    if (steps % 50 === 0) invariants(g, 'game' + n);
  }
  invariants(g, 'end' + n);
  if (g.phase !== 'over') { stuck++; continue; }
  games++;
  const w = g.players.find(p => p.id === g.winner);
  check('winner has 10+', E.vp(g, w) >= 10);
  if (g.army) armies++; if (g.longest) longests++;
  // charter conservation: deck + held + played guards... every card is somewhere
  const held = g.players.reduce((s, p) => s + E.DEV.reduce((a, d) => a + p.dev[d], 0), 0);
  if (g.devDeck.length + held > 25) check('charter count', false);
  // the bonus holders really qualify
  if (g.army) { const h = g.players.find(p => p.id === g.army); if (h.guards < 3 || g.players.some(q => q !== h && q.guards > h.guards)) check('army holder valid', false, g.players.map(p => p.guards)); }
  if (g.longest) { const L = g.players.map(p => E.trailLength(g, p.id)), hl = E.trailLength(g, g.longest); if (hl < 5 || L.some(x => x > hl)) check('longest holder valid', false, L); }
  JSON.stringify(E.view(g, 'p0'));
}

check('sevens happened', sevens > 100, sevens);
check('player trades happened', trades > 100, trades);
check('all charter kinds played', ['guard', 'causeway', 'bounty', 'embargo'].every(d => played[d] > 20), JSON.stringify(played));
check('armies and longest trails awarded', armies > 50 && longests > 50, armies + ' ' + longests);
check('games finish', stuck === 0, stuck);
check('no bot errors', errors === 0, errors);
console.log({ games, stuck, errors, sevens, trades, played: JSON.stringify(played), armies, longests, avgTurns: (turnsTot / Math.max(1, games)).toFixed(0) });

// ---- targeted rules ----
{ // setup: snake order, second hamlet pays out, trail must touch the new hamlet
  const g = newStarted(3);
  const order = [];
  while (g.phase === 'setup') {
    const p = g.players[g.turn];
    if (E.needsSetup(g) === 'hamlet') {
      order.push(g.turn);
      const before = E.total(p.res);
      const v = E.legal(g, p.id, 'hamlet')[0];
      E.act(g, p.id, { type: 'placeHamlet', v });
      const gained = E.total(p.res) - before;
      const expect = order.length > 3 ? G.verts[v].hexes.filter(hi => g.board.hexes[hi].terrain !== 'dunes').length : 0;
      check('setup payout', gained === expect, gained + ' vs ' + expect);
      let threw = false; try { E.act(g, p.id, { type: 'placeTrail', e: G.edges.findIndex(e => e.a !== v && e.b !== v && g.trails[G.edges.indexOf(e)] === undefined) }); } catch (e) { threw = true; }
      check('setup trail must touch hamlet', threw);
    } else E.act(g, p.id, { type: 'placeTrail', e: E.legal(g, p.id, 'trail')[0] });
  }
  check('snake order', order.join() === '0,1,2,2,1,0', order.join());
  check('play starts with player 0 needing to roll', g.turn === 0 && !g.rolled);
  // cannot build before rolling, cannot act out of turn
  let t1 = false; try { E.act(g, 'p0', { type: 'endTurn' }); } catch (e) { t1 = true; }
  let t2 = false; try { E.act(g, g.players[1].id, { type: 'roll' }); } catch (e) { t2 = true; }
  check('must roll first', t1); check('turn order enforced', t2);
}
{ // production: towns get 2, robber hex produces nothing, 7 produces nothing
  const g = newStarted(3);
  while (g.phase === 'setup') { const p = g.players[g.turn]; E.act(g, p.id, Bot.next(g, p.id)); }
  const hi = g.board.hexes.findIndex(h => h.num === 8);
  const v = G.hexes[hi].verts.find(v => !g.buildings[v] && G.verts[v].adj.every(u => !g.buildings[u]));
  if (v !== undefined) {
    const p = g.players[0];
    g.buildings[v] = { owner: p.id, type: 'town' }; p.left.town--;
    const res = E.TERRAIN[g.board.hexes[hi].terrain];
    const before = p.res[res];
    const rnd = Math.random; let k = 0; const seq = [0.51, 0.51]; // dice 4 + 4
    Math.random = () => seq[k++ % 2];
    E.act(g, p.id, { type: 'roll' });
    Math.random = rnd;
    check('roll was 8', g.dice[0] + g.dice[1] === 8, g.dice);
    check('town gives 2', p.res[res] - before >= 2, p.res[res] - before);
  }
}
{ // bank trade 4:1
  const g = newStarted(3);
  while (g.phase === 'setup') { const p = g.players[g.turn]; E.act(g, p.id, Bot.next(g, p.id)); }
  const p = g.players[0]; g.rolled = true; g.board.ports = []; // no dice (a 7 would block), no harbour rates
  E.RES.forEach(r => { g.bank[r] += p.res[r]; p.res[r] = 0; });
  p.res.timber = 4; g.bank.timber -= 4;
  E.act(g, p.id, { type: 'bankTrade', give: 'timber', get: 'stone' });
  check('4:1 trade', p.res.timber === 0 && p.res.stone === 1);
  let threw = false; try { E.act(g, p.id, { type: 'bankTrade', give: 'stone', get: 'clay' }); } catch (e) { threw = true; }
  check('trade needs 4', threw);
}
{ // trails: an opponent's building cuts the line
  const g = E.newGame(); ['a', 'b', 'c'].forEach(id => E.addPlayer(g, id, id)); E.start(g);
  g.phase = 'play'; g.setup = null; g.rolled = true; g.turn = g.players.findIndex(p => p.id === 'a');
  const e0 = 0, E0 = G.edges[e0]; g.trails[e0] = 'a';
  g.buildings[E0.b] = { owner: 'b', type: 'hamlet' };
  const beyondB = G.verts[E0.b].edges.filter(e => e !== e0);
  const legal = E.legal(g, 'a', 'trail');
  check('opponent building blocks trail', beyondB.every(e => !legal.includes(e)));
  check('trail extends from free end', G.verts[E0.a].edges.filter(e => e !== e0).every(e => legal.includes(e)));
}
{ // seven: discard half (rounded down) if over 7, then the raiders move and steal
  const g = newStarted(3);
  while (g.phase === 'setup') { const p = g.players[g.turn]; E.act(g, p.id, Bot.next(g, p.id)); }
  const [a, b, c] = g.players;
  const give = (p, res) => E.RES.forEach(r => { g.bank[r] += p.res[r]; p.res[r] = 0; const n = res[r] || 0; p.res[r] = n; g.bank[r] -= n; });
  give(a, { timber: 9 }); give(b, { clay: 4, stone: 3 }); give(c, { fleece: 5, barley: 4 });
  const rnd = Math.random; let k = 0; Math.random = () => [0.1, 0.99][k++ % 2]; // 1 + 6
  E.act(g, a.id, { type: 'roll' }); Math.random = rnd;
  check('rolled 7', g.dice[0] + g.dice[1] === 7);
  check('discard list', g.discard && g.discard[a.id] === 4 && g.discard[c.id] === 4 && !g.discard[b.id], JSON.stringify(g.discard));
  let t1 = false; try { E.act(g, a.id, { type: 'endTurn' }); } catch (e) { t1 = true; }
  check('cannot end turn before discards', t1);
  let t2 = false; try { E.act(g, c.id, { type: 'discard', res: { fleece: 3 } }); } catch (e) { t2 = true; }
  check('must discard exact count', t2);
  let t3 = false; try { E.act(g, b.id, { type: 'discard', res: { clay: 1 } }); } catch (e) { t3 = true; }
  check('only listed players discard', t3);
  E.act(g, a.id, { type: 'discard', res: { timber: 4 } });
  let t4 = false; try { E.act(g, a.id, { type: 'moveRobber', hex: 0 }); } catch (e) { t4 = true; }
  check('raiders wait for all discards', t4);
  E.act(g, c.id, { type: 'discard', res: { fleece: 2, barley: 2 } });
  check('discards done', g.discard === null && a.res.timber === 5 && E.total(c.res) === 5);
  // move onto a tile next to b's building and steal
  const bv = +Object.keys(g.buildings).find(v => g.buildings[v].owner === b.id);
  const h = E.GEO.verts[bv].hexes.find(hi => hi !== g.board.robber && !E.GEO.hexes[hi].verts.some(v => g.buildings[v] && g.buildings[v].owner === a.id));
  if (h !== undefined) {
    let t5 = false; try { E.act(g, a.id, { type: 'moveRobber', hex: g.board.robber }); } catch (e) { t5 = true; }
    check('raiders must move', t5);
    let t6 = false; try { E.act(g, a.id, { type: 'moveRobber', hex: h, victim: a.id }); } catch (e) { t6 = true; }
    check('cannot rob yourself', t6);
    const before = E.total(a.res);
    E.act(g, a.id, { type: 'moveRobber', hex: h, victim: b.id });
    check('stole one card', E.total(a.res) === before + 1 && E.total(b.res) === 6 && g.board.robber === h && !g.mustRob);
    invariants(g, 'seven');
  }
}
{ // a raided tile produces nothing; the same number elsewhere still pays
  const g = newStarted(3);
  g.phase = 'play'; g.setup = null; g.turn = 0;
  const p = g.players[0];
  const h = g.board.hexes.findIndex((H, hi) => H.num && H.num !== 7 && g.board.hexes.some((K, ki) => ki !== hi && K.num === H.num));
  const other = g.board.hexes.findIndex((K, ki) => ki !== h && K.num === g.board.hexes[h].num);
  const v1 = E.GEO.hexes[h].verts.find(v => E.GEO.verts[v].hexes.every(x => x === h || g.board.hexes[x].num !== g.board.hexes[h].num));
  const v2 = E.GEO.hexes[other].verts.find(v => E.GEO.verts[v].hexes.every(x => x === other || g.board.hexes[x].num !== g.board.hexes[h].num) && !E.GEO.verts[v].adj.includes(v1) && v !== v1);
  g.buildings[v1] = { owner: p.id, type: 'hamlet' }; g.buildings[v2] = { owner: p.id, type: 'hamlet' };
  g.board.robber = h;
  const num = g.board.hexes[h].num, d1 = Math.min(6, num - 1), d2 = num - d1;
  const rnd = Math.random; let j = 0; Math.random = () => [(d1 - 1) / 6 + 0.01, (d2 - 1) / 6 + 0.01][j++ % 2];
  E.act(g, p.id, { type: 'roll' }); Math.random = rnd;
  const rH = E.TERRAIN[g.board.hexes[h].terrain], rO = E.TERRAIN[g.board.hexes[other].terrain];
  check('rolled the raided number', g.dice[0] + g.dice[1] === num);
  check('raided tile blocked, other pays', E.total(p.res) === 1 && p.res[rO] === 1 && (rH === rO || p.res[rH] === 0), JSON.stringify(p.res));
}
{ // ports: 9 on the coast, no shared corners; rates 3:1 and 2:1
  for (let i = 0; i < 100; i++) {
    const g = newStarted(3), P = g.board.ports;
    const vs = P.flatMap(pt => [E.GEO.edges[pt.edge].a, E.GEO.edges[pt.edge].b]);
    if (P.length !== 9 || new Set(vs).size !== 18 || !P.every(pt => E.GEO.coast.includes(pt.edge))) { check('port layout', false, JSON.stringify(P)); break; }
    if (P.filter(pt => pt.type === 'any').length !== 4 || E.RES.some(r => P.filter(pt => pt.type === r).length !== 1)) { check('port types', false); break; }
  }
  const g = newStarted(3);
  g.phase = 'play'; g.setup = null; g.rolled = true; g.turn = 0;
  const p = g.players[0];
  check('default rate 4', E.tradeRate(g, p, 'clay') === 4);
  const any = g.board.ports.find(pt => pt.type === 'any'), two = g.board.ports.find(pt => pt.type === 'stone');
  g.buildings[E.GEO.edges[any.edge].a] = { owner: p.id, type: 'hamlet' };
  check('3:1 harbour', E.tradeRate(g, p, 'clay') === 3 && E.tradeRate(g, p, 'stone') === 3);
  g.buildings[E.GEO.edges[two.edge].b] = { owner: p.id, type: 'town' };
  check('2:1 harbour', E.tradeRate(g, p, 'stone') === 2 && E.tradeRate(g, p, 'clay') === 3);
  E.RES.forEach(r => { g.bank[r] += p.res[r]; p.res[r] = 0; });
  p.res.stone = 2; g.bank.stone -= 2;
  E.act(g, p.id, { type: 'bankTrade', give: 'stone', get: 'barley' });
  check('2:1 trade', p.res.stone === 0 && p.res.barley === 1);
}
{ // player-to-player trading
  const g = newStarted(4);
  g.phase = 'play'; g.setup = null; g.turn = 0;
  const [a, b, c, d] = g.players;
  const give = (p, res) => E.RES.forEach(r => { g.bank[r] += p.res[r]; p.res[r] = 0; const n = res[r] || 0; p.res[r] = n; g.bank[r] -= n; });
  give(a, { timber: 3 }); give(b, { stone: 2 }); give(c, { stone: 1 }); give(d, {});
  const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };
  check('offer needs roll first', throws(() => E.act(g, a.id, { type: 'offerTrade', give: { timber: 2 }, want: { stone: 2 } })));
  g.rolled = true;
  check('only current player offers', throws(() => E.act(g, b.id, { type: 'offerTrade', give: { stone: 1 }, want: { timber: 1 } })));
  check('cannot offer cards you lack', throws(() => E.act(g, a.id, { type: 'offerTrade', give: { timber: 4 }, want: { stone: 2 } })));
  check('cannot give and want same', throws(() => E.act(g, a.id, { type: 'offerTrade', give: { timber: 1 }, want: { timber: 1 } })));
  check('empty side rejected', throws(() => E.act(g, a.id, { type: 'offerTrade', give: { timber: 2 }, want: {} })));
  check('negative counts ignored', throws(() => E.act(g, a.id, { type: 'offerTrade', give: { timber: 2, clay: -3 }, want: { clay: -1 } })));
  E.act(g, a.id, { type: 'offerTrade', give: { timber: 2 }, want: { stone: 2 } });
  check('offer is public', !!E.view(g, d.id).offer);
  check('offerer cannot reply', throws(() => E.act(g, a.id, { type: 'replyTrade', accept: true })));
  check('cannot accept without the cards', throws(() => E.act(g, c.id, { type: 'replyTrade', accept: true })));
  E.act(g, c.id, { type: 'replyTrade', accept: false });
  check('cannot confirm with a decliner', throws(() => E.act(g, a.id, { type: 'confirmTrade', with: c.id })));
  check('stale offer id rejected', throws(() => E.act(g, b.id, { type: 'replyTrade', id: -5, accept: true })));
  E.act(g, b.id, { type: 'replyTrade', id: g.offer.id, accept: true });
  check('others cannot confirm', throws(() => E.act(g, b.id, { type: 'confirmTrade', with: b.id })));
  E.act(g, a.id, { type: 'confirmTrade', with: b.id });
  check('trade swapped', a.res.timber === 1 && a.res.stone === 2 && b.res.timber === 2 && b.res.stone === 0 && g.offer === null);
  invariants(g, 'trade');
  // accepter spends the cards before confirm -> confirm fails
  E.act(g, a.id, { type: 'offerTrade', give: { stone: 1 }, want: { timber: 1 } });
  E.act(g, b.id, { type: 'replyTrade', accept: true });
  b.res.timber = 0; g.bank.timber += 2;
  check('confirm re-checks accepter cards', throws(() => E.act(g, a.id, { type: 'confirmTrade', with: b.id })) && !g.offer.replies[b.id]);
  // cancel, and end of turn clears offers
  E.act(g, a.id, { type: 'cancelTrade' });
  check('cancel', g.offer === null);
  E.act(g, a.id, { type: 'offerTrade', give: { stone: 1 }, want: { clay: 1 } });
  E.act(g, a.id, { type: 'endTurn' });
  check('end turn clears offer', g.offer === null && g.turnOffers === 0);
  check('no reply without offer', throws(() => E.act(g, c.id, { type: 'replyTrade', accept: false })));
}
{ // charters
  const g = newStarted(3);
  g.phase = 'play'; g.setup = null; g.turn = 0;
  const [a, b, c] = g.players;
  const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };
  const give = (p, res) => E.RES.forEach(r => { g.bank[r] += p.res[r]; p.res[r] = 0; const n = res[r] || 0; p.res[r] = n; g.bank[r] -= n; });
  check('25 charters', g.devDeck.length === 25 && g.devDeck.filter(d => d === 'guard').length === 14 && g.devDeck.filter(d => d === 'monument').length === 5);
  give(a, { fleece: 1, barley: 1, stone: 1 });
  check('buy needs roll', throws(() => E.act(g, a.id, { type: 'buyCharter' })));
  g.rolled = true;
  g.devDeck.push('guard');
  E.act(g, a.id, { type: 'buyCharter' });
  check('bought guard', a.dev.guard === 1 && E.total(a.res) === 0 && g.devDeck.length === 25);
  check('cannot play on the turn bought', throws(() => E.act(g, a.id, { type: 'playCharter', card: 'guard' })));
  check('view hides charters', E.view(g, b.id).players.find(p => p.id === a.id).dev === null && E.view(g, b.id).players.find(p => p.id === a.id).devCount === 1);
  E.act(g, a.id, { type: 'endTurn' }); // newly bought charters become playable next turn
  g.rolled = false; g.turn = 0;
  // guard before rolling: raiders first, then roll
  E.act(g, a.id, { type: 'playCharter', card: 'guard' });
  check('guard sets raiders', g.mustRob && a.guards === 1 && a.dev.guard === 0);
  check('cannot roll before moving raiders', throws(() => E.act(g, a.id, { type: 'roll' })));
  const h = g.board.robber === 0 ? 1 : 0;
  E.act(g, a.id, { type: 'moveRobber', hex: h, victim: E.robVictims(g, a.id, h)[0] });
  check('one charter per turn', (() => { a.dev.bounty = 1; return throws(() => E.act(g, a.id, { type: 'playCharter', card: 'bounty', res: ['clay', 'clay'] })); })());
  // largest army: 3 guards; overtaking needs strictly more
  g.devPlayed = false; a.guards = 2; a.dev.guard = 1; g.mustRob = false;
  E.act(g, a.id, { type: 'playCharter', card: 'guard' });
  check('strongest watch at 3', g.army === a.id && E.publicVp(g, a) >= 2);
  g.mustRob = false; g.devPlayed = false;
  b.guards = 3; b.dev.guard = 1; g.turn = 1; g.rolled = true;
  E.act(g, b.id, { type: 'playCharter', card: 'guard' });
  check('overtake with 4 vs 3', g.army === b.id);
  g.mustRob = false; g.devPlayed = false; g.turn = 0; a.guards = 3; a.dev.guard = 1;
  E.act(g, a.id, { type: 'playCharter', card: 'guard' });
  check('tie does not take it', g.army === b.id, g.army);
  g.mustRob = false; g.devPlayed = false;
  // bounty
  g.turn = 2; const before = E.total(c.res); c.dev.bounty = 1;
  E.act(g, c.id, { type: 'playCharter', card: 'bounty', res: ['stone', 'stone'] });
  check('bounty gives 2', E.total(c.res) === before + 2);
  g.devPlayed = false;
  // embargo
  give(a, { clay: 3 }); give(b, { clay: 2, stone: 1 }); give(c, { clay: 1 }); c.dev.embargo = 1;
  E.act(g, c.id, { type: 'playCharter', card: 'embargo', res: 'clay' });
  check('embargo collects all', c.res.clay === 6 && a.res.clay === 0 && b.res.clay === 0 && b.res.stone === 1);
  g.devPlayed = false;
  // monuments: hidden, not playable, count towards winning
  check('monument not playable', (() => { c.dev.monument = 1; return throws(() => E.act(g, c.id, { type: 'playCharter', card: 'monument' })); })());
  check('monument hidden from others', E.view(g, a.id).players.find(p => p.id === c.id).vp === E.publicVp(g, c) && E.view(g, c.id).players.find(p => p.id === c.id).vp === E.publicVp(g, c) + 1);
  invariants(g, 'charters');
}
{ // causeway: two free trails, even before rolling; must be placed before anything else
  const g = newStarted(3);
  while (g.phase === 'setup') { const p = g.players[g.turn]; E.act(g, p.id, Bot.next(g, p.id)); }
  const p = g.players[0]; p.dev.causeway = 1;
  const before = E.total(p.res), left = p.left.trail;
  E.act(g, p.id, { type: 'playCharter', card: 'causeway' });
  check('causeway gives 2', g.freeTrails === 2);
  let t1 = false; try { E.act(g, p.id, { type: 'roll' }); } catch (e) { t1 = true; }
  check('place free trails before rolling', t1);
  E.act(g, p.id, { type: 'placeTrail', e: E.legal(g, p.id, 'trail')[0] });
  E.act(g, p.id, { type: 'placeTrail', e: E.legal(g, p.id, 'trail')[0] });
  check('free trails cost nothing', E.total(p.res) === before && p.left.trail === left - 2 && g.freeTrails === 0);
}
{ // monument win on your own turn
  const g = newStarted(3);
  g.phase = 'play'; g.setup = null; g.turn = 0; g.rolled = true;
  const p = g.players[0];
  [0, 6, 12, 18].forEach((v, i) => { const vv = E.GEO.verts.findIndex((V, k) => !g.buildings[k] && V.adj.every(u => !g.buildings[u])); g.buildings[vv] = { owner: p.id, type: 'town' }; p.left.town--; });
  p.dev.monument = 1; // 8 + 1 = 9
  E.RES.forEach(r => { g.bank[r] += p.res[r]; p.res[r] = 0; });
  p.res.fleece = 1; p.res.barley = 1; p.res.stone = 1; g.bank.fleece--; g.bank.barley--; g.bank.stone--;
  g.devDeck.push('monument');
  E.act(g, p.id, { type: 'buyCharter' });
  check('monument wins', g.phase === 'over' && g.winner === p.id && g.results[0].monuments === 2, g.phase);
}
{ // longest trail: 5+, holder keeps ties, cut by a building, tie among others -> nobody
  const g = E.newGame(); ['a', 'b', 'c'].forEach(id => E.addPlayer(g, id, id)); E.start(g);
  g.phase = 'play'; g.setup = null; g.rolled = true;
  const pl = id => g.players.find(p => p.id === id);
  // build a path of n edges along the coast for a player
  const path = (start, n) => { const out = []; let v = start; const used = new Set();
    for (let i = 0; i < n; i++) { const e = E.GEO.verts[v].edges.find(x => !used.has(x) && E.GEO.edges[x].hexes.length === 1 && g.trails[x] === undefined); used.add(e); out.push(e); const Ed = E.GEO.edges[e]; v = Ed.a === v ? Ed.b : Ed.a; }
    return out; };
  const c0 = E.GEO.edges[E.GEO.coast[0]].a;
  const pa = path(c0, 6);
  const len = (id) => E.trailLength(g, id);
  const lay = (id, es) => es.forEach(e => { g.trails[e] = id; pl(id).left.trail--; });
  g.turn = g.players.findIndex(p => p.id === 'a');
  lay('a', pa.slice(0, 4));
  pl('a').res.timber = 1; pl('a').res.clay = 1; g.bank.timber--; g.bank.clay--;
  E.act(g, 'a', { type: 'placeTrail', e: pa[4] });
  check('5 trails -> longest', g.longest === 'a' && len('a') === 5, len('a'));
  // b builds an equal-length trail elsewhere: a keeps it
  const c1 = E.GEO.edges[E.GEO.coast[15]].a;
  const pb = path(c1, 6);
  lay('b', pb.slice(0, 4));
  g.turn = g.players.findIndex(p => p.id === 'b');
  pl('b').res.timber = 2; pl('b').res.clay = 2; g.bank.timber -= 2; g.bank.clay -= 2;
  E.act(g, 'b', { type: 'placeTrail', e: pb[4] });
  check('tie: holder keeps', g.longest === 'a');
  E.act(g, 'b', { type: 'placeTrail', e: pb[5] });
  check('6 beats 5', g.longest === 'b' && len('b') === 6);
  // c cuts b's trail in the middle with a hamlet (via setup-style direct placement + recompute through a real hamlet build)
  let cutRan = false;
  for (let i = 2; i <= 4 && !cutRan; i++) {
    const A = E.GEO.edges[pb[i - 1]], B = E.GEO.edges[pb[i]];
    const mid = (A.a === B.a || A.a === B.b) ? A.a : A.b;
    const spur = E.GEO.verts[mid].edges.find(x => g.trails[x] === undefined);
    if (spur === undefined || g.buildings[mid] || !E.GEO.verts[mid].adj.every(u => !g.buildings[u])) continue;
    g.trails[spur] = 'c'; pl('c').left.trail--;
    g.turn = g.players.findIndex(p => p.id === 'c');
    const C = pl('c'); E.RES.forEach(r => { g.bank[r] += C.res[r]; C.res[r] = 0; }); C.res.timber = 1; C.res.clay = 1; C.res.fleece = 1; C.res.barley = 1; ['timber', 'clay', 'fleece', 'barley'].forEach(r => g.bank[r]--);
    E.act(g, 'c', { type: 'placeHamlet', v: mid });
    check('cut trail is shorter', len('b') === Math.max(i, 6 - i), len('b'));
    check('after cut: a (5) gets it back', g.longest === 'a', g.longest);
    cutRan = true;
  }
  check('trail cut test ran', cutRan);
  invariants(g, 'longest');
}
{ // view hides other hands
  const g = newStarted(3);
  const v = E.view(g, 'p0');
  check('own hand visible', !!v.players.find(p => p.id === 'p0').res);
  check('others hidden', v.players.filter(p => p.id !== 'p0').every(p => p.res === null));
}
{ // rematch
  const g = newStarted(3); g.phase = 'over'; g.players[2].online = false;
  E.rematch(g);
  check('rematch', g.phase === 'lobby' && g.players.length === 2 && g.board === null);
}
console.log(fails ? `${fails} FAILURES` : 'all checks passed');
process.exit(fails ? 1 : 0);
