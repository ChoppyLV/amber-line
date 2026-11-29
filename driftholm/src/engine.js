// Driftholm rules engine — pure, host-authoritative. Works in browser and node.
const Engine = (function () {
  const RES = ['timber', 'clay', 'fleece', 'barley', 'stone'];
  const TERRAIN = { forest: 'timber', claypit: 'clay', meadow: 'fleece', field: 'barley', crag: 'stone', dunes: null };
  const TERRAIN_NAME = { forest: 'Pinewood', claypit: 'Claybank', meadow: 'Meadow', field: 'Barley field', crag: 'Crag', dunes: 'Dunes' };
  const COST = {
    trail: { timber: 1, clay: 1 },
    hamlet: { timber: 1, clay: 1, fleece: 1, barley: 1 },
    town: { barley: 2, stone: 3 },
    charter: { fleece: 1, barley: 1, stone: 1 },
  };
  // charters (development cards)
  const DEV = ['guard', 'monument', 'causeway', 'bounty', 'embargo'];
  const DEV_COUNT = { guard: 14, monument: 5, causeway: 2, bounty: 2, embargo: 2 };
  const ARMY_MIN = 3, TRAIL_MIN = 5, BONUS_VP = 2;
  const PIECES = { trail: 15, hamlet: 5, town: 4 };
  const BANK_EACH = 19, WIN_VP = 10, MIN_PLAYERS = 3, MAX_PLAYERS = 4;
  const PLAYER_COLORS = ['#d8413a', '#2d6ad3', '#f1ece0', '#e08a1a'];

  // ---------- board geometry (fixed 19-hex island, pointy-top, axial coords) ----------
  const GEO = (function () {
    const S = 100, R3 = Math.sqrt(3);
    const hexes = [];
    for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) if (Math.abs(q + r) <= 2) hexes.push({ q, r });
    const verts = [], vkey = {}, edges = [], ekey = {};
    hexes.forEach((h, hi) => {
      h.x = S * R3 * (h.q + h.r / 2); h.y = S * 1.5 * h.r;
      h.verts = []; h.edges = [];
      for (let i = 0; i < 6; i++) {
        const ang = (60 * i - 30) * Math.PI / 180;
        const x = h.x + S * Math.cos(ang), y = h.y + S * Math.sin(ang);
        const k = Math.round(x) + ',' + Math.round(y);
        if (vkey[k] === undefined) { vkey[k] = verts.length; verts.push({ x, y, hexes: [], edges: [], adj: [] }); }
        const v = vkey[k]; h.verts.push(v); verts[v].hexes.push(hi);
      }
      for (let i = 0; i < 6; i++) {
        const a = h.verts[i], b = h.verts[(i + 1) % 6];
        const k = Math.min(a, b) + '-' + Math.max(a, b);
        if (ekey[k] === undefined) {
          ekey[k] = edges.length; edges.push({ a: Math.min(a, b), b: Math.max(a, b), hexes: [] });
          verts[a].edges.push(ekey[k]); verts[b].edges.push(ekey[k]); verts[a].adj.push(b); verts[b].adj.push(a);
        }
        h.edges.push(ekey[k]); edges[ekey[k]].hexes.push(hi);
      }
    });
    // hex neighbours
    const hk = {}; hexes.forEach((h, i) => hk[h.q + ',' + h.r] = i);
    const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    hexes.forEach(h => { h.nb = DIRS.map(([dq, dr]) => hk[(h.q + dq) + ',' + (h.r + dr)]).filter(x => x !== undefined); });
    // coastal edges, ordered around the island
    const coast = edges.map((e, i) => i).filter(i => edges[i].hexes.length === 1);
    const mid = i => { const e = edges[i]; return [(verts[e.a].x + verts[e.b].x) / 2, (verts[e.a].y + verts[e.b].y) / 2]; };
    coast.sort((i, j) => Math.atan2(mid(i)[1], mid(i)[0]) - Math.atan2(mid(j)[1], mid(j)[0]));
    return { S, hexes, verts, edges, coast };
  })();

  // Seeded randomness: everything random in a game comes from g.rng, so seed + the list of actions replays it exactly.
  function rnd(g) { g.rng = (g.rng + 0x6D2B79F5) >>> 0; let t = g.rng; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function seedGame(g, seed) { g.seed = (seed === undefined || seed === null ? Math.floor(Math.random() * 4294967296) : seed) >>> 0; g.rng = g.seed; }
  function shuffle(g, a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(g) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const emptyDev = () => { const o = {}; DEV.forEach(d => o[d] = 0); return o; };
  const emptyRes = () => { const o = {}; RES.forEach(r => o[r] = 0); return o; };
  const total = res => RES.reduce((s, r) => s + (res[r] || 0), 0);

  function makeBoard(g) {
    const terr = shuffle(g, [].concat(Array(4).fill('forest'), Array(3).fill('claypit'), Array(4).fill('meadow'),
      Array(4).fill('field'), Array(3).fill('crag'), ['dunes']));
    const NUMS = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
    let nums;
    for (let guard = 0; guard < 2000; guard++) {
      const pool = shuffle(g, NUMS.slice()); nums = terr.map(t => t === 'dunes' ? null : pool.pop());
      const hot = i => nums[i] === 6 || nums[i] === 8;
      if (!GEO.hexes.some((h, i) => hot(i) && h.nb.some(j => hot(j)))) break; // no adjacent 6/8
    }
    const hexes = terr.map((t, i) => ({ terrain: t, num: nums[i] }));
    // 9 harbours spread evenly around the coast (every 3–4 coastal edges, so no two share a corner)
    const types = shuffle(g, ['any', 'any', 'any', 'any'].concat(RES));
    const k = Math.floor(rnd(g) * GEO.coast.length);
    const ports = types.map((type, i) => ({ edge: GEO.coast[(Math.round(i * GEO.coast.length / 9) + k) % GEO.coast.length], type }));
    return { hexes, robber: terr.indexOf('dunes'), ports };
  }

  function newGame() {
    return { phase: 'lobby', players: [], board: null, buildings: {}, trails: {}, bank: null,
      turn: 0, rolled: false, dice: null, setup: null, discard: null, mustRob: false, offer: null, turnOffers: 0,
      devDeck: [], devPlayed: false, freeTrails: 0, army: null, longest: null, log: [], seq: 0, winner: null, results: null };
  }
  function log(g, msg) { g.log.push(msg); if (g.log.length > 80) g.log.shift(); }

  function addPlayer(g, id, name, token) {
    if (g.phase !== 'lobby') throw new Error('Game already started');
    if (g.players.length >= MAX_PLAYERS) throw new Error(`Game is full (${MAX_PLAYERS} players)`);
    g.players.push({ id, name: String(name || 'Player').slice(0, 16), token, color: null, res: emptyRes(),
      left: { ...PIECES }, online: true, dev: emptyDev(), newDev: emptyDev(), guards: 0 });
  }

  function rematch(g) {
    if (g.phase !== 'over') throw new Error('Game is not over yet');
    const keep = g.players.filter(p => p.online);
    const fresh = newGame();
    for (const k in g) delete g[k];
    Object.assign(g, fresh);
    keep.forEach(p => addPlayer(g, p.id, p.name, p.token));
    log(g, 'Rematch! Back in the waiting room.');
  }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    seedGame(g, seed);
    shuffle(g, g.players);
    g.players.forEach((p, i) => p.color = PLAYER_COLORS[i]);
    g.board = makeBoard(g);
    g.bank = {}; RES.forEach(r => g.bank[r] = BANK_EACH);
    g.devDeck = shuffle(g, [].concat(...DEV.map(d => Array(DEV_COUNT[d]).fill(d))));
    const n = g.players.length, order = [];
    for (let i = 0; i < n; i++) order.push(i);
    for (let i = n - 1; i >= 0; i--) order.push(i);
    g.setup = { order, step: 0, last: null };
    g.phase = 'setup'; g.turn = 0;
    log(g, 'The island is charted. Each player places a hamlet and a trail, then again in reverse order.');
  }

  function player(g, pid) { const p = g.players.find(p => p.id === pid); if (!p) throw new Error('Unknown player'); return p; }
  function current(g) { return g.players[g.turn]; }

  // ---------- placement rules (work on full state or on a view: both have the same public fields) ----------
  function distanceOk(g, v) { return !g.buildings[v] && GEO.verts[v].adj.every(u => !g.buildings[u]); }
  function touchesOwnTrail(g, pid, v) { return GEO.verts[v].edges.some(e => g.trails[e] === pid); }
  function trailOk(g, pid, e) {
    if (g.trails[e] !== undefined) return false;
    const E = GEO.edges[e];
    return [E.a, E.b].some(v => {
      const b = g.buildings[v];
      if (b && b.owner === pid) return true;
      if (b && b.owner !== pid) return false; // an opponent's building cuts the line
      return GEO.verts[v].edges.some(x => x !== e && g.trails[x] === pid);
    });
  }
  function needsSetup(g) { return g.phase === 'setup' ? (g.setup.last === null ? 'hamlet' : 'trail') : null; }

  function legal(g, pid, kind) {
    const out = [];
    if (kind === 'hamlet') {
      for (let v = 0; v < GEO.verts.length; v++) if (distanceOk(g, v) && (g.phase === 'setup' || touchesOwnTrail(g, pid, v))) out.push(v);
    } else if (kind === 'town') {
      for (const v in g.buildings) if (g.buildings[v].owner === pid && g.buildings[v].type === 'hamlet') out.push(+v);
    } else if (kind === 'trail') {
      if (g.phase === 'setup') { const v = g.setup.last; if (v !== null) GEO.verts[v].edges.forEach(e => { if (g.trails[e] === undefined) out.push(e); }); }
      else for (let e = 0; e < GEO.edges.length; e++) if (trailOk(g, pid, e)) out.push(e);
    }
    return out;
  }

  function canPay(p, cost) { return RES.every(r => (p.res[r] || 0) >= (cost[r] || 0)); }
  function pay(g, p, cost) {
    if (!canPay(p, cost)) throw new Error('Not enough resources');
    RES.forEach(r => { const n = cost[r] || 0; p.res[r] -= n; g.bank[r] += n; });
  }
  function gain(g, p, r, n) { n = Math.min(n, g.bank[r]); p.res[r] += n; g.bank[r] -= n; return n; }

  function publicVp(g, p) {
    let n = 0;
    for (const v in g.buildings) { const b = g.buildings[v]; if (b.owner === p.id) n += b.type === 'town' ? 2 : 1; }
    if (g.army === p.id) n += BONUS_VP;
    if (g.longest === p.id) n += BONUS_VP;
    return n;
  }
  function vp(g, p) { return publicVp(g, p) + (p.dev ? p.dev.monument : 0); }

  // ---- longest trail: longest simple path over a player's trails; an opponent's building cuts it ----
  function trailLength(g, pid) {
    const mine = GEO.edges.map((E, i) => i).filter(e => g.trails[e] === pid);
    if (!mine.length) return 0;
    const used = new Set(); let best = 0;
    const blocked = v => g.buildings[v] && g.buildings[v].owner !== pid;
    function dfs(v, len) {
      if (len > best) best = len;
      if (len > 0 && blocked(v)) return; // can end at an opponent's building, not pass through
      GEO.verts[v].edges.forEach(e => {
        if (g.trails[e] !== pid || used.has(e)) return;
        used.add(e); const E = GEO.edges[e]; dfs(E.a === v ? E.b : E.a, len + 1); used.delete(e);
      });
    }
    const starts = new Set(); mine.forEach(e => { starts.add(GEO.edges[e].a); starts.add(GEO.edges[e].b); });
    starts.forEach(v => dfs(v, 0));
    return best;
  }
  function updateLongest(g) {
    const len = {}; g.players.forEach(p => len[p.id] = trailLength(g, p.id));
    const max = Math.max(...Object.values(len)), was = g.longest;
    let now;
    if (was && len[was] >= TRAIL_MIN && len[was] === max) now = was;           // holder keeps it on a tie
    else if (max < TRAIL_MIN) now = null;
    else { const top = g.players.filter(p => len[p.id] === max); now = top.length === 1 ? top[0].id : null; } // tie among others: nobody
    if (now !== was) {
      g.longest = now;
      if (now) log(g, `${player(g, now).name} now has the Longest Trail (${len[now]}).`);
      else log(g, 'Nobody holds the Longest Trail now.');
    }
  }
  function updateArmy(g, p) {
    const holder = g.army && player(g, g.army);
    if (p.guards >= ARMY_MIN && g.army !== p.id && (!holder || p.guards > holder.guards)) {
      g.army = p.id; log(g, `${p.name} now has the Strongest Watch (${p.guards} guards).`);
    }
  }

  function produce(g, sum) {
    // who gets what from this roll
    const want = {}; RES.forEach(r => want[r] = {});
    GEO.hexes.forEach((h, hi) => {
      const H = g.board.hexes[hi];
      if (H.num !== sum || hi === g.board.robber) return;
      const r = TERRAIN[H.terrain];
      h.verts.forEach(v => { const b = g.buildings[v]; if (b) want[r][b.owner] = (want[r][b.owner] || 0) + (b.type === 'town' ? 2 : 1); });
    });
    const got = [];
    RES.forEach(r => {
      const ids = Object.keys(want[r]); if (!ids.length) return;
      const need = ids.reduce((s, id) => s + want[r][id], 0);
      // bank shortage: nobody gets it, unless only one player is owed (they take what's left)
      if (need > g.bank[r] && ids.length > 1) { log(g, `The bank is short of ${r} — nobody receives it.`); return; }
      ids.forEach(id => { const n = gain(g, player(g, id), r, want[r][id]); if (n) got.push(`${player(g, id).name} +${n} ${r}`); });
    });
    if (got.length) log(g, got.join(', ') + '.');
    else log(g, 'Nothing is produced.');
  }

  function checkWin(g) {
    const p = current(g);
    if (g.phase === 'play' && vp(g, p) >= WIN_VP) finish(g, p);
  }
  function finish(g, winner) {
    g.phase = 'over'; g.winner = winner.id;
    g.results = g.players.map(p => ({ id: p.id, name: p.name, color: p.color, vp: vp(g, p),
      hamlets: PIECES.hamlet - p.left.hamlet, towns: PIECES.town - p.left.town, monuments: p.dev.monument,
      army: g.army === p.id, longest: g.longest === p.id })).sort((a, b) => b.vp - a.vp);
    log(g, `${winner.name} reaches ${vp(g, winner)} points and wins!`);
  }

  function requireMain(g, p) {
    if (g.phase !== 'play') throw new Error('Not in play');
    if (current(g) !== p) throw new Error('Not your turn');
    if (!g.rolled) throw new Error('Roll the dice first');
    if (g.discard) throw new Error('Waiting for players to discard');
    if (g.mustRob) throw new Error('Move the raiders first');
  }

  function act(g, pid, a) {
    const p = player(g, pid);
    if (g.phase === 'over') throw new Error('The game is over');
    switch (a.type) {
      case 'placeHamlet': {
        const v = a.v | 0;
        if (g.phase === 'setup') {
          if (current(g) !== p) throw new Error('Not your turn');
          if (needsSetup(g) !== 'hamlet') throw new Error('Place your trail first');
          if (v < 0 || v >= GEO.verts.length || !distanceOk(g, v)) throw new Error('Too close to another building');
          g.buildings[v] = { owner: p.id, type: 'hamlet' }; p.left.hamlet--; g.setup.last = v;
          updateLongest(g);
          if (g.setup.step >= g.players.length) { // second hamlet: collect from its tiles
            const got = [];
            GEO.verts[v].hexes.forEach(hi => { const r = TERRAIN[g.board.hexes[hi].terrain]; if (r && gain(g, p, r, 1)) got.push(r); });
            log(g, `${p.name} placed a hamlet${got.length ? ' and collected ' + got.join(', ') : ''}.`);
          } else log(g, `${p.name} placed a hamlet.`);
          break;
        }
        requireMain(g, p);
        if (!p.left.hamlet) throw new Error('No hamlets left');
        if (!legal(g, pid, 'hamlet').includes(v)) throw new Error('You cannot build a hamlet there');
        pay(g, p, COST.hamlet);
        g.buildings[v] = { owner: p.id, type: 'hamlet' }; p.left.hamlet--;
        log(g, `${p.name} built a hamlet.`);
        updateLongest(g);
        break;
      }
      case 'placeTrail': {
        const e = a.e | 0;
        if (g.phase === 'setup') {
          if (current(g) !== p) throw new Error('Not your turn');
          if (needsSetup(g) !== 'trail') throw new Error('Place your hamlet first');
          if (!legal(g, pid, 'trail').includes(e)) throw new Error('The trail must touch the hamlet you just placed');
          g.trails[e] = p.id; p.left.trail--;
          log(g, `${p.name} placed a trail.`);
          updateLongest(g);
          g.setup.last = null; g.setup.step++;
          if (g.setup.step >= g.setup.order.length) {
            g.phase = 'play'; g.setup = null; g.turn = 0; g.rolled = false;
            log(g, `Setup done. ${current(g).name} rolls first.`);
          } else g.turn = g.setup.order[g.setup.step];
          break;
        }
        const free = g.freeTrails > 0 && g.phase === 'play' && current(g) === p && !g.discard && !g.mustRob;
        if (!free) requireMain(g, p);
        if (!p.left.trail) throw new Error('No trails left');
        if (e < 0 || e >= GEO.edges.length || !trailOk(g, pid, e)) throw new Error('A trail must connect to your trails or buildings');
        if (free) g.freeTrails--; else pay(g, p, COST.trail);
        g.trails[e] = p.id; p.left.trail--;
        if (!p.left.trail) g.freeTrails = 0;
        // a Causeway's second trail may have nowhere to go: don't leave the turn stuck waiting for it
        if (g.freeTrails && !legal(g, p.id, 'trail').length) { g.freeTrails = 0; log(g, `${p.name} has nowhere to build the second Causeway trail.`); }
        log(g, `${p.name} built a trail${free ? ' (Causeway)' : ''}.`);
        updateLongest(g);
        break;
      }
      case 'upgrade': {
        requireMain(g, p);
        const v = a.v | 0, b = g.buildings[v];
        if (!b || b.owner !== p.id || b.type !== 'hamlet') throw new Error('Pick one of your hamlets');
        if (!p.left.town) throw new Error('No towns left');
        pay(g, p, COST.town);
        b.type = 'town'; p.left.town--; p.left.hamlet++;
        log(g, `${p.name} grew a hamlet into a town.`);
        break;
      }
      case 'roll': {
        if (g.phase !== 'play' || current(g) !== p) throw new Error('Not your turn');
        if (g.rolled) throw new Error('Already rolled');
        if (g.mustRob) throw new Error('Move the raiders first');
        if (g.freeTrails) throw new Error('Place your free trails first');
        const d = [1 + Math.floor(rnd(g) * 6), 1 + Math.floor(rnd(g) * 6)];
        g.dice = d; g.rolled = true;
        const sum = d[0] + d[1];
        log(g, `${p.name} rolled ${sum}.`);
        if (sum !== 7) { produce(g, sum); break; }
        // seven: everyone holding more than 7 cards discards half, then the raiders move
        const dis = {};
        g.players.forEach(q => { const n = total(q.res); if (n > 7) dis[q.id] = Math.floor(n / 2); });
        g.discard = Object.keys(dis).length ? dis : null;
        g.mustRob = true;
        log(g, 'Seven! Raiders land.' + (g.discard ? ' ' + Object.keys(dis).map(id => `${player(g, id).name} must discard ${dis[id]}`).join(', ') + '.' : ''));
        break;
      }
      case 'discard': {
        const need = g.discard && g.discard[p.id];
        if (!need) throw new Error('You do not need to discard');
        const give = {}; let n = 0;
        RES.forEach(r => { const k = Math.max(0, a.res && a.res[r] | 0); give[r] = k; n += k; });
        if (n !== need) throw new Error(`Discard exactly ${need} cards`);
        pay(g, p, give);
        delete g.discard[p.id];
        if (!Object.keys(g.discard).length) g.discard = null;
        log(g, `${p.name} discarded ${need} cards.`);
        break;
      }
      case 'moveRobber': {
        if (g.phase !== 'play' || current(g) !== p) throw new Error('Not your turn');
        if (!g.mustRob) throw new Error('You cannot move the raiders now');
        if (g.discard) throw new Error('Waiting for players to discard');
        const h = a.hex | 0;
        if (h < 0 || h >= GEO.hexes.length || h === g.board.robber) throw new Error('Move the raiders to a different tile');
        const vics = robVictims(g, p.id, h);
        let msg = `${p.name} sent the raiders to the ${TERRAIN_NAME[g.board.hexes[h].terrain]} (${g.board.hexes[h].num || "–"})`;
        if (vics.length) {
          if (!vics.includes(a.victim)) throw new Error('Pick a player to rob');
          const v = player(g, a.victim);
          const bag = []; RES.forEach(r => { for (let i = 0; i < v.res[r]; i++) bag.push(r); });
          const r = bag[Math.floor(rnd(g) * bag.length)];
          v.res[r]--; p.res[r]++;
          msg += ` and stole a card from ${v.name}`;
        }
        g.board.robber = h; g.mustRob = false;
        log(g, msg + '.');
        break;
      }
      // ---- player-to-player trading: the current player offers to everyone, others accept or decline,
      //      the offerer completes the trade with one accepter. No counter-offers.
      case 'offerTrade': {
        requireMain(g, p);
        const give = cleanRes(a.give), want = cleanRes(a.want);
        if (!total(give) || !total(want)) throw new Error('Offer at least one card and ask for at least one');
        if (RES.some(r => give[r] && want[r])) throw new Error('You cannot give and ask for the same resource');
        if (!canPay(p, give)) throw new Error('You do not have those cards');
        g.offer = { id: g.seq + 1, from: p.id, give, want, replies: {} };
        g.turnOffers++;
        log(g, `${p.name} offers ${resText(give)} for ${resText(want)}.`);
        break;
      }
      case 'replyTrade': {
        const o = g.offer;
        if (!o || (a.id !== undefined && a.id !== o.id)) throw new Error('That offer is gone');
        if (o.from === p.id) throw new Error('You cannot answer your own offer');
        if (a.accept && !canPay(p, o.want)) throw new Error('You do not have the cards asked for');
        o.replies[p.id] = a.accept ? 'accept' : 'decline';
        break;
      }
      case 'cancelTrade': {
        if (!g.offer || g.offer.from !== p.id) throw new Error('No offer to cancel');
        g.offer = null;
        log(g, `${p.name} withdrew the offer.`);
        break;
      }
      case 'confirmTrade': {
        requireMain(g, p);
        const o = g.offer;
        if (!o || o.from !== p.id) throw new Error('No offer to complete');
        if (o.replies[a.with] !== 'accept') throw new Error('That player has not accepted');
        const q = player(g, a.with);
        if (!canPay(p, o.give)) throw new Error('You no longer have the cards you offered');
        if (!canPay(q, o.want)) { delete o.replies[q.id]; throw new Error(`${q.name} no longer has the cards`); }
        RES.forEach(r => { p.res[r] += o.want[r] - o.give[r]; q.res[r] += o.give[r] - o.want[r]; });
        g.offer = null;
        log(g, `${p.name} traded ${resText(o.give)} to ${q.name} for ${resText(o.want)}.`);
        break;
      }
      case 'buyCharter': {
        requireMain(g, p);
        if (!g.devDeck.length) throw new Error('No charters left');
        pay(g, p, COST.charter);
        const d = g.devDeck.pop();
        p.dev[d]++; p.newDev[d]++;
        log(g, `${p.name} bought a charter.`);
        break;
      }
      case 'playCharter': {
        if (g.phase !== 'play' || current(g) !== p) throw new Error('Not your turn');
        if (g.discard || g.mustRob) throw new Error('Finish the raiders first');
        if (g.freeTrails) throw new Error('Place your free trails first');
        const d = a.card;
        if (!DEV.includes(d) || d === 'monument') throw new Error('You cannot play that');
        if (g.devPlayed) throw new Error('Only one charter per turn');
        if (p.dev[d] - p.newDev[d] < 1) throw new Error(p.dev[d] ? 'You cannot play a charter on the turn you bought it' : 'You do not have that charter');
        if (d === 'guard') {
          p.guards++; g.mustRob = true;
          log(g, `${p.name} played a Guard: move the raiders.`);
          updateArmy(g, p);
        } else if (d === 'causeway') {
          if (!p.left.trail || !legal(g, p.id, 'trail').length) throw new Error('You have nowhere to build a trail');
          g.freeTrails = Math.min(2, p.left.trail);
          log(g, `${p.name} played a Causeway: ${g.freeTrails} free trail${g.freeTrails > 1 ? 's' : ''}.`);
        } else if (d === 'bounty') {
          const take = (Array.isArray(a.res) ? a.res : []).slice(0, 2);
          if (take.length !== 2 || !take.every(r => RES.includes(r))) throw new Error('Pick two resources');
          const need = {}; take.forEach(r => need[r] = (need[r] || 0) + 1);
          if (RES.some(r => (need[r] || 0) > g.bank[r])) throw new Error('The bank does not have those');
          take.forEach(r => gain(g, p, r, 1));
          log(g, `${p.name} played a Bounty and took ${take.join(' and ')} from the bank.`);
        } else if (d === 'embargo') {
          const r = a.res;
          if (!RES.includes(r)) throw new Error('Pick a resource');
          let n = 0; g.players.forEach(q => { if (q !== p) { n += q.res[r]; p.res[r] += q.res[r]; q.res[r] = 0; } });
          log(g, `${p.name} played an Embargo on ${r} and collected ${n}.`);
        }
        p.dev[d]--; g.devPlayed = true;
        break;
      }
      case 'bankTrade': {
        requireMain(g, p);
        const give = a.give, get = a.get;
        if (!RES.includes(give) || !RES.includes(get) || give === get) throw new Error('Pick two different resources');
        const rate = tradeRate(g, p, give);
        if (p.res[give] < rate) throw new Error(`You need ${rate} ${give}`);
        if (!g.bank[get]) throw new Error(`The bank has no ${get} left`);
        p.res[give] -= rate; g.bank[give] += rate; p.res[get]++; g.bank[get]--;
        log(g, `${p.name} traded ${rate} ${give} for 1 ${get} with the bank.`);
        break;
      }
      case 'endTurn': {
        requireMain(g, p);
        if (g.freeTrails) throw new Error('Place your free trails first');
        g.rolled = false; g.dice = null; g.offer = null; g.turnOffers = 0; g.devPlayed = false;
        p.newDev = emptyDev();
        g.turn = (g.turn + 1) % g.players.length;
        log(g, `${current(g).name}'s turn.`);
        break;
      }
      default: throw new Error('Unknown action');
    }
    checkWin(g);
    g.seq++;
  }

  function cleanRes(o) { const out = {}; RES.forEach(r => out[r] = Math.max(0, Math.min(19, (o && o[r]) | 0))); return out; }
  function resText(o) { return RES.filter(r => o[r]).map(r => o[r] + ' ' + r).join(' + '); }
  // players (other than pid) with a building on hex h and at least one card (works on state or view)
  function robVictims(g, pid, h) {
    const ids = new Set();
    GEO.hexes[h].verts.forEach(v => { const b = g.buildings[v]; if (b && b.owner !== pid) ids.add(b.owner); });
    return g.players.filter(q => ids.has(q.id) && (q.res ? total(q.res) : q.resCount) > 0).map(q => q.id);
  }
  function portsOf(g, pid) {
    return (g.board.ports || []).filter(pt => { const E = GEO.edges[pt.edge]; return [E.a, E.b].some(v => g.buildings[v] && g.buildings[v].owner === pid); }).map(pt => pt.type);
  }
  function tradeRate(g, p, res) {
    const ps = portsOf(g, p.id);
    return ps.includes(res) ? 2 : ps.includes('any') ? 3 : 4;
  }

  // what a given player is allowed to see
  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, turn: g.turn, rolled: g.rolled, dice: g.dice, setup: g.setup, discard: g.discard, mustRob: g.mustRob, offer: g.offer, devLeft: g.devDeck.length, devPlayed: g.devPlayed,
      freeTrails: g.freeTrails, army: g.army, longest: g.longest,
      board: g.board, buildings: g.buildings, trails: g.trails, bank: g.bank,
      log: g.log.slice(-40), winner: g.winner, results: g.results, me: pid,
      players: g.players.map(p => {
        const mine = p.id === pid;
        return { id: p.id, name: p.name, color: p.color, online: p.online, left: p.left,
          resCount: total(p.res), vp: mine || over ? vp(g, p) : publicVp(g, p), guards: p.guards, trailLen: trailLength(g, p.id),
          devCount: DEV.reduce((s, d) => s + p.dev[d], 0), res: mine || over ? p.res : null,
          dev: mine || over ? p.dev : null, newDev: mine ? p.newDev : null };
      }),
    };
  }

  return { rnd, RES, TERRAIN, COST, PIECES, WIN_VP, MIN_PLAYERS, MAX_PLAYERS, PLAYER_COLORS, GEO,
    DEV, ARMY_MIN, TRAIL_MIN, newGame, addPlayer, start, rematch, act, view, legal, trailLength, publicVp, canPay, tradeRate, portsOf, robVictims, vp, total, needsSetup };
})();
if (typeof module !== 'undefined') module.exports = Engine;
