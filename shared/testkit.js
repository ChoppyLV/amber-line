// Test kit for the games under games/ (node). Each game's tests/test.js:
//   const T = require('../../../shared/testkit.js')('durak');
//   T.sims({ n: 300, sizes: [2,3,4], invariant: (g, step) => ..., onEnd: g => ... });   bot vs bot games
//   T.check('name', ok, extra);  T.throws(fn);  T.done();                                 unit tests
// sims() checks: no engine error from a bot move, every game ends (step cap), the invariant after every
// action, and that seed + the action list replays each game to the identical final state.
'use strict';
const path = require('path');
module.exports = function (gameId) {
  const dir = path.join(__dirname, '..', 'games', gameId, 'src');
  const E = require(path.join(dir, 'engine.js')), B = require(path.join(dir, 'bot.js'));
  let fails = 0, checks = 0;
  const check = (name, ok, extra) => { checks++; if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : (typeof extra === 'string' ? extra : JSON.stringify(extra))); } return ok; };
  const throws = fn => { try { fn(); return false; } catch (e) { return true; } };
  // a started game with n players (p0..), all marked as bots, in lobby order
  function newGame(n, options, seed) {
    const g = E.newGame(options);
    for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true);
    E.start(g, seed === undefined ? 12345 : seed);
    return g;
  }
  // let the bots play until the game ends (or maxSteps); returns { g, actions, err, steps }
  function play(g, opts) {
    opts = opts || {};
    const actions = []; let steps = 0, err = null;
    while (g.phase !== 'over' && steps < (opts.maxSteps || 20000)) {
      const who = E.actors(g); if (!who.length) { err = 'nobody can act in phase ' + g.phase; break; }
      const pid = who[0], a = B.next(g, pid);
      if (!a) { err = `bot ${pid} has no move in phase ${g.phase}`; break; }
      try { E.act(g, pid, a); } catch (e) { err = `${e.message} — ${pid} ${JSON.stringify(a)}`; break; }
      actions.push({ p: pid, a: JSON.parse(JSON.stringify(a)) }); steps++;
      if (opts.invariant) { const bad = opts.invariant(g, steps); if (bad) { err = 'invariant: ' + bad; break; } }
      if (opts.afterAct) opts.afterAct(g, pid, a);
    }
    if (!err && g.phase !== 'over') err = 'did not finish in ' + steps + ' steps';
    return { g, actions, err, steps };
  }
  function replay(n, options, seed, actions) {
    const g = E.newGame(options);
    for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true);
    E.start(g, seed);
    actions.forEach(x => E.act(g, x.p, x.a));
    return g;
  }
  // N bot-vs-bot games over the given table sizes and option sets
  function sims(o) {
    const n = o.n || 300, sizes = o.sizes, optionSets = o.options || [undefined];
    let errors = 0, done = 0, steps = 0, replays = 0, replayBad = 0;
    for (let k = 0; k < n; k++) {
      const size = sizes[k % sizes.length], options = optionSets[Math.floor(k / sizes.length) % optionSets.length], seed = 1000 + k * 7919;
      const g = newGame(size, options, seed);
      const r = play(g, { invariant: o.invariant, maxSteps: o.maxSteps });
      if (r.err) { errors++; if (errors <= 5) console.log('GAME ERROR', `#${k} ${size}p ${JSON.stringify(options || {})}:`, r.err); continue; }
      done++; steps += r.steps;
      if (o.onEnd) { const bad = o.onEnd(r.g); if (bad) { errors++; if (errors <= 5) console.log('END CHECK', `#${k}:`, bad); } }
      if (k < (o.replays === undefined ? 40 : o.replays)) { replays++; if (JSON.stringify(replay(size, options, seed, r.actions)) !== JSON.stringify(r.g)) replayBad++; }
    }
    check(`${gameId}: ${n} bot games without errors`, errors === 0, errors + ' errors');
    check(`${gameId}: every game ended`, done === n, `${done}/${n}`);
    check(`${gameId}: seed + actions replays exactly`, replayBad === 0, `${replayBad}/${replays} differ`);
    console.log(`${gameId}: ${done}/${n} games finished, ${Math.round(steps / Math.max(1, done))} actions per game, ${replays} replays checked`);
    return { errors, done };
  }
  function done() { console.log(fails ? `\n${gameId}: ${fails} of ${checks} checks FAILED` : `\n${gameId}: all ${checks} checks passed`); process.exit(fails ? 1 : 0); }
  return { E, B, check, throws, newGame, play, replay, sims, done };
};
