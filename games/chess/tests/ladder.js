// Chess bot difficulty ladder: self-play between adjacent levels (colours alternate), in parallel worker threads.
//   npm run report:chess                      full ladder: 200 games per adjacent pair
//   node games/chess/tests/ladder.js --games 60 --pairs beginner-casual,club-strong --workers 8
//   … --stockfish <stockfish.js engine file> [--sf-games 40] [--sf-elo 1320] [--sf-ms 500] [--level strong]
//        also plays that level against Stockfish with UCI_LimitStrength (an outside anchor for the Elo labels; get the
//        engine with `npm install stockfish` somewhere outside the repo — it is not a dependency)
// Each level should score ≈85–90% against the level below (≈300–400 Elo). Prints score, draws, the Elo gap that
// score implies, and the average game length. Also used by games/chess/tests/test.js (quick version, `ladder()`).
'use strict';
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const E = require('../src/engine.js');
const B = require('../src/bot.js');
const ORDER = E.BOT_LEVELS.map(l => l.id);

// one game: `hi` against `lo`, hi plays White when hiWhite; returns hi's score (1 / 0.5 / 0) and plies
function play(hi, lo, hiWhite, seed) {
  const g = E.newGame();
  E.addPlayer(g, 'h', 'H', null, true); E.addPlayer(g, 'l', 'L', null, true);
  g.players[0].level = hi; g.players[1].level = lo;
  E.start(g, seed);
  g.white = hiWhite ? 0 : 1;
  for (let n = 0; g.phase === 'play' && n < 2000; n++) {
    const pid = E.actors(g)[0], a = B.next(g, pid);
    E.act(g, pid, a);
  }
  const r = g.results.find(x => x.id === 'h');
  return { s: r.score, plies: g.hist.length, reason: g.reason };
}

if (!isMainThread) {
  const { jobs, levels } = workerData, out = [];
  for (const k in levels || {}) B.LEVELS[k] = Object.assign({}, B.LEVELS[k], levels[k]);   // tuning overrides
  for (const j of jobs) out.push(Object.assign({ pair: j.pair }, play(j.hi, j.lo, j.hiWhite, j.seed)));
  parentPort.postMessage(out);
  return;
}

const elo = s => s <= 0 ? -Infinity : s >= 1 ? Infinity : -400 * Math.log10(1 / s - 1);
// run `games` per pair across `workers` threads → { 'casual-beginner': { score, draws, elo, plies, n } }
function ladder({ games = 200, pairs, levels, workers = Math.max(1, require('os').cpus().length - 1) } = {}) {
  pairs = pairs || ORDER.slice(1).map((hi, k) => [hi, ORDER[k]]);
  const jobs = [];
  pairs.forEach(([hi, lo]) => { for (let k = 0; k < games; k++) jobs.push({ pair: hi + '-' + lo, hi, lo, hiWhite: k % 2 === 0, seed: 1000 + k }); });
  // deal the jobs round-robin so slow pairs (strong) spread over every thread
  const parts = Array.from({ length: Math.min(workers, jobs.length) }, () => []);
  jobs.forEach((j, k) => parts[k % parts.length].push(j));
  return Promise.all(parts.map(p => new Promise((res, rej) => {
    const w = new Worker(__filename, { workerData: { jobs: p, levels } });
    w.on('message', res); w.on('error', rej);
  }))).then(rs => {
    const res = {};
    rs.flat().forEach(r => {
      const x = res[r.pair] || (res[r.pair] = { n: 0, pts: 0, draws: 0, plies: 0, reasons: {} });
      x.n++; x.pts += r.s; x.plies += r.plies; if (r.s === 0.5) x.draws++; x.reasons[r.reason] = (x.reasons[r.reason] || 0) + 1;
    });
    for (const k in res) { const x = res[k]; x.score = x.pts / x.n; x.elo = elo(x.score); x.plies = Math.round(x.plies / x.n); }
    return res;
  });
}
// our bot against Stockfish (UCI over stdio, one engine process per game, `par` games at a time)
async function vsStockfish({ engine, games = 40, sfElo = 1320, ms = 500, level = 'strong', par = 6 }) {
  const { spawn } = require('child_process');
  const one = k => new Promise((resolve, reject) => {
    const sf = spawn(process.execPath, [engine], { stdio: ['pipe', 'pipe', 'ignore'] });
    let buf = '', want = null;
    sf.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (want && want.re.test(line)) { const w = want; want = null; w.res(line); } } });
    sf.on('error', reject);
    const cmd = c => sf.stdin.write(c + '\n');
    const wait = (c, re) => new Promise(res => { want = { re, res }; cmd(c); });
    (async () => {
      await wait('uci', /^uciok/);
      cmd('setoption name UCI_LimitStrength value true'); cmd('setoption name UCI_Elo value ' + sfElo);
      await wait('isready', /^readyok/);
      const g = E.newGame(); E.addPlayer(g, 'h', 'Bot', null, true); E.addPlayer(g, 's', 'SF', null, true);
      g.players[0].level = level; E.start(g, 5000 + k); g.white = k % 2 ? 1 : 0;
      const uci = [];
      while (g.phase === 'play') {
        const pid = E.actors(g)[0]; let a;
        if (pid === 'h') a = B.next(g, pid);
        else { const line = await wait(`position startpos${uci.length ? ' moves ' + uci.join(' ') : ''}\ngo movetime ${ms}`, /^bestmove/); const m = line.split(' ')[1]; a = { type: 'move', from: m.slice(0, 2), to: m.slice(2, 4), promo: m[4] || undefined }; }
        if (a.type !== 'move') { a = null; }
        if (!a) { E.act(g, pid, { type: 'resign' }); break; }
        E.act(g, pid, a); uci.push(a.from + a.to + (a.promo || ''));
      }
      sf.kill();
      resolve(g.results.find(x => x.id === 'h').score);
    })().catch(e => { sf.kill(); reject(e); });
  });
  const scores = []; let next = 0;
  await Promise.all(Array.from({ length: par }, async () => { while (next < games) { const k = next++; scores.push(await one(k)); } }));
  const pts = scores.reduce((a, b) => a + b, 0);
  return { n: games, pts, score: pts / games, draws: scores.filter(x => x === 0.5).length, elo: sfElo + elo(pts / games) };
}
module.exports = { ladder, play, elo, ORDER, vsStockfish };

if (require.main === module) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
  const games = +arg('games', 200), workers = +arg('workers', 0) || undefined, levels = arg('levels') ? JSON.parse(arg('levels')) : undefined;   // --levels '{"club":{"blunder":0.2}}'
  const pairs = arg('pairs') ? arg('pairs').split(',').map(p => p.split('-').reverse()) : undefined;   // "lo-hi" pairs
  const t0 = Date.now();
  console.log(`chess bot ladder: ${games} games per pair, colours alternate`);
  ladder({ games, pairs, workers, levels }).then(res => {
    for (const [k, x] of Object.entries(res)) {
      const [hi, lo] = k.split('-');
      console.log(`  ${hi.padEnd(8)} vs ${lo.padEnd(8)}  ${(x.score * 100).toFixed(1).padStart(5)}%  (${x.pts}/${x.n}, ${x.draws} draws)  ≈ ${isFinite(x.elo) ? '+' + Math.round(x.elo) : '∞'} Elo   ${x.plies} plies/game   ${Object.entries(x.reasons).map(([r, n]) => r + ' ' + n).join(', ')}`);
    }
    console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    if (!arg('stockfish')) return;
    const o = { engine: arg('stockfish'), games: +arg('sf-games', 40), sfElo: +arg('sf-elo', 1320), ms: +arg('sf-ms', 500), level: arg('level', 'strong') };
    console.log(`${o.level} vs Stockfish (UCI_LimitStrength, UCI_Elo ${o.sfElo}, ${o.ms} ms/move), ${o.games} games…`);
    return vsStockfish(o).then(r => console.log(`  ${o.level}: ${(r.score * 100).toFixed(1)}% (${r.pts}/${r.n}, ${r.draws} draws) → ≈ ${Math.round(r.elo)} on Stockfish's UCI_Elo scale`));
  });
}
