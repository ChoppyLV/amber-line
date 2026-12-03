// Amber Line rules engine — pure, host-authoritative. Works in browser and node.
const Engine = (function () {
  const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black', 'white'];
  const ROUTE_PTS = { 1: 1, 2: 2, 3: 4, 4: 7, 5: 10, 6: 15 };
  const PLAYER_COLORS = ['#d8413a', '#2d6ad3', '#2e9e57', '#e0a800', '#8b4fc9'];
  const TRAINS = 45, LONGEST_BONUS = 10;
  // Stations (lobby option, off by default): 3 per player; the k-th costs k cards of one colour (locos wild);
  // at the end each lets its owner use one other player's route touching its city for tickets; unused = +4 each.
  const STATIONS = 3, STATION_PTS = 4;
  const DEFAULT_OPTIONS = { stations: false };
  let MAP = null;
  function setMap(m) { MAP = m; }

  // Seeded randomness: everything random in a game comes from g.rng, so seed + the list of actions replays it exactly.
  function rnd(g) { g.rng = (g.rng + 0x6D2B79F5) >>> 0; let t = g.rng; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function seedGame(g, seed) { g.seed = (seed === undefined || seed === null ? Math.floor(Math.random() * 4294967296) : seed) >>> 0; g.rng = g.seed; }
  function shuffle(g, a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(g) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function emptyHand() { const h = { loco: 0 }; COLORS.forEach(c => h[c] = 0); return h; }

  function newGame(options) {
    return { phase: 'lobby', players: [], deck: [], discard: [], faceUp: [], ticketDeck: [], claimed: {},
      turn: 0, drawn: 0, finalTurnsLeft: null, log: [], seq: 0, results: null,
      options: { ...DEFAULT_OPTIONS, ...(options || {}) }, stations: {} };
  }
  const stationsOn = g => !!(g.options && g.options.stations);
  function log(g, msg) { g.log.push(msg); if (g.log.length > 80) g.log.shift(); }

  function addPlayer(g, id, name, token) {
    if (g.phase !== 'lobby') throw new Error('Game already started');
    if (g.players.length >= 5) throw new Error('Game is full (5 players)');
    g.players.push({ id, name: String(name || 'Player').slice(0, 16), token, color: null, hand: emptyHand(),
      tickets: [], pending: null, trains: TRAINS, score: 0, online: true });
  }

  // After game over: back to the lobby with the same (still connected) players. Mutates g in place.
  function rematch(g) {
    if (g.phase !== 'over') throw new Error('Game is not over yet');
    const keep = g.players.filter(p => p.online);
    const fresh = newGame(g.options);
    for (const k in g) delete g[k];
    Object.assign(g, fresh);
    keep.forEach(p => addPlayer(g, p.id, p.name, p.token));
    log(g, 'Rematch! Back in the waiting room.');
  }

  function drawCard(g) {
    if (!g.deck.length) { g.deck = shuffle(g, g.discard); g.discard = []; }
    return g.deck.pop() || null;
  }
  function fillFaceUp(g) {
    for (let guard = 0; guard < 6; guard++) {
      for (let i = 0; i < 5; i++) if (!g.faceUp[i]) { g.faceUp[i] = drawCard(g); }
      const locos = g.faceUp.filter(c => c === 'loco').length;
      const nonLocoAvail = g.deck.concat(g.discard).filter(c => c !== 'loco').length;
      if (locos >= 3 && nonLocoAvail >= 3) {
        log(g, 'Three locomotives face up — display reshuffled.');
        g.faceUp.forEach(c => c && g.discard.push(c)); g.faceUp = [null, null, null, null, null];
        continue;
      }
      break;
    }
  }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < 2) throw new Error('Need at least 2 players');
    seedGame(g, seed);
    shuffle(g, g.players);
    g.players.forEach((p, i) => { p.color = PLAYER_COLORS[i]; if (stationsOn(g)) p.stationsLeft = STATIONS; });
    g.stations = {};
    g.deck = [];
    COLORS.forEach(c => { for (let i = 0; i < 12; i++) g.deck.push(c); });
    for (let i = 0; i < 14; i++) g.deck.push('loco');
    shuffle(g, g.deck);
    g.ticketDeck = shuffle(g, MAP.tickets.filter(t => !t.long).map(t => t.id));
    const longs = shuffle(g, MAP.tickets.filter(t => t.long).map(t => t.id));
    g.players.forEach(p => {
      for (let i = 0; i < 4; i++) p.hand[drawCard(g)]++;
      // setup: 1 long + 3 regular, keep at least 2
      p.pending = [longs.pop(), g.ticketDeck.pop(), g.ticketDeck.pop(), g.ticketDeck.pop()].filter(x => x !== undefined);
    });
    // unused long tickets are out of the game
    g.faceUp = [null, null, null, null, null];
    fillFaceUp(g);
    g.phase = 'setup'; g.turn = 0; g.drawn = 0;
    log(g, 'Game started. Everyone: choose your destination tickets (keep at least 2).');
  }

  function player(g, pid) { const p = g.players.find(p => p.id === pid); if (!p) throw new Error('Unknown player'); return p; }
  function current(g) { return g.players[g.turn]; }
  function requireTurn(g, p) {
    if (g.phase !== 'play') throw new Error('Not in play');
    if (current(g) !== p) throw new Error('Not your turn');
  }

  function endTurn(g, passed) {
    const p = current(g);
    g.drawn = 0;
    if (g.finalTurnsLeft !== null) {
      g.finalTurnsLeft--;
      if (g.finalTurnsLeft <= 0) return finish(g);
    } else if (p.trains <= 2) {
      g.finalTurnsLeft = g.players.length;
      log(g, `${p.name} has ${p.trains} trains left — final round! Everyone gets one more turn.`);
    }
    g.turn = (g.turn + 1) % g.players.length;
  }

  function canDrawAnything(g) { return g.deck.length + g.discard.length > 0 || g.faceUp.some(Boolean); }

  function routeBlocked(g, r, p) {
    if (g.claimed[r.id] !== undefined) return 'Route already claimed';
    if (r.twin !== null && g.claimed[r.twin] !== undefined) {
      if (g.claimed[r.twin] === p.id) return 'You cannot claim both lanes of a double route';
      if (g.players.length < 4) return 'In 2–3 player games only one lane of a double route can be used';
    }
    if (p.trains < r.len) return 'Not enough trains';
    return null;
  }
  // returns {color, loco} payment or null
  function payment(p, r, color) {
    const need = r.len;
    if (color === 'loco') return p.hand.loco >= need ? { color: null, n: 0, loco: need } : null;
    if (r.color !== 'gray' && color !== r.color) return null;
    if (!COLORS.includes(color)) return null;
    const n = Math.min(p.hand[color], need);
    const loco = need - n;
    if (p.hand.loco < loco) return null;
    if (n === 0) return null; // pay with a colour you have; all-loco is its own option
    return { color, n, loco };
  }
  function payOptions(p, r) {
    const opts = [];
    const cols = r.color === 'gray' ? COLORS : [r.color];
    cols.forEach(c => { const pay = payment(p, r, c); if (pay) opts.push({ key: c, ...pay }); });
    if (p.hand.loco >= r.len) opts.push({ key: 'loco', color: null, n: 0, loco: r.len });
    return opts;
  }

  // the next station's cost and how it can be paid (same options as a gray route of that length)
  function stationCost(p) { return STATIONS - p.stationsLeft + 1; }
  function stationOptions(p) { return p.stationsLeft > 0 ? payOptions(p, { len: stationCost(p), color: 'gray' }) : []; }
  function stationBlocked(g, p, city) {
    if (!stationsOn(g)) return 'Stations are not used in this game';
    if (!MAP.cities[city]) return 'Unknown city';
    if (g.stations[city] !== undefined) return 'That city already has a station';
    if (!(p.stationsLeft > 0)) return 'You have no stations left';
    return null;
  }

  function act(g, pid, a) {
    const p = player(g, pid);
    if (g.phase === 'lobby') {
      if (g.players[0] !== p) throw new Error('Only the host can change the game');
      if (a.type !== 'setOption') throw new Error('The game has not started');
      if (a.key === 'stations' && typeof a.value === 'boolean') g.options.stations = a.value;
      else throw new Error('Unknown option');
      g.seq++;
      return;
    }
    switch (a.type) {
      case 'keepTickets': {
        if (!p.pending) throw new Error('No tickets to choose');
        if (g.phase !== 'setup') requireTurn(g, p);
        const keep = (a.ids || []).filter(id => p.pending.includes(id));
        const min = g.phase === 'setup' ? 2 : 1;
        if (new Set(keep).size !== keep.length || keep.length < Math.min(min, p.pending.length)) throw new Error(`Keep at least ${min}`);
        const ret = p.pending.filter(id => !keep.includes(id));
        p.tickets.push(...keep);
        const isSetup = g.phase === 'setup';
        ret.forEach(id => { if (!MAP.tickets[id].long) g.ticketDeck.unshift(id); });
        p.pending = null;
        if (isSetup) {
          log(g, `${p.name} kept ${keep.length} tickets.`);
          if (g.players.every(q => !q.pending)) { g.phase = 'play'; log(g, `${current(g).name} starts.`); }
        } else {
          log(g, `${p.name} kept ${keep.length} new ticket${keep.length > 1 ? 's' : ''}.`);
          endTurn(g);
        }
        break;
      }
      case 'drawFaceUp': {
        requireTurn(g, p);
        if (p.pending) throw new Error('Choose your tickets first');
        const c = g.faceUp[a.slot];
        if (!c) throw new Error('No card there');
        if (c === 'loco' && g.drawn > 0) throw new Error('A face-up locomotive can only be taken as your first card');
        p.hand[c]++; g.faceUp[a.slot] = null;
        fillFaceUp(g);
        g.drawn += c === 'loco' ? 2 : 1;
        log(g, `${p.name} took a face-up ${c === 'loco' ? 'locomotive' : c}.`);
        if (g.drawn >= 2 || !canDrawAnything(g)) endTurn(g);
        break;
      }
      case 'drawDeck': {
        requireTurn(g, p);
        if (p.pending) throw new Error('Choose your tickets first');
        const c = drawCard(g);
        if (!c) throw new Error('Deck is empty');
        p.hand[c]++; g.drawn++;
        log(g, `${p.name} drew from the deck.`);
        if (g.drawn >= 2 || !canDrawAnything(g)) endTurn(g);
        break;
      }
      case 'claim': {
        requireTurn(g, p);
        if (g.drawn > 0 || p.pending) throw new Error('You already started drawing this turn');
        const r = MAP.routes[a.routeId];
        if (!r) throw new Error('Unknown route');
        const why = routeBlocked(g, r, p); if (why) throw new Error(why);
        const pay = a.color === 'loco' ? (p.hand.loco >= r.len ? { color: null, n: 0, loco: r.len } : null) : payment(p, r, a.color);
        if (!pay) throw new Error('You cannot pay for that route');
        if (pay.color) { p.hand[pay.color] -= pay.n; for (let i = 0; i < pay.n; i++) g.discard.push(pay.color); }
        p.hand.loco -= pay.loco; for (let i = 0; i < pay.loco; i++) g.discard.push('loco');
        g.claimed[r.id] = p.id; p.trains -= r.len; p.score += ROUTE_PTS[r.len];
        log(g, `${p.name} claimed ${MAP.cities[r.a].name} – ${MAP.cities[r.b].name} (+${ROUTE_PTS[r.len]}).`);
        // refill face-up if deck was empty before
        if (g.faceUp.some(x => !x)) fillFaceUp(g);
        endTurn(g);
        break;
      }
      case 'buildStation': {
        requireTurn(g, p);
        if (g.drawn > 0 || p.pending) throw new Error('You already started drawing this turn');
        const why = stationBlocked(g, p, a.city); if (why) throw new Error(why);
        const cost = stationCost(p);
        const pay = stationOptions(p).find(o => o.key === a.color);
        if (!pay) throw new Error(`A station costs ${cost} card${cost > 1 ? 's' : ''} of one colour (locomotives are wild)`);
        if (pay.color) { p.hand[pay.color] -= pay.n; for (let i = 0; i < pay.n; i++) g.discard.push(pay.color); }
        p.hand.loco -= pay.loco; for (let i = 0; i < pay.loco; i++) g.discard.push('loco');
        g.stations[a.city] = p.id; p.stationsLeft--;
        log(g, `${p.name} built a station in ${MAP.cities[a.city].name}.`);
        if (g.faceUp.some(x => !x)) fillFaceUp(g);
        endTurn(g);
        break;
      }
      case 'drawTickets': {
        requireTurn(g, p);
        if (g.drawn > 0 || p.pending) throw new Error('Not now');
        if (!g.ticketDeck.length) throw new Error('No tickets left');
        p.pending = g.ticketDeck.splice(-3).reverse();
        log(g, `${p.name} is drawing destination tickets.`);
        break;
      }
      case 'pass': {
        requireTurn(g, p);
        if (canDrawAnything(g) && g.drawn === 0) throw new Error('You can still draw cards');
        log(g, `${p.name} passed.`);
        g.passes = (g.passes || 0) + 1;
        if (g.passes >= g.players.length) { log(g, 'Nobody can move — game ends.'); finish(g); break; }
        endTurn(g);
        break;
      }
      default: throw new Error('Unknown action');
    }
    if (a.type !== 'pass') g.passes = 0;
    g.seq++;
  }

  // ---- scoring ----
  // extra: ids of other players' routes this player may also use (stations, end of game only)
  function connected(g, pid, a, b, extra) {
    const owned = MAP.routes.filter(r => g.claimed[r.id] === pid || (extra && extra.includes(r.id)));
    const seen = new Set([a]); const st = [a];
    while (st.length) { const u = st.pop(); if (u === b) return true;
      owned.forEach(r => { const v = r.a === u ? r.b : r.b === u ? r.a : null; if (v && !seen.has(v)) { seen.add(v); st.push(v); } }); }
    return false;
  }
  function longestPath(g, pid) {
    const owned = MAP.routes.filter(r => g.claimed[r.id] === pid);
    if (!owned.length) return 0;
    const used = new Array(owned.length).fill(false);
    let best = 0;
    function dfs(city, total) {
      best = Math.max(best, total);
      owned.forEach((r, i) => {
        if (used[i]) return;
        const v = r.a === city ? r.b : r.b === city ? r.a : null;
        if (!v) return;
        used[i] = true; dfs(v, total + r.len); used[i] = false;
      });
    }
    const cs = new Set(); owned.forEach(r => { cs.add(r.a); cs.add(r.b); });
    cs.forEach(c => dfs(c, 0));
    return best;
  }
  // Stations at the end: try every combination of (one route of another player touching the city, or none) per station
  // and keep the best ticket score (ties: the first combination found, which prefers "none" and lower route ids).
  // A route is never used by two stations. Returns { use: [{city, routeId|null}], extra: [routeIds] }.
  function stationChoice(g, p) {
    const mine = Object.keys(g.stations).filter(c => g.stations[c] === p.id).sort();
    const cand = mine.map(c => [null, ...MAP.routes.filter(r => (r.a === c || r.b === c) && g.claimed[r.id] !== undefined && g.claimed[r.id] !== p.id).map(r => r.id)]);
    const ticketScore = extra => p.tickets.reduce((s, id) => { const t = MAP.tickets[id]; return s + (connected(g, p.id, t.a, t.b, extra) ? t.pts : -t.pts); }, 0);
    let best = mine.map(() => null), bestScore = -Infinity;
    const pick = [];
    (function rec(i) {
      if (i === mine.length) {
        const extra = pick.filter(x => x !== null);
        if (new Set(extra).size !== extra.length) return;
        const sc = ticketScore(extra); if (sc > bestScore) { bestScore = sc; best = pick.slice(); }
        return;
      }
      for (const x of cand[i]) { pick.push(x); rec(i + 1); pick.pop(); }
    })(0);
    const use = mine.map((city, i) => ({ city, routeId: best[i] }));
    return { use, extra: use.map(u => u.routeId).filter(x => x !== null) };
  }
  function finish(g) {
    g.phase = 'over';
    const st = stationsOn(g);
    const res = g.players.map(p => {
      const sc = st ? stationChoice(g, p) : null;
      const tk = p.tickets.map(id => { const t = MAP.tickets[id]; const ok = connected(g, p.id, t.a, t.b, sc && sc.extra);
        const x = { id, ok, pts: ok ? t.pts : -t.pts }; if (st) x.station = ok && !connected(g, p.id, t.a, t.b); return x; });
      const r = { id: p.id, name: p.name, color: p.color, routePts: p.score, tickets: tk,
        ticketPts: tk.reduce((s, t) => s + t.pts, 0), longest: longestPath(g, p.id), bonus: 0, done: tk.filter(t => t.ok).length };
      if (st) { r.stationsUnused = p.stationsLeft; r.stationPts = STATION_PTS * p.stationsLeft; r.stations = sc.use; }
      return r;
    });
    const maxL = Math.max(...res.map(r => r.longest));
    res.forEach(r => { if (r.longest === maxL && maxL > 0) r.bonus = LONGEST_BONUS; r.total = r.routePts + r.ticketPts + r.bonus + (r.stationPts || 0); });
    res.sort((x, y) => y.total - x.total || y.done - x.done || y.longest - x.longest);
    g.results = res;
    log(g, `Game over! ${res[0].name} wins with ${res[0].total} points.`);
  }

  // what a given player is allowed to see
  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, turn: g.turn, drawn: g.drawn, finalTurnsLeft: g.finalTurnsLeft,
      faceUp: g.faceUp, deckCount: g.deck.length, discardCount: g.discard.length, ticketCount: g.ticketDeck.length,
      claimed: g.claimed, log: g.log.slice(-40), results: g.results, me: pid, options: g.options, stations: g.stations,
      players: g.players.map(p => {
        const mine = p.id === pid;
        const cards = Object.values(p.hand).reduce((s, n) => s + n, 0);
        return { id: p.id, name: p.name, color: p.color, trains: p.trains, score: p.score, online: p.online, stationsLeft: p.stationsLeft,
          cardCount: cards, ticketCount: p.tickets.length, choosing: !!p.pending,
          hand: mine || over ? p.hand : null, tickets: mine || over ? p.tickets : null, pending: mine ? p.pending : null };
      }),
    };
  }

  return { COLORS, ROUTE_PTS, PLAYER_COLORS, STATIONS, STATION_PTS, DEFAULT_OPTIONS, setMap, newGame, addPlayer, start, rematch, act, view, payOptions, routeBlocked,
    connected, longestPath, finish, stationCost, stationOptions, stationBlocked, stationChoice, stationsOn };
})();
if (typeof module !== 'undefined') module.exports = Engine;
