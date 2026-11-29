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
let games = 0, stuck = 0, errors = 0, turnsTot = 0;
for (let n = 0; n < 400; n++) {
  const N = 3 + (n % 2);
  const g = newStarted(N);
  let steps = 0;
  while (g.phase !== 'over' && steps < 20000) {
    steps++;
    const p = g.players[g.turn];
    const a = Bot.next(g, p.id);
    try { E.act(g, p.id, a); } catch (e) { errors++; if (errors < 8) console.log('ERR', e.message, JSON.stringify(a)); E.act(g, p.id, g.rolled ? { type: 'endTurn' } : { type: 'roll' }); }
    if (a.type === 'endTurn') turnsTot++;
    if (steps % 50 === 0) invariants(g, 'game' + n);
  }
  invariants(g, 'end' + n);
  if (g.phase !== 'over') { stuck++; continue; }
  games++;
  const w = g.players.find(p => p.id === g.winner);
  check('winner has 10+', E.vp(g, w) >= 10);
  JSON.stringify(E.view(g, 'p0'));
}
// M1 has no discarding on 7 and no extra VP sources, so dumb bots can hoard the bank dry or box themselves in.
check('games mostly finish', stuck <= 40, stuck);
check('no bot errors', errors === 0, errors);
console.log({ games, stuck, errors, avgTurns: (turnsTot / Math.max(1, games)).toFixed(0) });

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
  const p = g.players[0]; E.act(g, p.id, { type: 'roll' });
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
