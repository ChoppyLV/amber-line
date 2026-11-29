// Echo Isle — rules engine (pure, host-authoritative; runs in node and the browser).
// Expedition bidding game: every round players bid travel cards for the right to move the one shared
// expedition along a path of their choice; secret treasures score (and curses cost) when it stops there.
// Spec: docs/isla-spec.md. Milestone 1: map, bidding with land mounts + canoes, rivers, markers,
// starting/standard treasures, curses, News, gold, drawing, scoring. Shared bidding (pots) is the default, classic is an option.
// Milestone 2: destinies, gliders/airships (jokers + air travel), translators.
// Milestone 3: Press On, Bonus, Detour (response windows after a move), the 9 events, land/water blockers.
const Engine = (function () {
  const MIN_PLAYERS = 3, MAX_PLAYERS = 6;
  const START_GOLD = 10, TOTAL_GOLD = 63, MARKERS = 16, HAND_LIMIT = 10, ROW = 4, START_HAND = 6;
  const NEWS = { 4: { draw: 2, keep: 1 }, 9: { draw: 3, keep: 2 } };    // exploration markers that trigger News
  const PLAYER_COLORS = ['#d8413a', '#2d6ad3', '#f1ece0', '#e08a1a', '#3aa55a', '#9a4fd0'];
  const BOT_NAMES = ['Bot Ada', 'Bot Ivo', 'Bot Uma', 'Bot Rem', 'Bot Ola'];

  // ---- map: 18 sites + base camp (our own island) ----
  // region: mountain | sand | jungle | lake | coast. corner: the 4 corner sites. x/y: board coordinates (1000 x 720).
  const SITES = [
    { id: 'camp', name: 'Wreck Camp', x: 500, y: 365, region: 'camp' },
    { id: 'peak', name: 'Thunder Peak', x: 505, y: 95, region: 'mountain' },
    { id: 'crag', name: 'Hollow Crag', x: 330, y: 170, region: 'mountain' },
    { id: 'spire', name: 'Eagle Spire', x: 685, y: 170, region: 'mountain' },
    { id: 'pass', name: 'Ember Pass', x: 505, y: 245, region: 'mountain' },
    { id: 'gull', name: 'Gull Point', x: 120, y: 105, region: 'coast', corner: true },
    { id: 'whale', name: 'Whale Rock', x: 885, y: 100, region: 'coast', corner: true },
    { id: 'cove', name: "Smugglers' Cove", x: 115, y: 625, region: 'coast', corner: true },
    { id: 'turtle', name: 'Turtle Bay', x: 885, y: 630, region: 'coast', corner: true },
    { id: 'vine', name: 'Vine Temple', x: 205, y: 290, region: 'jungle' },
    { id: 'howler', name: 'Howler Grove', x: 340, y: 375, region: 'jungle' },
    { id: 'falls', name: 'Serpent Falls', x: 165, y: 470, region: 'jungle' },
    { id: 'orchid', name: 'Orchid Hollow', x: 320, y: 600, region: 'jungle' },
    { id: 'dunes', name: 'Glass Dunes', x: 810, y: 300, region: 'sand' },
    { id: 'oasis', name: 'Salt Oasis', x: 665, y: 360, region: 'sand' },
    { id: 'obelisk', name: 'Sunken Obelisk', x: 840, y: 470, region: 'sand' },
    { id: 'mirage', name: 'Mirage Well', x: 680, y: 600, region: 'sand' },
    { id: 'heron', name: 'Heron Shore', x: 430, y: 500, region: 'lake' },
    { id: 'mist', name: 'Mistwood Shore', x: 575, y: 485, region: 'lake' },
  ];
  const CAMP = 'camp';
  const SITE = {}; SITES.forEach(s => SITE[s.id] = s);
  // Paths. Land: mountain | sand | jungle. Water: lake | sea (both ways) and rivers (one way, see RIVERS).
  // c = optional curve control point for drawing (sea routes run along the coast).
  const PATHS = [
    { a: 'camp', b: 'pass', type: 'mountain' }, { a: 'pass', b: 'peak', type: 'mountain' }, { a: 'peak', b: 'crag', type: 'mountain' },
    { a: 'pass', b: 'crag', type: 'mountain' }, { a: 'pass', b: 'spire', type: 'mountain' }, { a: 'gull', b: 'crag', type: 'mountain' },
    { a: 'whale', b: 'spire', type: 'mountain' },
    { a: 'camp', b: 'howler', type: 'jungle' }, { a: 'vine', b: 'howler', type: 'jungle' }, { a: 'vine', b: 'gull', type: 'jungle' },
    { a: 'howler', b: 'falls', type: 'jungle' }, { a: 'falls', b: 'orchid', type: 'jungle' }, { a: 'howler', b: 'heron', type: 'jungle' },
    { a: 'camp', b: 'heron', type: 'jungle' },
    { a: 'camp', b: 'oasis', type: 'sand' }, { a: 'oasis', b: 'dunes', type: 'sand' }, { a: 'dunes', b: 'whale', type: 'sand' },
    { a: 'dunes', b: 'obelisk', type: 'sand' }, { a: 'obelisk', b: 'mirage', type: 'sand' }, { a: 'obelisk', b: 'turtle', type: 'sand' },
    { a: 'heron', b: 'mist', type: 'lake' }, { a: 'camp', b: 'mist', type: 'lake' }, { a: 'heron', b: 'orchid', type: 'lake' }, { a: 'mist', b: 'mirage', type: 'lake' },
    { a: 'gull', b: 'whale', type: 'sea', c: [500, -15] }, { a: 'gull', b: 'cove', type: 'sea', c: [5, 365] },
    { a: 'cove', b: 'turtle', type: 'sea', c: [500, 745] }, { a: 'whale', b: 'turtle', type: 'sea', c: [995, 365] },
    { a: 'cove', b: 'orchid', type: 'sea', c: [215, 690] }, { a: 'falls', b: 'cove', type: 'sea', c: [95, 545] }, { a: 'mirage', b: 'turtle', type: 'sea', c: [790, 690] },
  ];
  // Rivers flow downstream from the mountains; the last site is on a lake or the sea, where every river move must stop.
  const RIVERS = [['crag', 'vine', 'falls'], ['spire', 'oasis', 'mist']];
  RIVERS.forEach(r => { for (let i = 0; i + 1 < r.length; i++) PATHS.push({ a: r[i], b: r[i + 1], type: 'river', river: RIVERS.indexOf(r) }); });
  PATHS.forEach((p, i) => p.id = i);
  const LAND = ['mountain', 'sand', 'jungle'];
  const WATER = ['river', 'lake', 'sea'];
  const isWater = t => WATER.includes(t);
  const payKind = t => isWater(t) ? 'water' : t;          // what a path type is paid with

  // ---- adventure cards ----
  // Travel cards pay for paths. Special cards (Final word, Hex) are played during bidding.
  const TRAVEL = ['mountain', 'sand', 'jungle', 'boat', 'flyer', 'airship', 'translator'];
  const MOUNTS = ['mountain', 'sand', 'jungle'];
  const BONUS = ['bonus_gem', 'bonus_urn', 'bonus_crown'];
  const SPECIAL = ['final', 'hex', 'presson', 'detour'].concat(BONUS);
  // events are never kept: drawn from the deck, they are discarded and resolved at once (that is the draw)
  const EVENTS = ['monkeys', 'trader', 'landbeast', 'seabeast', 'oldmap', 'fate', 'cursegiver', 'panda', 'storm'];
  const IS_EVENT = {}; EVENTS.forEach(e => IS_EVENT[e] = true);
  const CARDS = TRAVEL.concat(SPECIAL, EVENTS);
  const CARD = {
    mountain: { name: 'Goat', icon: '🐐', pays: 'mountain', value: 1 },
    sand: { name: 'Lizard', icon: '🦎', pays: 'sand', value: 1 },
    jungle: { name: 'Elephant', icon: '🐘', pays: 'jungle', value: 1 },
    boat: { name: 'Canoe', icon: '🛶', pays: 'water', value: 2 },
    flyer: { name: 'Glider', icon: '🪂', pays: 'any', value: 2, gold: 1, text: 'Air travel to any site, or a joker on any path: worth 2, costs 1 gold each time it is used.' },
    airship: { name: 'Airship', icon: '🎈', pays: 'any', value: 5, gold: 3, text: 'Air travel to any site, or a joker on any path: worth 5, costs 3 gold each time it is used.' },
    translator: { name: 'Translator', icon: '🗣️', pays: 'land', text: 'While paying a land path: turns any number of one kind of land animal (goats, lizards or elephants) into the kind the path needs.' },
    final: { name: 'Final Word', icon: '📯', special: true, text: 'Play with your bid when its pot totals 4 or more: bidding ends at once and that pot wins.' },
    hex: { name: 'Hex', icon: '🪬', special: true, text: 'Play on another player during bidding: they can\'t act again this round (their cards already in a pot stay there).' },
    presson: { name: 'Press On', icon: '⏩', special: true, text: 'Anyone may play it when the expedition is about to stop: it doesn\'t stop there, and the leader continues along another path of the same kind (all water counts as one) to the next site. After air travel: on to any neighbour. The skipped site gets no marker.' },
    detour: { name: 'Detour', icon: '↪️', special: true, text: 'When the expedition stops: discard it to score one of your treasures for a neighbouring site (by land, river or lake — not sea).' },
    bonus_gem: { name: 'Jewel Bonus', icon: '💎', special: true, bonus: 'gem', text: '+3 points: play it together with a 💎 Jewel treasure as you reveal it.' },
    bonus_urn: { name: 'Urn Bonus', icon: '🏺', special: true, bonus: 'urn', text: '+3 points: play it together with a 🏺 Urn treasure as you reveal it.' },
    bonus_crown: { name: 'Crown Bonus', icon: '👑', special: true, bonus: 'crown', text: '+3 points: play it together with a 👑 Crown treasure as you reveal it.' },
    monkeys: { name: 'Thieving Monkeys', icon: '🐒', event: true, text: 'Take a random adventure card from a player of your choice.' },
    trader: { name: 'Shady Trader', icon: '🧳', event: true, text: 'Take a random secret treasure card from a player of your choice.' },
    landbeast: { name: 'Land Beast', icon: '🦍', event: true, text: 'Put (or move) the land beast on any mountain, sand or jungle path: it can\'t be bid on or travelled.' },
    seabeast: { name: 'Sea Beast', icon: '🐙', event: true, text: 'Put (or move) the sea beast on any river, lake or sea path: it can\'t be bid on or travelled.' },
    oldmap: { name: 'Old Map', icon: '🗺️', event: true, text: 'Draw 2 treasures, keep 1; the other goes under the treasure deck.' },
    fate: { name: 'Book of Fate', icon: '📖', event: true, text: 'Draw a destiny: swap it with yours, or put it under the destiny deck.' },
    cursegiver: { name: 'Curse-Giver', icon: '🧿', event: true, text: 'Choose 2 other players: each draws a curse card.' },
    panda: { name: 'Clumsy Panda', icon: '🐼', event: true, text: 'Choose 2 players (you may choose yourself): each discards 3 adventure cards of their choice.' },
    storm: { name: 'Storm', icon: '⛈️', event: true, text: 'Deck, face-up row and discard pile are shuffled together, a new row is dealt, and you take one card from it.' },
  };
  const DECK_COUNT = { mountain: 18, sand: 18, jungle: 18, boat: 16, flyer: 6, airship: 4, translator: 4, final: 3, hex: 4, presson: 3, detour: 3, bonus_gem: 2, bonus_urn: 2, bonus_crown: 2 };
  EVENTS.forEach(e => DECK_COUNT[e] = 1);   // 112 cards in all (§6)   // §6 (🔧, tuned by tests/test.js)
  const FINAL_MIN = 4;

  // ---- goal cards: treasures (starting + standard) and curses, valued by how remote a site is ----
  const SYMBOLS = ['gem', 'urn', 'crown'];   // 3 symbols (spec: 3–4), so the 6 Bonus cards split 2 / 2 / 2
  const SYMBOL = { gem: { icon: '💎', name: 'Jewel' }, urn: { icon: '🏺', name: 'Urn' }, crown: { icon: '👑', name: 'Crown' }, scroll: { icon: '📜', name: 'Scroll' } };
  // remoteness 0..1 from the distance to base camp (ignoring river direction) and the number of paths
  function distances(from) {
    const d = { [from]: 0 }, q = [from];
    while (q.length) { const s = q.shift(); PATHS.forEach(p => { const o = p.a === s ? p.b : p.b === s ? p.a : null; if (o && d[o] === undefined) { d[o] = d[s] + 1; q.push(o); } }); }
    return d;
  }
  const DIST = distances(CAMP);
  const DEGREE = {}; SITES.forEach(s => DEGREE[s.id] = PATHS.filter(p => p.a === s.id || p.b === s.id).length);
  const REMOTE = {};
  (() => {
    const raw = {}; SITES.forEach(s => { if (s.id !== CAMP) raw[s.id] = DIST[s.id] * 2 - DEGREE[s.id]; });
    const v = Object.values(raw), lo = Math.min(...v), hi = Math.max(...v);
    for (const k in raw) REMOTE[k] = (raw[k] - lo) / (hi - lo);
  })();
  const GOALS = (() => {
    const treasures = [], curses = [];
    let n = 0;
    SITES.filter(s => s.id !== CAMP).forEach((s, si) => {
      const r = REMOTE[s.id], up = Math.round(2 * r);
      // starting treasure 5..8, standard 2..8 (low/mid/high), curse -8..-3 (near camp = harsh)
      treasures.push({ id: 't' + (n++), site: s.id, value: 5 + Math.round(3 * r), sym: SYMBOLS[si % SYMBOLS.length], start: true });
      [2, 4, 6].forEach((base, k) => treasures.push({ id: 't' + (n++), site: s.id, value: base + up, sym: SYMBOLS[(si + k + 1) % SYMBOLS.length], start: false }));
      curses.push({ id: 'c' + si, site: s.id, value: -(8 - Math.round(5 * r)) });
    });
    return { treasures, curses };
  })();
  const GOAL = {}; GOALS.treasures.concat(GOALS.curses).forEach(c => GOAL[c.id] = c);

  // ---- destinies (22): a secret objective each, scored at the end ----
  // kind: all = visit every listed site (else 'per' each) · avoid = never stop at them (else 'per' for each never visited)
  //       breadth = 3 per different site explored beyond 8 · end = expedition ends at a site (full − 4 × distance)
  //       twice = every listed site visited at least twice (else 'per' each)
  //       collect = points per card of a kind in hand at the end · nosea / sea = number of sea voyages (all of them:
  //       on our map the expedition nearly always makes 2+, so 'the first two voyages' would decide nothing)
  const SET = { mountain: ['peak', 'crag', 'spire', 'pass'], sand: ['dunes', 'oasis', 'obelisk', 'mirage'], jungle: ['vine', 'howler', 'falls', 'orchid'],
    corner: ['gull', 'whale', 'cove', 'turtle'], lake: ['heron', 'mist', 'orchid', 'mirage'], river: ['crag', 'vine', 'falls', 'spire', 'oasis', 'mist'],
    central: ['pass', 'howler', 'heron', 'oasis', 'mist'] };
  const DESTINIES = [
    { id: 'd1', name: 'Roof of the Isle', kind: 'all', sites: SET.mountain, full: 18, per: 4 },
    { id: 'd2', name: 'Sea of Sand', kind: 'all', sites: SET.sand, full: 18, per: 4 },
    { id: 'd3', name: 'Green Heart', kind: 'all', sites: SET.jungle, full: 18, per: 4 },
    { id: 'd4', name: 'Four Winds', kind: 'twice', sites: SET.corner, full: 20, per: 4 },   // corners are reached in ~90% of games, so: twice each
    { id: 'd5', name: 'Lakeside Rest', kind: 'all', sites: SET.lake, full: 16, per: 3 },
    { id: 'd6', name: 'Down the Rivers', kind: 'all', sites: SET.river, full: 22, per: 3 },
    { id: 'd7', name: "Pilgrim's Way", kind: 'all', sites: ['gull', 'peak', 'whale', 'obelisk', 'cove'], full: 16, per: 3 },
    { id: 'd8', name: 'Stay Out of the Middle', kind: 'avoid', sites: SET.central, full: 20, per: 4 },
    { id: 'd9', name: 'Untouched Peaks', kind: 'avoid', sites: ['peak', 'crag', 'spire'], full: 20, per: 6 },
    { id: 'd10', name: 'Keep the Jungle Wild', kind: 'avoid', sites: ['vine', 'falls', 'orchid'], full: 20, per: 6 },
    { id: 'd11', name: 'Dry Feet', kind: 'avoid', sites: ['heron', 'mist', 'mirage'], full: 18, per: 5 },
    { id: 'd12', name: 'Far and Wide', kind: 'breadth', full: 24, per: 3, over: 8 },
    { id: 'd13', name: 'Storm over Thunder Peak', kind: 'end', site: 'peak', full: 20 },
    { id: 'd14', name: 'Last Light at Turtle Bay', kind: 'end', site: 'turtle', full: 20 },
    { id: 'd15', name: "The Falls' Edge", kind: 'end', site: 'falls', full: 20 },
    { id: 'd16', name: 'Back to the Oasis', kind: 'end', site: 'oasis', full: 18 },
    { id: 'd17', name: 'Goatherd', kind: 'collect', card: 'mountain', per: 4, full: 24 },
    { id: 'd18', name: 'Lizard Keeper', kind: 'collect', card: 'sand', per: 4, full: 24 },
    { id: 'd19', name: 'Elephant Rider', kind: 'collect', card: 'jungle', per: 4, full: 24 },
    { id: 'd20', name: 'Canoe Builder', kind: 'collect', card: 'boat', per: 6, full: 24 },
    { id: 'd21', name: 'Landlubber', kind: 'nosea', max: 3, full: 20, tiers: [10, 4] },
    { id: 'd22', name: 'Old Salt', kind: 'sea', min: 7, full: 20, tiers: [12, 6] },
  ];
  const DESTINY = {}; DESTINIES.forEach(d => DESTINY[d.id] = d);
  const names = ids => ids.map(id => SITE[id].name).join(', ');
  function destinyText(id) {
    const d = DESTINY[id];
    switch (d.kind) {
      case 'all': return `The expedition stops at all of: ${names(d.sites)} → ${d.full}. Otherwise ${d.per} per site visited.`;
      case 'twice': return `The expedition stops at each of ${names(d.sites)} at least twice → ${d.full}. Otherwise ${d.per} per site visited twice.`;
      case 'avoid': return `The expedition never stops at: ${names(d.sites)} → ${d.full}. Otherwise ${d.per} per one of them never visited.`;
      case 'breadth': return `${d.per} points per different site explored beyond ${d.over} (max ${d.full}: all 16 markers on different sites).`;
      case 'end': return `The expedition ends at ${SITE[d.site].name} → ${d.full}. Otherwise ${d.full} − 4 per step away (min 0).`;
      case 'collect': return `${d.per} points per ${CARD[d.card].name} in your hand at the end (max ${d.full}).`;
      case 'nosea': return `The expedition travels by sea at most ${d.max} times → ${d.full}. ${d.max + 1} times → ${d.tiers[0]}, ${d.max + 2} times → ${d.tiers[1]}.`;
      case 'sea': return `The expedition travels by sea ${d.min} or more times → ${d.full}. ${d.min - 1} times → ${d.tiers[0]}, ${d.min - 2} times → ${d.tiers[1]}.`;
    }
  }
  function seaPoints(d, v) {
    if (d.kind === 'nosea') return v <= d.max ? d.full : v === d.max + 1 ? d.tiers[0] : v === d.max + 2 ? d.tiers[1] : 0;
    return v >= d.min ? d.full : v === d.min - 1 ? d.tiers[0] : v === d.min - 2 ? d.tiers[1] : 0;
  }
  // points a destiny is worth right now (g = game or view; hand = the holder's cards)
  function destinyScore(g, id, hand) {
    const d = DESTINY[id]; if (!d) return 0;
    const visited = new Set(Object.keys(g.markers));
    switch (d.kind) {
      case 'all': { const n = d.sites.filter(s => visited.has(s)).length; return n === d.sites.length ? d.full : n * d.per; }
      case 'twice': { const n = d.sites.filter(s => (g.markers[s] || []).length >= 2).length; return n === d.sites.length ? d.full : n * d.per; }
      case 'avoid': { const n = d.sites.filter(s => !visited.has(s)).length; return n === d.sites.length ? d.full : n * d.per; }
      case 'breadth': return Math.min(d.full, Math.max(0, visited.size - d.over) * d.per);
      case 'end': return Math.max(0, d.full - 4 * (distances(d.site)[g.site] || 0));
      case 'collect': return Math.min(d.full, (hand ? hand[d.card] : 0) * d.per);
      case 'nosea': return seaPoints(d, g.seaVoyages);
      case 'sea': return seaPoints(d, g.seaVoyages);
    }
    return 0;
  }

  // ---- helpers ----
  // Seeded randomness: everything random in a game comes from g.rng, so seed + the list of actions replays it exactly.
  function rnd(g) { g.rng = (g.rng + 0x6D2B79F5) >>> 0; let t = g.rng; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function seedGame(g, seed) { g.seed = (seed === undefined || seed === null ? Math.floor(Math.random() * 4294967296) : seed) >>> 0; g.rng = g.seed; }
  const shuffle = (g, a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(g) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const emptyHand = () => { const h = {}; CARDS.forEach(c => h[c] = 0); return h; };
  const handSize = h => CARDS.reduce((s, c) => s + (h[c] || 0), 0);
  function log(g, msg) { g.log.push(msg); if (g.log.length > 150) g.log.shift(); }
  function player(g, pid) { const p = g.players.find(p => p.id === pid); if (!p) throw new Error('Unknown player'); return p; }
  const siteName = id => SITE[id].name;
  const goalName = id => { const c = GOAL[id]; return c.id[0] === 'c' ? 'Curse of ' + siteName(c.site) : SYMBOL[c.sym].name + ' of ' + siteName(c.site); };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  // ---- moves from a site: every route (path + destination) a bid can name ----
  // Land/lake/sea paths go to the next site. A river carries the expedition downstream: the bidder names any
  // site further down that river (it passes through the ones in between); the river's last site is on a lake/the sea.
  // bl = the blockers ({land, water}: path ids or null): a blocked path can't be bid on or travelled
  function moves(site, noAir, bl) {
    const out = [], blocked = id => !!bl && (bl.land === id || bl.water === id);
    PATHS.forEach(p => {
      if (blocked(p.id)) return;
      if (p.type === 'river') {
        if (p.a !== site) return;
        const r = RIVERS[p.river], i = r.indexOf(site);
        for (let j = i + 1; j < r.length; j++) {
          if (j > i + 1) { const e = PATHS.find(q => q.type === 'river' && q.a === r[j - 1] && q.b === r[j]); if (blocked(e.id)) break; }
          out.push({ path: p.id, dest: r[j], type: 'river', via: r.slice(i + 1, j) });
        }
      } else if (p.a === site) out.push({ path: p.id, dest: p.b, type: p.type, via: [] });
      else if (p.b === site) out.push({ path: p.id, dest: p.a, type: p.type, via: [] });
    });
    // air travel: to any other site, paid only with gliders/airships (never 0)
    if (!noAir) SITES.forEach(s => { if (s.id !== site) out.push({ path: 'air', dest: s.id, type: 'air', via: [] }); });
    return out;
  }
  const pathArg = x => x === 'air' ? 'air' : x | 0;
  function findMove(site, path, dest, bl) { return moves(site, false, bl).find(m => m.path === path && m.dest === dest) || null; }
  const routeKey = (path, dest) => path + '>' + dest;
  // ---- paying ----
  // A route is paid with its own cards: matching land animals (1 each; translators turn other kinds into it),
  // canoes on water (2 each), and gliders (2, +1 gold) / airships (5, +3 gold) as jokers anywhere. Air travel: only gliders/airships.
  // Overpaying is allowed when exact change is impossible. The engine picks the cheapest way: least gold, then fewest
  // translators, then least overpay, then fewest cards. p = { hand, gold }.
  function jokerSets(p) { const out = []; for (let a = 0; a <= p.hand.airship; a++) for (let f = 0; f <= p.hand.flyer; f++) if (f + 3 * a <= p.gold) out.push({ f, a, v: 2 * f + 5 * a, gold: f + 3 * a }); return out; }
  function capacity(p, type) {
    const k = payKind(type), j = Math.max(0, ...jokerSets(p).map(s => s.v)), h = p.hand;
    if (k === 'air') return j;
    if (k === 'water') return 2 * h.boat + j;
    const others = MOUNTS.filter(m => m !== k).map(m => h[m]).sort((a, b) => b - a);
    return h[k] + others.slice(0, Math.min(2, h.translator)).reduce((s, n) => s + n, 0) + j;
  }
  const lexLess = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
  function bestPayment(p, type, amount) {
    if (amount <= 0) return { cards: {}, gold: 0 };
    const k = payKind(type), h = p.hand;
    let best = null, bestKey = null;
    const consider = (cards, gold, value, trUsed) => {
      const n = Object.values(cards).reduce((s, x) => s + x, 0), jk = (cards.flyer || 0) + (cards.airship || 0);
      const key = [gold, trUsed, value - amount, jk, n];
      if (!bestKey || lexLess(key, bestKey)) { best = { cards, gold }; bestKey = key; }
    };
    for (const s of jokerSets(p)) {
      const jc = {}; if (s.f) jc.flyer = s.f; if (s.a) jc.airship = s.a;
      const rem = Math.max(0, amount - s.v);
      if (k === 'air') { if (rem === 0) consider(jc, s.gold, s.v, 0); continue; }
      if (k === 'water') { const n = Math.ceil(rem / 2); if (n <= h.boat) consider(n ? { ...jc, boat: n } : jc, s.gold, s.v + 2 * n, 0); continue; }
      // land: own animals first, then up to 2 other kinds through translators (biggest groups first)
      const cards = { ...jc }; let left = rem, tr = 0;
      const own = Math.min(h[k], left); if (own) cards[k] = own; left -= own;
      for (const o of MOUNTS.filter(m => m !== k).sort((a, b) => h[b] - h[a])) {
        if (left <= 0 || tr >= h.translator) break;
        const use = Math.min(h[o], left); if (!use) continue;
        cards[o] = use; left -= use; tr++;
      }
      if (left > 0) continue;
      if (tr) cards.translator = tr;
      consider(cards, s.gold, s.v + rem, tr);
    }
    return best;
  }
  function payment(p, type, amount) { const b = bestPayment(p, type, amount); if (!b) throw new Error('You can\'t pay that much'); return b; }
  const payText = pay => Object.keys(pay.cards).map(c => plural(pay.cards[c], CARD[c].name.toLowerCase())).join(', ') + (pay.gold ? ' + ' + pay.gold + ' gold' : '');

  // ---- game lifecycle ----
  const DEFAULT_OPTIONS = { bidding: 'shared' };    // 'shared' (spec §5.1, default) | 'classic'
  function newGame(options) {
    return { phase: 'lobby', players: [], seq: 0, log: [], options: { ...DEFAULT_OPTIONS, ...(options || {}) }, leader: 0, turn: 0, site: CAMP, markers: {}, nextMarker: 1,
      deck: [], discardPile: [], row: [], treasureDeck: [], curseDeck: [], destinyDeck: [], bank: 0, bid: null, picks: null, pickKind: null,
      draw: null, discard: null, lastMove: null, seaTokens: 0, seaVoyages: 0, blockers: { land: null, water: null }, move: null, reveal: null, event: null, discardThen: null, winner: null, results: null, stats: { bids: [], backers: [], pots: [], finals: 0, hexes: 0, staleRows: 0, air: 0, jokers: 0, pressOns: 0, bonuses: 0, detours: 0, events: {}, paid: {} } };
  }
  function addPlayer(g, id, name, token, bot) {
    if (g.phase !== 'lobby') throw new Error('Game already started');
    if (g.players.length >= MAX_PLAYERS) throw new Error(`Game is full (${MAX_PLAYERS} players)`);
    g.players.push({ id, name: String(name || 'Player').slice(0, 16), token, color: null, online: true, bot: !!bot,
      gold: 0, hand: emptyHand(), treasures: [], curses: [], shownT: [], shownC: [], shownB: [], destiny: null });
  }
  function rematch(g) {
    if (g.phase !== 'over') throw new Error('Game is not over yet');
    const keep = g.players.filter(p => p.online), options = g.options;
    const fresh = newGame(options);
    for (const k in g) delete g[k];
    Object.assign(g, fresh);
    keep.forEach(p => addPlayer(g, p.id, p.name, p.token, p.bot));
    log(g, 'Rematch! Back in the waiting room.');
  }
  function drawCard(g) {
    if (!g.deck.length) { if (!g.discardPile.length) return null; g.deck = shuffle(g, g.discardPile); g.discardPile = []; log(g, 'The discard pile is shuffled into a new deck.'); }
    return g.deck.pop();
  }
  // a card for a starting hand or the face-up row: events are put back into the deck (§4.5)
  function drawKeepable(g) {
    const aside = []; let c;
    while ((c = drawCard(g)) && IS_EVENT[c]) aside.push(c);
    aside.forEach(e => g.deck.splice(Math.floor(rnd(g) * (g.deck.length + 1)), 0, e));
    return c;
  }
  // Fill the face-up row. House rule (§5.6): if all 4 cards are the same kind, discard them and deal 4 new ones (at most 3 times).
  function refillRow(g) {
    for (let i = 0; i < ROW; i++) if (!g.row[i]) g.row[i] = drawKeepable(g);
    for (let t = 0; t < 3 && g.row.length === ROW && g.row.every(c => c && c === g.row[0]); t++) {
      log(g, `All four face-up cards are ${CARD[g.row[0]].name}s: the row is discarded and dealt again.`);
      g.stats.staleRows++;
      const old = g.row; g.row = [];
      for (let i = 0; i < ROW; i++) g.row[i] = drawKeepable(g);
      old.forEach(c => g.discardPile.push(c));
    }
  }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    seedGame(g, seed);
    g.players.forEach((p, i) => { p.color = PLAYER_COLORS[i]; p.gold = START_GOLD; });
    g.bank = TOTAL_GOLD - START_GOLD * g.players.length;
    g.deck = shuffle(g, [].concat(...CARDS.map(c => Array(DECK_COUNT[c]).fill(c))));
    const starts = shuffle(g, GOALS.treasures.filter(t => t.start).map(t => t.id));
    g.treasureDeck = shuffle(g, GOALS.treasures.filter(t => !t.start).map(t => t.id));
    g.curseDeck = shuffle(g, GOALS.curses.map(c => c.id));
    g.destinyDeck = shuffle(g, DESTINIES.map(d => d.id));
    g.picks = {}; g.pickKind = 'start';
    g.players.forEach(p => {
      p.curses.push(g.curseDeck.pop());
      g.picks[p.id] = { options: starts.splice(0, 3), keep: 2, destinies: g.destinyDeck.splice(-2, 2) };
      for (let i = 0; i < START_HAND; i++) { const c = drawKeepable(g); if (c) p.hand[c]++; }
    });
    refillRow(g);
    g.leader = Math.floor(rnd(g) * g.players.length);
    g.phase = 'pick';
    log(g, `The expedition is stranded at Wreck Camp (${g.options.bidding === 'shared' ? 'shared bidding' : 'classic bidding'}). Everyone keeps 2 of their 3 starting treasures and 1 of 2 destinies.`);
  }

  // ---- bidding ----
  // Shared (default): pots on routes, several players may back one pot, everyone pays their own share.
  // Classic: one bid at a time, strictly higher, only the winner pays.
  function startBidding(g) {
    g.phase = 'bid'; g.turn = g.leader;
    g.bid = { mode: g.options.bidding, pots: [], high: null, since: {}, hexed: {}, opened: false, clock: 0 };
    log(g, `${g.players[g.leader].name} leads the bidding.`);
  }
  const potOf = (g, pid) => g.bid.pots.find(pt => pt.contribs.some(c => c.pid === pid)) || null;
  const mine = (pot, pid) => { const c = pot && pot.contribs.find(c => c.pid === pid); return c ? c.amount : 0; };
  // leading pot: highest total; a tie goes to the pot that reached that total first
  function leadingPot(bid) { let best = null; for (const pt of bid.pots) if (!best || pt.total > best.total || (pt.total === best.total && pt.at < best.at)) best = pt; return best; }
  function nextTurn(g, from) {
    const n = g.players.length;
    for (let k = 1; k <= n; k++) { const j = (from + k) % n; if (!g.bid.hexed[g.players[j].id]) return j; }
    return from;
  }
  // bidding closes after a full lap of passes with no change (hexed players can't act and are skipped)
  function lapDone(g) {
    const b = g.bid;
    if (b.mode === 'classic') return g.players.every(p => p.id === b.high.pid || b.since[p.id] || b.hexed[p.id]);
    return g.players.every(p => b.since[p.id] || b.hexed[p.id]);
  }
  function checkTurn(g, p) {
    if (g.phase !== 'bid') throw new Error('No bidding now');
    if (g.players[g.turn] !== p) throw new Error('Not your turn to bid');
    if (g.bid.hexed[p.id]) throw new Error('You are hexed for this round');
  }
  // what a player could add to a route right now (shared bidding): {pot, switching, have, max}
  function commitInfo(g, pid, path, dest) {
    const p = player(g, pid), m = findMove(g.site, path, dest, g.blockers);
    if (!m) return null;
    const key = routeKey(path, dest), target = g.bid.pots.find(pt => pt.key === key) || null, cur = potOf(g, pid);
    const have = mine(cur, pid), switching = !!cur && cur !== target;
    const canSwitch = !switching || cur.contribs.length === 1 || have === 0;
    const carried = cur === target ? have : (switching ? have : 0);
    return { m, target, cur, switching, canSwitch, carried, max: capacity(p, m.type) - carried };
  }
  function resolveBid(g, forced) {
    const b = g.bid;
    let route, payers;
    if (b.mode === 'classic') { const h = b.high; route = { path: h.path, dest: h.dest, total: h.amount }; payers = [{ pid: h.pid, amount: h.amount }]; }
    else { const w = forced || leadingPot(b); route = w; payers = w.contribs.filter(c => c.amount > 0 || w.contribs.length === 1); }
    const m = findMove(g.site, route.path, route.dest, g.blockers);
    const paid = [];
    payers.forEach(c => {
      const p = player(g, c.pid), pay = payment(p, m.type, c.amount);
      for (const k in pay.cards) { p.hand[k] -= pay.cards[k]; for (let i = 0; i < pay.cards[k]; i++) g.discardPile.push(k); }
      p.gold -= pay.gold; g.bank += pay.gold;
      if (pay.cards.flyer || pay.cards.airship) g.stats.jokers++;
      for (const k in pay.cards) g.stats.paid[k] = (g.stats.paid[k] || 0) + pay.cards[k];
      if (c.amount) paid.push(`${p.name} ${c.amount} (${payText(pay)})`);
    });
    // new leader: largest contributor; a tie goes to whoever contributed to that pot first
    let lead = payers[0]; payers.forEach(c => { if (c.amount > lead.amount) lead = c; });
    const L = player(g, lead.pid);
    g.leader = g.players.indexOf(L);
    if (m.type === 'air') g.stats.air++;
    g.stats.bids.push(route.total); g.stats.backers.push(payers.filter(c => c.amount > 0).length);
    if (b.mode === 'shared') g.stats.pots.push(b.pots.length);
    g.bid = null;
    log(g, `The ${m.type === 'air' ? 'flight' : m.type + ' route'} to ${siteName(m.dest)} wins. ${paid.length ? 'Paid: ' + paid.join('; ') + '. ' : ''}${L.name} leads next round.`);
    beginMove(g, m, { by: L.id, total: route.total, payers: payers.map(c => ({ pid: c.pid, amount: c.amount })) });
  }

  // ---- moving and arriving ----
  // Press On: where the expedition could carry on instead of stopping at m.dest
  function onwardMoves(g, m) {
    const all = moves(m.dest, true, g.blockers).filter(x => x.via.length === 0);
    if (m.type === 'air') return all;                                   // after a flight: any neighbour
    const grp = t => isWater(t) ? 'water' : t;
    return all.filter(x => grp(x.type) === grp(m.type) && x.path !== m.path);
  }
  function beginMove(g, m, info) {
    g.lastMove = { from: g.site, to: m.dest, path: m.path, via: m.via, type: m.type, legs: [{ from: g.site, to: m.dest, path: m.path }], ...info };
    const onward = onwardMoves(g, m);
    const can = onward.length ? g.players.filter(p => p.hand.presson > 0).map(p => p.id) : [];
    if (!can.length) return arrive(g, [m]);
    // response window: only Press On holders are asked (the view never says who)
    g.phase = 'move'; g.turn = -1;
    g.move = { m, onward, pending: {}, by: null };
    can.forEach(id => g.move.pending[id] = true);
  }
  function arrive(g, legs) {
    const from = g.site, last = legs[legs.length - 1], dest = last.dest;
    let at = from;
    g.lastMove.legs = legs.map(l => { const x = { from: at, to: l.dest, path: l.path, type: l.type }; at = l.dest; return x; });
    legs.forEach(l => { if (l.type === 'sea') { g.seaVoyages++; if (g.seaTokens < 2) g.seaTokens++; } });
    g.site = dest; g.move = null; g.turn = -1;
    let marker = null;
    if (dest !== CAMP) { marker = g.nextMarker++; (g.markers[dest] = g.markers[dest] || []).push(marker); }
    Object.assign(g.lastMove, { to: dest, marker, pressOn: legs.length > 1 });
    log(g, `The expedition travels by ${legs.map(l => l.type).join(' and ')}${last.via.length ? ' past ' + last.via.map(siteName).join(', ') : ''}${legs.length > 1 ? ' past ' + siteName(legs[0].dest) : ''} to ${siteName(dest)}${marker ? ' (marker ' + marker + ')' : ''}.`);
    const pending = {};
    g.players.forEach(p => {
      if (dest !== CAMP) p.curses.filter(id => GOAL[id].site === dest).forEach(id => { p.curses.splice(p.curses.indexOf(id), 1); p.shownC.push(id); log(g, `${p.name} is hit by the ${goalName(id)} (${GOAL[id].value}).`); });
      const o = revealOptions(g, p);
      if (o.ask) pending[p.id] = true;       // has a Bonus or Detour to decide on
      else o.site.forEach(id => showTreasure(g, p, id));
    });
    if (Object.keys(pending).length) { g.phase = 'reveal'; g.reveal = { site: dest, pending }; return; }
    afterArrive(g);
  }
  // treasures this player can score now: the site's own, and (with a Detour) a neighbour's by land, river or lake
  function detourSites(site) { const out = new Set(); PATHS.forEach(p => { if (p.type === 'sea') return; if (p.a === site) out.add(p.b); if (p.b === site) out.add(p.a); }); out.delete(CAMP); return [...out]; }
  function revealOptions(g, p) {
    const siteT = g.site === CAMP ? [] : p.treasures.filter(id => GOAL[id].site === g.site);
    const nb = detourSites(g.site);
    const detour = p.hand.detour ? p.treasures.filter(id => nb.includes(GOAL[id].site)) : [];
    const bonusFor = id => BONUS.filter(b => p.hand[b] > 0 && CARD[b].bonus === GOAL[id].sym);
    const ask = detour.length > 0 || siteT.some(id => bonusFor(id).length);
    return { site: siteT, detour, ask, bonusFor };
  }
  function showTreasure(g, p, id) { p.treasures.splice(p.treasures.indexOf(id), 1); p.shownT.push(id); log(g, `${p.name} uncovers the ${goalName(id)} (+${GOAL[id].value}).`); }
  function afterArrive(g) {
    g.reveal = null;
    const marker = g.lastMove && g.lastMove.marker, news = marker && NEWS[marker];
    if (news) {
      g.picks = {}; g.pickKind = 'news';
      g.players.forEach(p => { g.picks[p.id] = { options: g.treasureDeck.splice(-news.draw, news.draw), keep: news.keep }; });
      g.phase = 'pick';
      log(g, `News from the island! Everyone draws ${news.draw} treasures and keeps ${news.keep}.`);
      return;
    }
    afterNews(g);
  }

  // ---- events (resolved by whoever drew them) ----
  function startEvent(g, p, c) {
    g.discardPile.push(c);
    g.stats.events[c] = (g.stats.events[c] || 0) + 1;
    g.event = { card: c, pid: p.id };
    g.phase = 'event';
    log(g, `${p.name} draws an event: ${CARD[c].icon} ${CARD[c].name}!`);
    if (c === 'oldmap') g.event.options = g.treasureDeck.splice(-2, 2);
    if (c === 'fate') g.event.destiny = g.destinyDeck.pop() || null;
    if (c === 'storm') {
      const all = g.deck.concat(g.row.filter(Boolean), g.discardPile);
      g.deck = shuffle(g, all); g.discardPile = []; g.row = [];
      refillRow(g);
      log(g, 'Deck, row and discard pile are shuffled together and a new row is dealt.');
      if (!g.row.some(Boolean)) return endEvent(g);
    }
    if (c === 'oldmap' && !g.event.options.length) return endEvent(g);
    if (c === 'fate' && !g.event.destiny) return endEvent(g);
  }
  function endEvent(g) { g.event = null; g.phase = 'draw'; nextDrawer(g); }
  const landPaths = () => PATHS.filter(p => LAND.includes(p.type)).map(p => p.id);
  const waterPaths = () => PATHS.filter(p => isWater(p.type)).map(p => p.id);
  function resolveEvent(g, p, a) {
    const ev = g.event, c = ev.card, others = g.players.filter(q => q !== p);
    const target = () => { const q = others.find(q => q.id === a.target); if (!q) throw new Error('Choose another player'); return q; };
    const two = (self) => { const ids = Array.isArray(a.targets) ? [...new Set(a.targets)] : []; const pool = self ? g.players : others;
      if (ids.length !== 2 || ids.some(id => !pool.some(q => q.id === id))) throw new Error(`Choose 2 ${self ? '' : 'other '}players`); return ids.map(id => player(g, id)); };
    switch (c) {
      case 'monkeys': { const q = target(), pool = []; CARDS.forEach(k => { for (let j = 0; j < q.hand[k]; j++) pool.push(k); });
        if (pool.length) { const k = pool[Math.floor(rnd(g) * pool.length)]; q.hand[k]--; p.hand[k]++; log(g, `The monkeys snatch a card from ${q.name} for ${p.name}.`); }
        else log(g, `${q.name} has no cards for the monkeys.`); break; }
      case 'trader': { const q = target();
        if (q.treasures.length) { const id = q.treasures.splice(Math.floor(rnd(g) * q.treasures.length), 1)[0]; p.treasures.push(id); log(g, `The shady trader takes a secret treasure from ${q.name} for ${p.name}.`); }
        else log(g, `${q.name} has no secret treasures left.`); break; }
      case 'landbeast': case 'seabeast': { const id = a.path | 0, ok = (c === 'landbeast' ? landPaths() : waterPaths()).includes(id);
        if (!ok) throw new Error(c === 'landbeast' ? 'Choose a mountain, sand or jungle path' : 'Choose a river, lake or sea path');
        g.blockers[c === 'landbeast' ? 'land' : 'water'] = id; const P = PATHS[id];
        log(g, `${p.name} puts the ${CARD[c].name.toLowerCase()} on the ${P.type} path ${siteName(P.a)} – ${siteName(P.b)}.`); break; }
      case 'oldmap': { if (!ev.options.includes(a.keep)) throw new Error('Keep one of the two treasures');
        p.treasures.push(a.keep); g.treasureDeck.unshift(...ev.options.filter(x => x !== a.keep)); log(g, `${p.name} keeps one treasure from the old map.`); break; }
      case 'fate': { if (a.swap) { if (p.destiny) g.destinyDeck.unshift(p.destiny); p.destiny = ev.destiny; log(g, `${p.name} swaps their destiny.`); }
        else { g.destinyDeck.unshift(ev.destiny); log(g, `${p.name} keeps their destiny.`); } break; }
      case 'cursegiver': { two(false).forEach(q => { const cu = g.curseDeck.pop(); if (cu) { q.curses.push(cu); log(g, `${q.name} draws a curse.`); } }); break; }
      case 'panda': { const qs = two(true), d = {};
        qs.forEach(q => { const n = Math.min(3, handSize(q.hand)); if (n) d[q.id] = n; });
        log(g, `The clumsy panda: ${qs.map(q => q.name).join(' and ')} discard 3 cards each.`);
        g.event = null;
        if (Object.keys(d).length) { g.discard = d; g.phase = 'discard'; g.discardThen = 'draw'; return; }
        g.phase = 'draw'; return nextDrawer(g); }
      case 'storm': { const s = a.slot | 0, k = g.row[s]; if (!k) throw new Error('Take a card from the new row');
        g.row[s] = null; p.hand[k]++; refillRow(g); log(g, `${p.name} takes a ${CARD[k].name} from the new row.`); break; }
    }
    endEvent(g);
  }

  function finishPick(g) {
    const kind = g.pickKind; g.picks = null; g.pickKind = null;
    if (kind === 'start') return startBidding(g);
    afterNews(g);
  }
  function afterNews(g) {
    if (g.nextMarker > MARKERS) return endGame(g);
    // drawing: starting with the leader, everyone takes 1 free card, then may buy 1 more for 1 gold
    const n = g.players.length, order = [];
    for (let i = 0; i < n; i++) order.push((g.leader + i) % n);
    g.phase = 'draw'; g.draw = { order, step: 0, stage: 'free' }; g.turn = order[0];
  }
  function nextDrawer(g) {
    const d = g.draw;
    d.step++;
    if (d.step >= d.order.length) {
      if (d.stage === 'free') { d.stage = 'buy'; d.step = 0; }
      else { g.draw = null; return afterDraw(g); }
    }
    g.turn = d.order[d.step];
  }
  function afterDraw(g) {
    const over = {};
    g.players.forEach(p => { const n = handSize(p.hand) - HAND_LIMIT; if (n > 0) over[p.id] = n; });
    if (Object.keys(over).length) { g.discard = over; g.phase = 'discard'; return; }
    startBidding(g);
  }
  function endGame(g) {
    g.phase = 'over'; g.turn = -1;
    g.results = g.players.map(p => {
      const treasures = p.shownT.reduce((s, id) => s + GOAL[id].value, 0), curses = p.shownC.reduce((s, id) => s + GOAL[id].value, 0);
      const destiny = destinyScore(g, p.destiny, p.hand), bonus = BONUS_PTS * p.shownB.length;
      return { id: p.id, name: p.name, color: p.color, gold: p.gold, treasures, curses, bonus, destiny, destinyId: p.destiny, total: p.gold + treasures + curses + bonus + destiny,
        shownT: p.shownT.slice(), shownC: p.shownC.slice(), unplayedT: p.treasures.slice(), hiddenC: p.curses.slice() };
    }).sort((a, b) => b.total - a.total || b.gold - a.gold);
    g.winner = g.results[0].id;
    log(g, `The 16th marker is placed — the expedition is over. ${g.results[0].name} wins with ${g.results[0].total} points!`);
  }
  const BONUS_PTS = 3;
  function score(g, p) { return p.gold + p.shownT.reduce((s, id) => s + GOAL[id].value, 0) + p.shownC.reduce((s, id) => s + GOAL[id].value, 0) + BONUS_PTS * p.shownB.length; }

  // ---- actions ----
  function act(g, pid, a) {
    const p = player(g, pid), i = g.players.indexOf(p);
    if (g.phase === 'over') throw new Error('The game is over');
    if (g.phase === 'lobby') {
      if (i !== 0) throw new Error('Only the host can change the game');
      if (a.type === 'setOption') {
        if (a.key === 'bidding' && (a.value === 'shared' || a.value === 'classic')) g.options.bidding = a.value;
        else throw new Error('Unknown option');
      } else if (a.type === 'addBot') {   // bots played by the host's browser (lobby + rematch)
        const n = BOT_NAMES.find(nm => !g.players.some(q => q.name === nm)) || 'Bot';
        let k = 1; while (g.players.some(q => q.id === 'bot' + k)) k++;
        addPlayer(g, 'bot' + k, n, null, true);
      } else if (a.type === 'removeBot') {
        const k = g.players.map(q => q.bot).lastIndexOf(true); if (k < 0) throw new Error('No bots to remove');
        g.players.splice(k, 1);
      } else throw new Error('The game has not started');
      g.seq++; return;
    }
    switch (a.type) {
      case 'pick': {   // keep some treasures (setup, News)
        if (g.phase !== 'pick') throw new Error('Nothing to pick now');
        const pk = g.picks[pid]; if (!pk) throw new Error('You have already chosen');
        const keep = Array.isArray(a.keep) ? [...new Set(a.keep)] : [];
        if (keep.length !== pk.keep || keep.some(id => !pk.options.includes(id))) throw new Error(`Choose ${pk.keep} of the cards`);
        if (pk.destinies && !pk.destinies.includes(a.destiny)) throw new Error('Choose one of your two destinies');
        p.treasures.push(...keep);
        if (pk.destinies) { p.destiny = a.destiny; g.destinyDeck.unshift(...pk.destinies.filter(d => d !== a.destiny)); }   // the other to the bottom
        const rest = pk.options.filter(id => !keep.includes(id));
        if (g.pickKind === 'news') g.treasureDeck.unshift(...shuffle(g, rest));   // to the bottom of the deck
        // unkept starting treasures leave the game
        delete g.picks[pid];
        if (!Object.keys(g.picks).length) finishPick(g);
        break;
      }
      case 'commit': { // shared bidding: open a pot, back a pot, or switch (only as a pot's sole contributor)
        checkTurn(g, p);
        const b = g.bid;
        if (b.mode !== 'shared') throw new Error('Classic bidding: use a bid');
        const info = commitInfo(g, pid, pathArg(a.path), String(a.dest));
        if (!info) throw new Error('That is not a route from here');
        const amount = a.amount | 0, { m, target, cur, switching } = info;
        if (amount < 0) throw new Error('Amounts can\'t be negative');
        if (switching && !info.canSwitch) throw new Error('You are committed to your pot: others backed it too, so you can\'t switch');
        const firstOpen = !b.opened && i === g.leader;
        if (!switching && cur === target && target && amount < 1) throw new Error('Add at least 1');
        const newMine = info.carried + amount;
        if (!switching && !target && amount < 1 && !firstOpen) throw new Error('Open a pot with at least 1');
        if (!switching && target && cur !== target && amount < 1) throw new Error('Add at least 1');
        if (switching && newMine < 1) throw new Error('Add at least 1');
        if (newMine > capacity(p, m.type)) throw new Error(`You can't pay ${newMine} for ${m.type === 'air' ? 'air travel' : 'a ' + m.type + ' path'}`);
        if (m.type === 'air' && newMine < 1) throw new Error('Air travel can\'t be 0');
        const after = (target ? target.total : 0) + (cur === target ? amount : newMine);
        if (a.finalWord && !p.hand.final) throw new Error('You have no Final Word');
        if (a.finalWord && after < FINAL_MIN) throw new Error(`Final Word needs a pot of ${FINAL_MIN} or more`);
        // leave the old pot (it disappears if it was only ours)
        if (switching) { cur.contribs = cur.contribs.filter(c => c.pid !== pid); cur.total = cur.contribs.reduce((s, c) => s + c.amount, 0); if (!cur.contribs.length) b.pots.splice(b.pots.indexOf(cur), 1); }
        let pot = target;
        if (!pot) { pot = { key: routeKey(m.path, m.dest), path: m.path, dest: m.dest, type: m.type, contribs: [], total: 0, at: 0 }; b.pots.push(pot); }
        const c = pot.contribs.find(c => c.pid === pid);
        if (c) c.amount = newMine; else pot.contribs.push({ pid, amount: newMine });
        const before = pot.total; pot.total = pot.contribs.reduce((s, c) => s + c.amount, 0);
        if (pot.total > before || !pot.at) pot.at = ++b.clock;
        b.opened = true; b.since = {};
        const verb = switching ? 'switches to' : !target ? 'opens a pot on' : cur === target ? 'raises' : 'backs';
        log(g, `${p.name} ${verb} the ${m.type} route to ${siteName(m.dest)} (${switching ? 'moves ' + info.carried + (amount ? ' +' + amount : '') : '+' + amount}, total ${pot.total}).`);
        if (a.finalWord) {
          p.hand.final--; g.discardPile.push('final'); g.stats.finals++;
          log(g, `${p.name} plays Final Word! Bidding ends: the ${m.type} route to ${siteName(m.dest)} wins.`);
          resolveBid(g, pot); break;
        }
        g.turn = nextTurn(g, i);
        break;
      }
      case 'bid': {   // classic bidding
        checkTurn(g, p);
        const b = g.bid;
        if (b.mode !== 'classic') throw new Error('Shared bidding: open or back a pot');
        const m = findMove(g.site, pathArg(a.path), String(a.dest), g.blockers);
        if (!m) throw new Error('That is not a path from here');
        const amount = a.amount | 0, high = b.high;
        if (amount < 0) throw new Error('Bids can\'t be negative');
        if (high && amount <= high.amount) throw new Error(`Bid more than ${high.amount}`);
        if (amount > capacity(p, m.type)) throw new Error(`You can't pay ${amount} for ${m.type === 'air' ? 'air travel' : 'a ' + m.type + ' path'}`);
        if (m.type === 'air' && amount < 1) throw new Error('Air travel can\'t be 0');
        if (a.finalWord && !p.hand.final) throw new Error('You have no Final Word');
        if (a.finalWord && amount < FINAL_MIN) throw new Error(`Final Word needs a bid of ${FINAL_MIN} or more`);
        b.high = { pid, path: m.path, dest: m.dest, amount }; b.since = {}; b.opened = true;
        log(g, `${p.name} bids ${amount} to go by ${m.type} to ${siteName(m.dest)}.`);
        if (a.finalWord) {
          p.hand.final--; g.discardPile.push('final'); g.stats.finals++;
          log(g, `${p.name} plays Final Word! Bidding ends.`);
          resolveBid(g); break;
        }
        g.turn = nextTurn(g, i);
        if (lapDone(g)) resolveBid(g);
        break;
      }
      case 'pass': {
        checkTurn(g, p);
        if (!g.bid.opened) throw new Error('The leader must open the bidding (0 is allowed)');
        g.bid.since[pid] = true;
        log(g, `${p.name} passes.`);
        if (lapDone(g)) { resolveBid(g); break; }
        g.turn = nextTurn(g, i);
        break;
      }
      case 'hex': {   // a free extra on your bidding turn; the target can't act again this round
        checkTurn(g, p);
        const t = g.players.find(q => q.id === a.target);
        if (!p.hand.hex) throw new Error('You have no Hex');
        if (!t || t === p) throw new Error('Choose another player');
        if (g.bid.hexed[t.id]) throw new Error(`${t.name} is already hexed`);
        p.hand.hex--; g.discardPile.push('hex'); g.bid.hexed[t.id] = true; g.stats.hexes++;
        log(g, `${p.name} hexes ${t.name}: no more bidding for them this round.`);
        if (g.bid.opened && lapDone(g)) resolveBid(g);
        break;
      }
      case 'presson': {   // response window: the expedition doesn't stop, the leader carries on
        if (g.phase !== 'move' || g.move.by) throw new Error('Too late for Press On');
        if (!g.move.pending[pid] || !p.hand.presson) throw new Error('You have no Press On');
        p.hand.presson--; g.discardPile.push('presson'); g.stats.pressOns++;
        g.move.by = pid; g.move.pending = {}; g.turn = g.leader;
        log(g, `${p.name} plays Press On! The expedition doesn't stop at ${siteName(g.move.m.dest)}: ${g.players[g.leader].name} chooses where it goes on.`);
        break;
      }
      case 'continue': {  // let the expedition stop
        if (g.phase !== 'move' || g.move.by || !g.move.pending[pid]) throw new Error('Nothing to answer');
        delete g.move.pending[pid];
        if (!Object.keys(g.move.pending).length) arrive(g, [g.move.m]);
        break;
      }
      case 'onward': {    // the leader picks where a pressed-on expedition goes
        if (g.phase !== 'move' || !g.move.by) throw new Error('No Press On to resolve');
        if (i !== g.leader) throw new Error('The leader chooses');
        const o = g.move.onward.find(x => x.path === pathArg(a.path) && x.dest === String(a.dest));
        if (!o) throw new Error('Choose one of the onward paths');
        arrive(g, [g.move.m, o]);
        break;
      }
      case 'reveal': {    // treasure window: which site treasures to reveal (default all), Bonus cards, a Detour
        if (g.phase !== 'reveal' || !g.reveal.pending[pid]) throw new Error('Nothing to reveal');
        const o = revealOptions(g, p), hold = Array.isArray(a.hold) ? a.hold : [];
        if (hold.some(id => !o.site.includes(id))) throw new Error('You can only hold back this site\'s treasures');
        const shown = o.site.filter(id => !hold.includes(id));
        if (a.detour) { if (!o.detour.includes(a.detour)) throw new Error('No Detour to that treasure'); shown.push(a.detour); }
        const bonus = a.bonus && typeof a.bonus === 'object' ? a.bonus : {}, use = {};
        for (const tid in bonus) { const b = bonus[tid];
          if (!shown.includes(tid)) throw new Error('A Bonus goes with a treasure you reveal now');
          if (!BONUS.includes(b) || CARD[b].bonus !== GOAL[tid].sym) throw new Error('The Bonus symbol must match the treasure');
          use[b] = (use[b] || 0) + 1; if (use[b] > p.hand[b]) throw new Error('You don\'t have that many Bonus cards'); }
        if (a.detour) { p.hand.detour--; g.discardPile.push('detour'); g.stats.detours++; log(g, `${p.name} takes a Detour to ${siteName(GOAL[a.detour].site)}.`); }
        shown.forEach(id => showTreasure(g, p, id));
        for (const tid in bonus) { p.hand[bonus[tid]]--; p.shownB.push({ card: bonus[tid], t: tid }); g.stats.bonuses++; log(g, `${p.name} plays the ${CARD[bonus[tid]].name} (+${BONUS_PTS}).`); }
        if (hold.length) log(g, `${p.name} holds back ${hold.length} treasure${hold.length > 1 ? 's' : ''}.`);
        delete g.reveal.pending[pid];
        if (!Object.keys(g.reveal.pending).length) afterArrive(g);
        break;
      }
      case 'event': {
        if (g.phase !== 'event' || g.event.pid !== pid) throw new Error('No event to resolve');
        resolveEvent(g, p, a);
        break;
      }
      case 'take': {  // draw an adventure card: from the face-up row (slot 0..3) or the deck
        if (g.phase !== 'draw') throw new Error('No drawing now');
        if (g.turn !== i) throw new Error('Not your turn to draw');
        const buy = g.draw.stage === 'buy';
        if (buy && p.gold < 1) throw new Error('You need 1 gold to buy a card');
        let c;
        if (a.from === 'deck') { c = drawCard(g); if (!c) throw new Error('The deck is empty'); }
        else { const s = a.slot | 0; c = g.row[s]; if (!c) throw new Error('No card there'); g.row[s] = null; }
        if (IS_EVENT[c]) { if (buy) { p.gold--; g.bank++; } startEvent(g, p, c); break; }   // the event is the draw (no replacement)
        p.hand[c]++;
        refillRow(g);
        if (buy) { p.gold--; g.bank++; }
        log(g, `${p.name} ${buy ? 'buys' : 'takes'} ${a.from === 'deck' ? 'a card from the deck' : 'a ' + CARD[c].name + ' from the row'}${buy ? ' for 1 gold' : ''}.`);
        nextDrawer(g);
        break;
      }
      case 'skip': {  // don't buy (or nothing left to take)
        if (g.phase !== 'draw') throw new Error('No drawing now');
        if (g.turn !== i) throw new Error('Not your turn to draw');
        if (g.draw.stage === 'free' && (g.row.some(Boolean) || g.deck.length || g.discardPile.length)) throw new Error('Take your free card first');
        nextDrawer(g);
        break;
      }
      case 'discard': {
        if (g.phase !== 'discard' || !g.discard[pid]) throw new Error('You don\'t need to discard');
        const n = g.discard[pid], d = a.cards || {};
        let tot = 0;
        for (const c of CARDS) { const k = d[c] | 0; if (k < 0 || k > p.hand[c]) throw new Error('You don\'t have those cards'); tot += k; }
        if (tot !== n) throw new Error(`Discard exactly ${n} card${n > 1 ? 's' : ''}`);
        for (const c of CARDS) { const k = d[c] | 0; p.hand[c] -= k; for (let j = 0; j < k; j++) g.discardPile.push(c); }
        log(g, `${p.name} discards ${n} card${n > 1 ? 's' : ''}${g.discardThen ? '' : ' (hand limit ' + HAND_LIMIT + ')'}.`);
        delete g.discard[pid];
        if (!Object.keys(g.discard).length) { g.discard = null; if (g.discardThen === 'draw') { g.discardThen = null; g.phase = 'draw'; nextDrawer(g); } else startBidding(g); }
        break;
      }
      default: throw new Error('Unknown action');
    }
    g.seq++;
  }

  // what a given player is allowed to see
  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, leader: g.leader, turn: g.turn, site: g.site, markers: g.markers, nextMarker: g.nextMarker,
      row: g.row, deckCount: g.deck.length, discardCount: g.discardPile.length, treasureDeckCount: g.treasureDeck.length,
      seaVoyages: g.seaVoyages, bid: g.bid, lead: g.bid && g.bid.mode === 'shared' ? (leadingPot(g.bid) || {}).key || null : null,
      draw: g.draw, discard: g.discard, discardThen: g.discardThen, pickKind: g.pickKind, blockers: g.blockers,
      move: g.move ? { dest: g.move.m.dest, type: g.move.m.type, path: g.move.m.path, by: g.move.by, onward: g.move.onward, asked: !!g.move.pending[pid], waiting: !g.move.by && Object.keys(g.move.pending).length > 0 } : null,
      reveal: g.reveal ? { site: g.reveal.site, waiting: Object.keys(g.reveal.pending).length, mine: g.reveal.pending[pid] ? (o => ({ site: o.site, detour: o.detour }))(revealOptions(g, player(g, pid))) : null } : null,
      event: g.event ? { card: g.event.card, pid: g.event.pid, options: g.event.pid === pid ? g.event.options || null : null, destiny: g.event.pid === pid ? g.event.destiny || null : null } : null, lastMove: g.lastMove, seaTokens: g.seaTokens, bank: g.bank,
      picking: g.picks ? Object.keys(g.picks) : [], pick: g.picks && g.picks[pid] || null,
      log: g.log.slice(-60), winner: g.winner, results: g.results,
      players: g.players.map(p => {
        const me = p.id === pid;
        return { id: p.id, name: p.name, color: p.color, online: p.online, bot: p.bot, gold: p.gold,
          handCount: handSize(p.hand), treasureCount: p.treasures.length, curseCount: p.curses.length,
          shownT: p.shownT, shownC: p.shownC, shownB: p.shownB, score: score(g, p),
          hand: me || over ? p.hand : null, treasures: me || over ? p.treasures : null, curses: me || over ? p.curses : null, destiny: me || over ? p.destiny : null };
      }),
    };
  }

  return { MIN_PLAYERS, MAX_PLAYERS, START_GOLD, TOTAL_GOLD, MARKERS, HAND_LIMIT, ROW, NEWS, PLAYER_COLORS, FINAL_MIN, DEFAULT_OPTIONS,
    SITES, SITE, CAMP, PATHS, RIVERS, LAND, WATER, TRAVEL, SPECIAL, CARDS, CARD, DECK_COUNT, SYMBOLS, SYMBOL, GOALS, GOAL, REMOTE, DEGREE, DIST,
    isWater, payKind, moves, findMove, routeKey, capacity, payment, handSize, goalName, siteName, score, distances,
    leadingPot, potOf, commitInfo, refillRow, MOUNTS, seaPoints, BONUS, EVENTS, IS_EVENT, BONUS_PTS, onwardMoves, detourSites, revealOptions, landPaths, waterPaths, bestPayment, DESTINIES, DESTINY, destinyText, destinyScore, SET,
    newGame, addPlayer, start, rematch, act, view };
})();
if (typeof module !== 'undefined') module.exports = Engine;
