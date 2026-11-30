// Durak bot: attack low, beat with the cheapest card that works, take when defending would cost too much,
// pass the attack on cheaply (perevodnoy), throw in spare low cards. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  // how much a card is worth keeping: trumps count far more, and more so while the talon still has cards
  const cost = (g, c) => K.value(c) + (c[1] === g.trump[1] ? 20 : 0);
  const byCost = g => (a, b) => cost(g, a) - cost(g, b);
  function next(g, pid) {
    const who = E.actors(g); if (!who.includes(pid)) return null;
    const i = g.players.findIndex(p => p.id === pid), p = g.players[i], hand = p.hand.slice().sort(byCost(g));
    // lead: the cheapest card, with its partners of the same rank if they are cheap too
    if (!g.table.length) {
      const c = hand[0], same = hand.filter(x => x[0] === c[0] && x[1] !== g.trump[1]);
      let cards = same.length > 1 && same.includes(c) ? same : [c];
      while (cards.length > 1 && !E.canAdd(g, cards.length)) cards = cards.slice(0, -1);
      return { type: 'attack', cards };
    }
    if (g.players[g.defender].id === pid) {
      const open = g.table.map((t, k) => ({ t, k })).filter(x => !x.t.d);
      // pass it on (perevodnoy) with a cheap card of the same rank
      if (g.options.variant === 'perevodnoy' && !g.table.some(t => t.d)) {
        const r = g.table[0].a[0], c = hand.find(x => x[0] === r && x[1] !== g.trump[1]);
        const ni = (() => { const n = g.players.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!g.out.includes(g.players[j].id)) return j; } return i; })();
        if (c && g.table.every(t => t.a[0] === r) && g.players[ni].hand.length >= g.table.length + 1 && g.table.length < 6) return { type: 'transfer', card: c };
      }
      // plan: cheapest distinct beating card for each open card; take if impossible or too expensive
      const used = new Set(); let spend = 0;
      const plan = open.map(x => { const c = hand.find(h => !used.has(h) && E.beats(g, h, x.t.a)); if (c) { used.add(c); spend += cost(g, c); } return c ? { k: x.k, c } : null; });
      const tooDear = g.talon.length > 6 ? spend > 14 + 8 * open.length : false;
      if (plan.some(x => !x) || (tooDear && Math.random() < 0.7)) return { type: 'take' };
      return { type: 'beat', attack: plan[0].k, card: plan[0].c };
    }
    // throw in a cheap card of a rank on the table (not trumps while the talon lasts), else done
    const ranks = E.tableRanks(g);
    const c = hand.find(x => ranks.has(x[0]) && (x[1] !== g.trump[1] || !g.talon.length) && K.value(x) <= (g.taking ? 14 : 11));
    if (c && E.canAdd(g, 1) && Math.random() < 0.85) return { type: 'throw', cards: [c] };
    return { type: 'pass' };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
