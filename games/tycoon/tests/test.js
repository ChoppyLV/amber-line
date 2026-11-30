// Baltic Tycoon: bot games with invariants + unit tests (rent cases, jail, cards, taxes, bankruptcy, the end).
'use strict';
const T = require('../../../shared/testkit.js')('tycoon');
const { E, check, throws } = T;
const D = E.D, SQ = D.SQUARES;

// ---------------- invariants ----------------
function invariant(g) {
  const total = g.bank + g.pot + g.players.reduce((s, p) => s + p.cash, 0);
  if (total !== E.BANK) return 'money not conserved: ' + total;
  if (g.players.some(p => p.cash < 0)) return 'negative cash';
  for (const sq of D.PROPS) {
    const pr = g.props[sq];
    if (!pr) return 'property missing ' + sq;
    if (pr.owner !== null && (pr.owner < 0 || pr.owner >= g.players.length || g.players[pr.owner].bankrupt)) return 'bad owner of ' + SQ[sq].name;
  }
  if (Object.keys(g.props).length !== D.PROPS.length) return 'extra properties';
  if (g.players.some(p => p.pos < 0 || p.pos > 39)) return 'off the board';
  const cards = d => g.decks[d].length + g.players.reduce((s, p) => s + p.jailCards.filter(x => x === d).length, 0);
  if (cards('fortune') !== 16 || cards('townhall') !== 16) return 'cards lost';
  return null;
}
function onEnd(g) {
  const limit = g.options.rounds || 200;
  if (g.players.filter(p => !p.bankrupt).length > 1 && g.round <= limit) return 'ended early';
  if (g.round > limit + 1) return 'ran past the round limit';
  return null;
}
T.sims({ n: 300, sizes: [2, 3, 4, 5, 6], options: [{ rounds: 30 }, { rounds: 20 }, { rounds: 0 }], invariant, onEnd, maxSteps: 60000, replays: 20 });

// ---------------- unit tests ----------------
function game(n, opts) { const g = E.newGame(opts); for (let i = 0; i < (n || 2); i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 7); g.turn = 0; g.first = 0; return g; }
const own = (g, sq, pi, extra) => Object.assign(g.props[sq], { owner: pi }, extra || {});
{ // rent cases
  const g = game();
  own(g, 1, 1);
  check('rent: base street rent', E.rent(g, 1, 7) === 3);
  own(g, 3, 1);
  check('rent: a full colour group doubles the base rent', E.rent(g, 1, 7) === 6 && E.rent(g, 3, 7) === 10);
  own(g, 3, 1, { houses: 2 });
  check('rent: houses use the table', E.rent(g, 3, 7) === 65);
  own(g, 1, 1, { mortgaged: true });
  check('rent: mortgaged = no rent', E.rent(g, 1, 7) === 0);
  own(g, 5, 1);
  check('rent: one harbour 25', E.rent(g, 5, 7) === 25);
  own(g, 15, 1); own(g, 25, 1);
  check('rent: three harbours 100, four 200; card doubles it', E.rent(g, 5, 7) === 100 && (own(g, 35, 1), E.rent(g, 5, 7) === 200) && E.rent(g, 5, 7, 'double') === 400);
  own(g, 12, 1);
  check('rent: one utility 4 × dice', E.rent(g, 12, 9) === 36);
  own(g, 28, 1);
  check('rent: both utilities 10 × dice; card forces 10 ×', E.rent(g, 12, 9) === 90);
  const h = game(); own(h, 12, 1);
  check('rent: card utility = 10 × dice even with one', E.rent(h, 12, 5, 'ten') === 50);
}
// force the dice: rng states are part of g, so set them by searching a seed that rolls what we need
const C = require('../../../shared/core.js');
function rollIs(g, a, b) { const save = g.rng; for (let s = 0; s < 200000; s++) { const t = { rng: (save + s * 2654435761) >>> 0 }; if (1 + C.randInt(t, 6) === a && 1 + C.randInt(t, 6) === b) { g.rng = (save + s * 2654435761) >>> 0; return; } } throw new Error('no seed'); }
// play out another player's whole turn (declining every purchase)
function otherTurn(g, id) { while (g.phase === 'play' && g.players[g.turn].id === id) E.act(g, id, { type: g.step === 'buy' ? 'decline' : g.step === 'roll' ? 'roll' : 'end' }); }
{ // movement, Start salary, buying
  const g = game(); g.players[0].pos = 35;
  rollIs(g, 3, 4); E.act(g, 'p0', { type: 'roll' });
  check('move: passing Start pays 200', g.players[0].pos === 2 && g.players[0].cash >= 1700 - 200 && g.players[0].cash <= 1700 + 200);
  const b = game(); rollIs(b, 2, 3); E.act(b, 'p0', { type: 'roll' });
  check('buy: landing on an unowned property offers it', b.step === 'buy' && b.buySq === 5);
  E.act(b, 'p0', { type: 'buy' });
  check('buy: pays the price and owns it', b.players[0].cash === 1300 && b.props[5].owner === 0 && b.step === 'done');
  check('turn: end passes the turn', (E.act(b, 'p0', { type: 'end' }), b.turn === 1));
  const r = game(); own(r, 5, 1); rollIs(r, 2, 3); E.act(r, 'p0', { type: 'roll' });
  check('rent: paid to the owner', r.players[0].cash === 1475 && r.players[1].cash === 1525);
  const d = game(); rollIs(d, 3, 3); E.act(d, 'p0', { type: 'roll' });
  E.act(d, 'p0', { type: 'decline' });
  check('doubles: roll again', d.step === 'roll' && d.turn === 0);
}
{ // jail
  const g = game(); g.players[0].pos = 26; rollIs(g, 1, 3); E.act(g, 'p0', { type: 'roll' });
  check('jail: the go-to-jail square', g.players[0].inJail && g.players[0].pos === 10 && g.step === 'done');
  const t = game(); t.doubles = 2; rollIs(t, 4, 4); E.act(t, 'p0', { type: 'roll' });
  check('jail: three doubles in a row', t.players[0].inJail && t.players[0].pos === 10);
  const j = game(); j.players[0].inJail = true; j.players[0].pos = 10;
  rollIs(j, 1, 2); E.act(j, 'p0', { type: 'roll' });
  check('jail: no doubles → stay', j.players[0].inJail && j.players[0].jailTries === 1 && j.step === 'done');
  E.act(j, 'p0', { type: 'end' }); otherTurn(j, 'p1');
  rollIs(j, 3, 3); E.act(j, 'p0', { type: 'roll' });
  check('jail: doubles → out and move', !j.players[0].inJail && j.players[0].pos === 16);
  const p = game(); p.players[0].inJail = true; p.players[0].pos = 10;
  E.act(p, 'p0', { type: 'payJail' });
  check('jail: pay 50 to leave, then roll', !p.players[0].inJail && p.players[0].cash === 1450 && p.step === 'roll');
  const k = game(); k.players[0].inJail = true; k.players[0].pos = 10; k.players[0].jailTries = 2;
  rollIs(k, 1, 2); E.act(k, 'p0', { type: 'roll' });
  check('jail: third failed try → pay 50 and move', !k.players[0].inJail && k.players[0].pos === 13 && k.players[0].cash <= 1450);
  const c = game(); c.players[0].inJail = true; c.players[0].pos = 10; c.players[0].jailCards = ['fortune']; c.decks.fortune = c.decks.fortune.filter(x => D.CARDS.fortune[x].t !== 'jailfree');
  E.act(c, 'p0', { type: 'useCard' });
  check('jail: the card frees you and goes back to its deck', !c.players[0].inJail && c.players[0].jailCards.length === 0 && c.decks.fortune.length === 16);
}
{ // cards and taxes
  const g = game(); g.players[0].pos = 1; rollIs(g, 1, 2);
  E.act(g, 'p0', { type: 'roll' });
  check('tax: income tax to the bank', g.players[0].cash === 1300 && g.bank === E.BANK - 3000 + 200);
  const c = game(); c.decks.fortune = [D.CARDS.fortune.findIndex(x => x.t === 'nearest' && x.kind === 'harbour')].concat(c.decks.fortune.filter(x => !(D.CARDS.fortune[x].t === 'nearest' && D.CARDS.fortune[x].kind === 'harbour')).slice(0, 15));
  own(c, 15, 1); c.players[0].pos = 3; rollIs(c, 1, 3);
  E.act(c, 'p0', { type: 'roll' });
  check('card: nearest harbour, owned → double rent', c.players[0].pos === 15 && c.players[1].cash === 1550, [c.players[0].pos, c.players[1].cash]);
  const e = game(3); e.decks.townhall = [D.CARDS.townhall.findIndex(x => x.t === 'each')].concat(e.decks.townhall.filter(x => D.CARDS.townhall[x].t !== 'each'));
  e.players[0].pos = 0; rollIs(e, 1, 1);
  E.act(e, 'p0', { type: 'roll' });
  check('card: collect 10 from every player', e.players[0].cash === 1520 && e.players[1].cash === 1490 && e.players[2].cash === 1490);
}
{ // bankruptcy to the bank / to a player
  const g = game(3); own(g, 39, 1, { houses: 5 }); own(g, 1, 0); g.players[0].cash = 100; g.players[0].pos = 35; rollIs(g, 1, 3);
  E.act(g, 'p0', { type: 'roll' });
  check('bankrupt: cash to the creditor, property back to the bank', g.players[0].bankrupt && g.players[1].cash === 1600 && g.props[1].owner === null && g.turn === 1);
  const t = game(2); t.players[0].cash = 50; t.players[0].pos = 2; rollIs(t, 1, 1);
  E.act(t, 'p0', { type: 'roll' });
  check('bankrupt: the last player standing wins', t.phase === 'over' && t.winner === 'p1');
}
{ // round limit
  const g = game(2, { rounds: 20 }); g.round = 20; g.turn = 1;
  g.step = 'done'; E.act(g, 'p1', { type: 'end' });
  check('end: after the round limit the richest wins', g.phase === 'over' && g.results.length === 2);
  check('act: only on your turn', throws(() => E.act(game(), 'p1', { type: 'roll' })));
}
T.done();
