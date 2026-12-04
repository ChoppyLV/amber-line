// Server check: starts server/server.js on a free port and, for every game in games.json:
//  - its page loads from the server, has the ws transport switch injected, and contains the current shared/net.js
//  - a host and a player can create and join a room over the server, using the page's own networking code
//    (shared/net.js run in node with a stub game engine), and messages flow both ways.
// Also checks /home/, /games.json, 404 for anything else, and that unknown room prefixes are refused.
// Host migration: lobby hand-over (graceful and dropped), and on the server mid-game hand-over after the grace time
// (identical views, bots keep playing, the old host rejoins as a player), a host back within the grace time, snapshot limits.
// Run: node tests/server.test.js   (part of `npm test`)
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WebSocket = require('ws');
const { games, urlOf, ROOT } = require('../shared/games.js');
const os = require('os');
const RECORDS = require('../shared/records.js');
const RECORDS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'records-'));   // the server saves test records here, not in server/records
const SNAPSHOT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshots-'));
const ALIASES_FILE = path.join(SNAPSHOT_DIR, '..', path.basename(SNAPSHOT_DIR) + '-aliases.json');
fs.writeFileSync(ALIASES_FILE, JSON.stringify({ Choppy: 'Pāvels' }));
const HOST_GRACE_MS = 1500;   // the real server waits 30 s

let fails = 0;
const check = (name, ok, extra) => { if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : extra); } else console.log('ok  ', name); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { try { if (fn()) return true; } catch (e) {} await sleep(25); }
  throw new Error('timed out waiting for ' + what);
}

function startServer() {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', RECORDS_DIR, SNAPSHOT_DIR, ALIASES_FILE, HOST_GRACE_MS: String(HOST_GRACE_MS), PROMOTE_WAIT_MS: '3000' }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    const t = setTimeout(() => { p.kill(); reject(new Error('server did not start: ' + out)); }, 10000);
    p.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:(\d+)\//); if (m) { clearTimeout(t); resolve({ proc: p, port: +m[1] }); } });
    p.on('exit', code => { clearTimeout(t); reject(new Error('server exited ' + code + ': ' + out)); });
  });
}

// A fake page: just enough DOM for shared/net.js. Every $(id) is a dummy element.
function fakePage(cfg, port, opts) {
  opts = opts || {};
  const els = {};
  const el = () => ({ value: '', textContent: '', className: '', disabled: false, style: {}, onclick: null,
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, addEventListener() {}, click() {} });
  const renders = { n: 0 };
  // Stub engine: the network layer is game-agnostic, it only needs these calls.
  const Engine = {
    newGame: () => ({ phase: 'lobby', players: [], log: [] }),
    addPlayer: (g, id, name, token) => { g.players.push({ id, name, token, online: true }); },
    start: g => { g.phase = 'play'; },
    act: (g, pid, a) => { if (a.type === 'bad') throw new Error('bad action'); g.log.push(pid + ':' + a.type); },
    view: (g, pid) => ({ me: pid, phase: g.phase, players: g.players.map(p => ({ id: p.id, name: p.name, online: p.online })), log: g.log.slice() }),
  };
  const mem = opts.storage || new Map();
  const ctx = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, WebSocket, Engine,
    localStorage: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
    location: { search: '', hash: '', protocol: 'http:', host: '127.0.0.1:' + port, href: 'http://127.0.0.1:' + port + '/' },
    $: id => (els[id] = els[id] || el()),
    render: () => { renders.n++; },
    AMBER_TRANSPORT: 'ws', // what server/server.js injects
    addEventListener() {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opts.game) {   // a real game: shared core/cards + its engine and bot (browser scripts sharing globals)
    delete ctx.Engine;
    for (const file of ['shared/core.js', 'shared/cards.js', 'shared/board.js', 'games/' + opts.game + '/src/engine.js', 'games/' + opts.game + '/src/bot.js'])
      vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  const src = 'const NET_CFG = ' + JSON.stringify(cfg) + ';\n' + fs.readFileSync(path.join(ROOT, 'shared', 'net.js'), 'utf8');
  vm.runInContext(src, ctx, { filename: 'shared/net.js' });
  return { ctx, els, renders, mem, run: code => vm.runInContext(code, ctx) };
}

// ---------------- host migration ----------------
async function migrationTests(port, pages) {
  const cfg = { id: 'durak', prefix: 'durak-v1-', storage: 'durak', home: '../../home/' };
  const page = (storage) => { const p = fakePage(cfg, port, { game: 'durak', storage }); pages.push(p); return p; };
  const quit = p => p.run('try{ NET.peer && NET.peer.destroy(); }catch(e){} clearTimeout(NET.retry); clearTimeout(NET.takeoverTimer); NET.role=null');

  // --- lobby: the host leaves with the menu button → the next human takes over, same code, players, bots, options ---
  {
    const H = page(), A = page(), B = page();
    H.run("hostStart('Hosty')");
    await until(() => H.run('NET.code'), 5000, 'lobby host');
    const code = H.run('NET.code');
    A.run(`clientJoin('${code}', 'Anna')`); await until(() => H.run('G.players.length') === 2, 5000, 'A joins');
    B.run(`clientJoin('${code}', 'Ben')`); await until(() => H.run('G.players.length') === 3, 5000, 'B joins');
    H.run("send({type:'addBot'}); send({type:'setOption', key:'variant', value:'perevodnoy'})");
    await until(() => A.run('NET.lobbyG && NET.lobbyG.players.length') === 4 && B.run('NET.lobbyG && NET.lobbyG.options.variant') === 'perevodnoy', 5000, 'lobby shared');
    check('lobby: the lobby (without tokens) is shared with the players', A.run('NET.lobbyG.players.every(p => p.token === null)'));
    const aId = A.run('V.me'), bId = B.run('V.me');
    H.run('netHostLeave()');
    await until(() => A.run("NET.role === 'host' && NET.code") === code, 8000, 'A takes over');
    await until(() => B.run("V && V.players.length === 3 && NET.conn && NET.conn.open && !NET.waiting"), 15000, 'B follows');
    check('lobby migration: the next player is host with the same code', A.run("G.players[0].id") === aId && A.run('NET.me') === aId);
    check('lobby migration: same players (minus the old host), bot and options', A.run("G.players.map(p => p.bot ? 'bot' : p.name).join()") === 'Anna,Ben,bot' && A.run("G.options.variant") === 'perevodnoy', A.run("G.players.map(p=>p.name).join()"));
    check('lobby migration: the others rejoin their own seat', B.run('V.me') === bId && A.run(`G.players.find(p => p.id === '${bId}').online`) === true);
    check('lobby migration: everyone is told who the host is', A.run("G.log.some(l => /Anna is now the host/.test(l))"));
    check('lobby migration: the new host may change the game', (A.run("send({type:'setOption', key:'variant', value:'podkidnoy'}); G.options.variant") === 'podkidnoy'));
    // the new host drops (closed tab, no goodbye): the next human takes over again
    quit(A);
    await until(() => B.run("NET.role === 'host'"), 10000, 'B takes over');
    check('lobby migration: also when the host just disappears', B.run("G.players.map(p => p.bot ? 'bot' : p.name).join()") === 'Ben,bot' && B.run('NET.code') === code);
    quit(B); quit(H);
  }

  // --- running game on the server: the host disappears → after the grace time the next human continues ---
  const hostStep = (Hp, players) => {   // one move: a bot's on the host, a human's sent from their own page
    const a = JSON.parse(Hp.run("(function(){ const id=Engine.actors(G)[0]; return JSON.stringify({ id, bot: !!G.players.find(p=>p.id===id).bot, a: Bot.next(G, id) }); })()"));
    if (a.bot || a.id === Hp.run('NET.me')) { Hp.run(`Engine.act(G, ${JSON.stringify(a.id)}, ${JSON.stringify(a.a)}); hostBroadcast()`); return; }
    const pg = players.find(p => p.run('V && V.me') === a.id); pg.run(`send(${JSON.stringify(a.a)})`);
  };
  const views = Hp => JSON.parse(Hp.run("JSON.stringify(G.players.map(p => { const v = Engine.view(G, p.id); delete v.log; v.players.forEach(q => delete q.online); return v; }))"));
  {
    const hostStore = new Map();
    const H = page(hostStore), A = page(), B = page();
    H.run("hostStart('Hosty')"); await until(() => H.run('NET.code'), 5000, 'game host');
    const code = H.run('NET.code');
    A.run(`clientJoin('${code}', 'Anna')`); await until(() => H.run('G.players.length') === 2, 5000, 'A');
    B.run(`clientJoin('${code}', 'Ben')`); await until(() => H.run('G.players.length') === 3, 5000, 'B');
    H.run("send({type:'addBot'}); Engine.start(G, 4242); hostBroadcast()");
    for (let k = 0; k < 6; k++) { const s = H.run('G.seq'); hostStep(H, [A, B]); await until(() => H.run('G.seq') > s, 5000, 'move ' + k); }
    await sleep(1300);   // the server writes the snapshot file at most once a second
    const file = path.join(SNAPSHOT_DIR, 'durak-v1-' + code + '.json');
    check('snapshot: the server keeps one file for the running game', fs.existsSync(file) && fs.readdirSync(SNAPSHOT_DIR).filter(x => x.includes(code)).length === 1);
    check('snapshot: the latest state', JSON.parse(fs.readFileSync(file, 'utf8')).seq === H.run('G.seq'));
    const before = views(H), seq = H.run('G.seq'), aId = A.run('V.me'), recLen = H.run('G.record.actions.length');
    H.run('NET.peer.destroy()');   // the host's tab closes
    await until(() => A.run('NET.waiting') && B.run('NET.waiting'), 5000, 'host lost');
    check('mid-game: the players are told to wait for the host', true);
    await sleep(HOST_GRACE_MS - 500);
    check('mid-game: nobody takes over within the grace time', A.run('NET.role') === 'client' && B.run('NET.role') === 'client');
    await until(() => A.run("NET.role === 'host'"), 8000, 'A promoted');
    await until(() => B.run("V && !NET.waiting && NET.conn && NET.conn.open") && A.run(`G.players.find(p => p.id === ${JSON.stringify(B.run('V.me'))}).online`), 10000, 'B back');
    check('mid-game: the next human (seat after the host) is the new host, same room code', A.run('NET.me') === aId && A.run('NET.code') === code);
    check('mid-game: the game state is identical (every player\'s view)', JSON.stringify(views(A)) === JSON.stringify(before) && A.run('G.seq') === seq, 'views differ');
    check('mid-game: the game record continues', A.run('G.record.actions.length') === recLen && A.run('G.record.room') === code);
    // the old host comes back later (Resume): it rejoins its own seat as a player
    const H2 = page(hostStore);
    H2.run("hostStart(null, JSON.parse(store.get('durak-host')))");
    await until(() => H2.run("NET.role === 'client' && V && V.me === 'host'"), 15000, 'old host rejoins');
    check('mid-game: the old host rejoins as a player in its own seat', A.run("NET.role") === 'host' && A.run("G.players.find(p => p.id === 'host').online") === true);
    // everyone (bots too) keeps playing under the new host
    for (let k = 0; k < 8 && A.run("G.phase") !== 'over'; k++) { const s = A.run('G.seq'); hostStep(A, [B, H2]); await until(() => A.run('G.seq') > s, 5000, 'move after ' + k); }
    const moved = A.run("G.record.actions.slice(" + recLen + ").map(x => x.p)");
    check('mid-game: play goes on under the new host, bots too', moved.length >= 8 || A.run("G.phase") === 'over', moved);
    check('mid-game: the bot moved after the hand-over', moved.some(p => /^bot/.test(p)) || A.run("G.phase") === 'over', moved);
    check('mid-game: actions after the hand-over are recorded', A.run('G.record.actions.length') === recLen + moved.length);
    quit(H2); quit(B); quit(A);
  }

  // --- the host is back within the grace time: a normal Resume, nobody else takes over ---
  {
    const hostStore = new Map();
    const H = page(hostStore), A = page();
    H.run("hostStart('Hosty')"); await until(() => H.run('NET.code'), 5000, 'host 2');
    const code = H.run('NET.code');
    A.run(`clientJoin('${code}', 'Anna')`); await until(() => H.run('G.players.length') === 2, 5000, 'A 2');
    H.run("send({type:'addBot'}); Engine.start(G, 777); hostBroadcast()");
    await until(() => A.run("V && V.phase === 'play'"), 5000, 'started 2');
    const seq = H.run('G.seq');
    H.run('NET.peer.destroy()');
    await until(() => A.run('NET.waiting'), 5000, 'host lost 2');
    const H2 = page(hostStore);
    H2.run("hostStart(null, JSON.parse(store.get('durak-host')))");
    await until(() => H2.run("NET.role === 'host' && NET.code") === code && A.run('!NET.waiting && V.seq') === seq, 5000, 'resume');
    await sleep(HOST_GRACE_MS + 800);
    check('host back within the grace time: still the host, the player stays a player', H2.run("NET.role") === 'host' && A.run('NET.role') === 'client' && H2.run(`G.players.find(p => p.id === ${JSON.stringify(A.run('V.me'))}).online`) === true);
    quit(A); quit(H2);
  }

  // --- snapshot limits: too big refused, one per room, gone when the game ends ---
  {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws');
    const replies = [];
    ws.on('message', d => replies.push(JSON.parse(d)));
    await new Promise(r => ws.on('open', r));
    ws.send(JSON.stringify({ op: 'host', room: 'durak-v1-SNAP' }));
    await until(() => replies.some(m => m.op === 'hosted'), 3000, 'snap host');
    ws.send(JSON.stringify({ op: 'snapshot', data: 'x'.repeat(2 * 1024 * 1024 + 10) }));
    await until(() => replies.some(m => m.code === 'snapshot-too-big'), 3000, 'too big');
    check('snapshot: over 2 MB refused', !fs.existsSync(path.join(SNAPSHOT_DIR, 'durak-v1-SNAP.json')));
    ws.send(JSON.stringify({ op: 'snapshot', data: '{"seq":1}' })); ws.send(JSON.stringify({ op: 'snapshot', data: '{"seq":2}' }));
    await sleep(1300);
    check('snapshot: only the latest one per room', fs.readFileSync(path.join(SNAPSHOT_DIR, 'durak-v1-SNAP.json'), 'utf8') === '{"seq":2}' && fs.readdirSync(SNAPSHOT_DIR).filter(x => x.includes('SNAP')).length === 1);
    ws.send(JSON.stringify({ op: 'snapshot', over: true }));
    await sleep(300);
    check('snapshot: removed when the game ends', !fs.existsSync(path.join(SNAPSHOT_DIR, 'durak-v1-SNAP.json')));
    ws.close();
  }

  // --- a server restart: running games come back from their snapshot files and wait for their host ---
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshots-restart-'));
    fs.writeFileSync(path.join(dir, 'durak-v1-RSTR.json'), JSON.stringify({ seq: 5, hostId: 'host', players: [{ id: 'host', token: 'a' }] }));
    fs.writeFileSync(path.join(dir, 'not-a-room.json'), '{}');
    const p = spawn(process.execPath, [path.join(ROOT, 'server', 'server.js')], { env: { ...process.env, PORT: '0', HOST: '127.0.0.1', RECORDS_DIR, SNAPSHOT_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; p.stdout.on('data', d => out += d);
    try {
      await until(() => /http:\/\/127\.0\.0\.1:(\d+)\//.test(out), 10000, 'restarted server');
      const port2 = +out.match(/http:\/\/127\.0\.0\.1:(\d+)\//)[1];
      const health = await (await fetch('http://127.0.0.1:' + port2 + '/health')).text();
      check('restart: a running game comes back from its snapshot file', /rooms=1 snapshots=1/.test(health) && /restored 1 running game/.test(out), health);
      const joined = await wsTry(port2, { op: 'join', room: 'durak-v1-RSTR' });
      check('restart: players can rejoin it while it waits for its host', joined.op === 'joined', joined);
    } finally { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
  }
}

function wsTry(port, msg) { // one raw protocol exchange: send msg, return the first reply
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/ws');
    const t = setTimeout(() => { ws.terminate(); reject(new Error('no reply')); }, 5000);
    ws.on('open', () => ws.send(JSON.stringify(msg)));
    ws.on('message', d => { clearTimeout(t); ws.close(); resolve(JSON.parse(d)); });
    ws.on('error', reject);
  });
}

(async () => {
  const { proc, port } = await startServer();
  const base = 'http://127.0.0.1:' + port;
  const pages = [];
  try {
    // home page + games list
    const home = await fetch(base + '/home/');
    check('/home/ loads', home.status === 200 && /games\.json/.test(await home.text()));
    const list = await (await fetch(base + '/games.json')).json();
    check('/games.json lists every game', JSON.stringify(list.map(g => g.id)) === JSON.stringify(games.map(g => g.id)));
    for (const p of ['/package.json', '/server/server.js', '/shared/net.js', '/src/app.html', '/games.json/../package.json'])
      check('404 for ' + p, (await fetch(base + p)).status === 404);
    // game records: POST /records saves a file (never served); bad, oversized or duplicate records are refused
    const post = (body, type) => fetch(base + '/records', { method: 'POST', headers: { 'Content-Type': type || 'application/json' }, body });
    for (const g of games) {
      const E = RECORDS.game(g.id).E || {}, n = g.id === 'amberline' ? 2 : Math.min(E.MAX_PLAYERS || 3, Math.max(E.MIN_PLAYERS || 3, 3));   // 3 players where the game allows it
      const rec = RECORDS.simulate(g.id, n, { seed: 11 }).rec;
      const r1 = await post(JSON.stringify(rec));
      const saved = r1.status === 201 && (await r1.json()).saved;
      check(`records: ${g.id} record saved`, saved && fs.existsSync(path.join(RECORDS_DIR, saved)), r1.status);
      check(`records: ${g.id} saved file replays`, saved && JSON.stringify(RECORDS.replay(JSON.parse(fs.readFileSync(path.join(RECORDS_DIR, saved), 'utf8'))).results) === JSON.stringify(rec.results));
      if (g.id === 'echoisle') {
        check('records: duplicate refused', (await post(JSON.stringify(rec))).status === 409);
        check('records: not served', (await fetch(base + '/records')).status === 404 && (await fetch(base + '/records/' + saved)).status === 404 && (await fetch(base + '/server/records/' + saved)).status === 404);
      }
    }
    check('records: bad JSON refused', (await post('{nope')).status === 400);
    check('records: nonsense refused', (await post(JSON.stringify({ format: 1, game: 'echoisle', id: 'x' }))).status === 400);
    check('records: wrong content type refused', (await post('{}', 'text/plain')).status === 415);
    const huge = await post(JSON.stringify({ pad: 'x'.repeat(1100 * 1024) })).catch(() => ({ status: 413 }));
    check('records: over 1 MB refused', huge.status === 413, huge.status);
    check('records: only the good ones on disk', fs.readdirSync(RECORDS_DIR).length === games.length, fs.readdirSync(RECORDS_DIR));
    // stats: the bot-only test records above don't count; two people's games do, and the reply has the rating changes
    const statsPage = async u => { const r = await fetch(base + u); return { status: r.status, text: await r.text() }; };
    let sp = await statsPage('/stats/');
    check('stats: page loads, bot games not counted', sp.status === 200 && /Stats &amp; rankings/.test(sp.text) && /No games yet/.test(sp.text), sp.status);
    check('stats: /stats redirects', (await fetch(base + '/stats', { redirect: 'manual' })).status === 301);
    const human = (names, seed, id) => { const rec = RECORDS.simulate('fourinarow', 2, { seed }).rec;
      rec.transport = 'ws'; rec.sandbox = false; rec.id = id;
      [rec.lobby, rec.players].forEach(l => l.forEach(p => { p.bot = false; p.name = names[rec.lobby.findIndex(q => q.id === p.id)]; }));
      rec.results.forEach(r => { r.name = names[rec.lobby.findIndex(q => q.id === r.id)]; }); return rec; };
    const hr = await post(JSON.stringify(human(['Anna', 'Choppy'], 21, 'STAT-1')));
    const hj = hr.status === 201 ? await hr.json() : {};
    const ch = hj.ratings && hj.ratings.changes ? Object.values(hj.ratings.changes) : [];
    check('stats: saving a 2-person game replies with rating changes', hj.ratings && hj.ratings.rated && ch.length === 2 && ch.every(c => Math.abs(c.after - c.before) === 16 || c.after === c.before), hj);
    check('stats: the reply uses the alias name', ch.some(c => c.name === 'Pāvels'), ch);
    const br = await post(JSON.stringify(Object.assign(RECORDS.simulate('fourinarow', 2, { seed: 22 }).rec, { transport: 'ws', sandbox: false, id: 'STAT-2' })));
    check('stats: a bot-only game is not rated', br.status === 201 && (await br.json()).ratings.rated === false);
    sp = await statsPage('/stats/');
    check('stats: the new game shows at once', /Four in a Row/.test(sp.text) && /Anna/.test(sp.text) && /Pāvels/.test(sp.text) && !/Choppy/.test(sp.text));
    const pl = await statsPage('/stats/player/' + encodeURIComponent('pāvels') + '/');
    check('stats: player page', pl.status === 200 && pl.text.includes('<h1>Pāvels</h1>'), pl.status);
    check('stats: player page via alias', (await statsPage('/stats/player/Choppy/')).status === 200);
    check('stats: unknown player 404', (await statsPage('/stats/player/Nobody/')).status === 404);
    check('stats: player link without slash redirects', (await fetch(base + '/stats/player/Anna', { redirect: 'manual' })).status === 301);
    check('stats: json', (await (await fetch(base + '/stats/api.json')).json()).total === 1);
    for (const p of ['/aliases.json', '/server/aliases.json', '/stats/../server/aliases.json', '/stats/aliases.json'])
      check('stats: aliases not served ' + p, !/Choppy/.test((await statsPage(p)).text));
    const bad = await wsTry(port, { op: 'host', room: 'nosuchgame-v1-ABCD' });
    check('unknown room prefix refused', bad.op === 'error' && bad.code === 'bad-room', bad);

    const net = fs.readFileSync(path.join(ROOT, 'shared', 'net.js'), 'utf8');
    for (const g of games) {
      const url = urlOf(g);
      // page loads, ws transport injected, built from the current shared/net.js with this game's config
      const r = await fetch(base + url);
      const html = await r.text();
      check(`${g.id}: ${url} loads`, r.status === 200 && html.length > 1000, r.status);
      check(`${g.id}: ws transport injected`, html.includes('window.AMBER_TRANSPORT="ws"') && html.includes('function WsPeer('));
      check(`${g.id}: page has the current shared/net.js (rebuild if this fails)`, html.replace(/\r/g, '').includes(net.replace(/\r/g, '')));
      check(`${g.id}: page uses its prefix from games.json`, html.includes('"prefix":' + JSON.stringify(g.prefix)));
      // the Main menu button: built by shared/net.js, pointing at the game picker relative to the game's folder
      const home = '../'.repeat(g.folder ? g.folder.split('/').length : 0) + 'home/';
      check(`${g.id}: Main menu link → ${home}`, html.includes('"home":' + JSON.stringify(home)) && html.includes('function netAddMenu(') && html.includes('netAddMenu();'));
      const resolved = new URL(home, base + url).pathname, viaPages = new URL(home, 'https://x.github.io/amber-line' + url).pathname;
      check(`${g.id}: menu link resolves to /home/ here and /amber-line/home/ on GitHub Pages`, resolved === '/home/' && viaPages === '/amber-line/home/', resolved + ' ' + viaPages);
      if (g.folder) { const rr = await fetch(base + '/' + g.folder, { redirect: 'manual' }); check(`${g.id}: /${g.folder} redirects`, rr.status === 301 && rr.headers.get('location') === url); }

      // host creates a room, a player joins it, both ways of messaging work
      const cfg = { prefix: g.prefix, storage: g.storage, sandboxNoSave: !!g.sandboxNoSave };
      const host = fakePage(cfg, port), cli = fakePage(cfg, port);
      pages.push(host, cli);
      host.run(`hostStart('Hosty')`);
      await until(() => host.run('NET.code'), 5000, g.id + ' host room');
      const code = host.run('NET.code');
      check(`${g.id}: host created room ${code}`, /^[A-Z0-9]{4}$/.test(code));
      cli.run(`clientJoin(${JSON.stringify(code)}, 'Joiny')`);
      await until(() => cli.run('V && V.players.length === 2'), 5000, g.id + ' join');
      check(`${g.id}: player joined over the server`, host.run('G.players.map(p=>p.name).join()') === 'Hosty,Joiny' && cli.run('V.me') !== 'host');
      cli.run(`send({type:'hello-action'})`);
      await until(() => host.run('G.log.length') === 1, 5000, g.id + ' action');
      check(`${g.id}: player action reached host`, host.run('G.log[0]') === cli.run('V.me') + ':hello-action');
      await until(() => cli.run('V.log.length') === 1, 5000, g.id + ' state');
      check(`${g.id}: host state reached player`, cli.run('V.log[0]').endsWith(':hello-action'));
      // a third player joins the lobby and leaves with the Main menu button: the host drops them from the list
      const c3 = fakePage(cfg, port); pages.push(c3);
      c3.run(`clientJoin(${JSON.stringify(code)}, 'Leavy')`);
      await until(() => host.run('G.players.length') === 3, 5000, g.id + ' third join');
      c3.run('netLeave()');
      await until(() => host.run('G.players.length') === 2, 5000, g.id + ' leave');
      check(`${g.id}: a player leaving the lobby disappears from the list`, host.run('G.players.map(p=>p.name).join()') === 'Hosty,Joiny');
      const pid = cli.run('V.me');
      // player drops and reconnects with its token (same player id, not a new seat)
      host.run('Engine.start(G); hostBroadcast()');
      await until(() => cli.run('V.phase') === 'play', 5000, g.id + ' start');
      cli.run('NET.conn.close()');
      await until(() => host.run(`G.players.find(p=>p.id===${JSON.stringify(pid)}).online === false`), 5000, g.id + ' offline');
      await until(() => host.run(`G.players.find(p=>p.id===${JSON.stringify(pid)}).online === true`), 10000, g.id + ' reconnect');
      check(`${g.id}: player reconnects to the same seat`, host.run('G.players.length') === 2);
      // a second room with the same code is refused while the host is there
      const taken = await wsTry(port, { op: 'host', room: g.prefix + code });
      check(`${g.id}: room code can't be taken twice`, taken.op === 'error' && taken.code === 'taken', taken);
      host.run('NET.peer.destroy()'); cli.run('NET.peer.destroy(); clearTimeout(NET.retry); NET.role=null');
    }
    await migrationTests(port, pages);
  } catch (e) {
    fails++; console.log('FAIL', e.message);
  } finally {
    proc.kill();
    fs.rmSync(RECORDS_DIR, { recursive: true, force: true });
    fs.rmSync(SNAPSHOT_DIR, { recursive: true, force: true });
  }
  console.log(fails ? `\n${fails} server check(s) FAILED` : '\nserver checks passed');
  process.exit(fails ? 1 : 0);
})();
