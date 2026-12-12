// Texas Hold'em bot: estimates its equity by dealing random hands to the opponents still in and running out
// the board (Monte Carlo), compares it to the pot odds, raises strong hands, bluffs now and then.
// Never looks at other players' cards. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const CFG = { samples: 80 };   // the tests use fewer, for speed
  function equity(mine, board, opponents) {
    const used = new Set(mine.concat(board)), rest = K.deck(52).filter(c => !used.has(c));
    let score = 0;
    for (let s = 0; s < CFG.samples; s++) {
      const d = rest.slice();
      const draw = () => d.splice(Math.floor(Math.random() * d.length), 1)[0];
      const opp = []; for (let o = 0; o < opponents; o++) opp.push([draw(), draw()]);
      const b = board.slice(); while (b.length < 5) b.push(draw());
      const me = E.evaluate(mine.concat(b)).rank;
      let best = 1;   // 1 = winning, 0.5 = tie so far
      for (const h of opp) { const c = E.compare(me, E.evaluate(h.concat(b)).rank); if (c < 0) { best = 0; break; } if (c === 0) best = 0.5; }
      score += best;
    }
    return score / CFG.samples;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    if (g.street === 'end') return { type: 'deal' };
    const v = E.view(g, pid), y = v.you, p = g.players.find(q => q.id === pid);
    const opps = g.players.filter(q => q !== p && !q.folded).length;
    const eq = equity(p.cards, g.board, Math.min(opps, 4));
    const fair = 1 / (opps + 1), strength = eq / fair;
    const pot = v.pot, toCall = y.toCall, odds = toCall / (pot + toCall);
    const raiseTo = mult => {
      let to = g.bet + Math.max(g.minRaise, Math.round(pot * mult));
      to = Math.max(y.minTo, Math.min(y.maxTo, to));
      if (to > y.maxTo * 0.6) to = y.maxTo;   // most of the stack anyway: shove
      return to;
    };
    const r = Math.random();
    if (y.canRaise && (strength > 1.9 || (strength > 1.4 && r < 0.35) || (toCall === 0 && r < 0.07))) {
      const to = raiseTo(0.5 + Math.random() * 0.5);
      return to >= y.maxTo ? { type: 'allin' } : { type: 'raise', to };
    }
    if (toCall === 0) return { type: 'check' };
    if (eq >= odds * (0.9 + Math.random() * 0.4) || (toCall <= g.bb && strength > 0.8)) return { type: 'call' };
    return { type: 'fold' };
  }
  return { next, equity, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
