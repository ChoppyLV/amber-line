// Durak: bot games with invariants + unit tests for the tricky rules (beating, limits, take, transfers, refill, end).
'use strict';
const T = require('../../../shared/testkit.js')('durak');
const { E, check, throws } = T;
const K = require('../../../shared/cards.js');

// ---------------- invariants ----------------
function invariant(g) {
  const all = g.talon.concat(g.discard, ...g.players.map(p => p.hand), ...g.table.map(t => [t.a].concat(t.d ? [t.d] : [])));
  if (all.length !== 36) return 'card count ' + all.length;
  if (new Set(all).size !== 36) return 'duplicate cards';
  if (g.table.length > 6) return 'more than 6 attack cards';
  for (const t of g.table) if (t.d && !E.beats(g, t.d, t.a)) return `${t.d} does not beat ${t.a}`;
  if (g.phase === 'play' && !g.taking && g.table.filter(t => !t.d).length > g.players[g.defender].hand.length) return 'more unbeaten cards than the defender holds';
  for (const id of g.out) if (g.players.find(p => p.id === id).hand.length) return 'a player who is out still has cards';
  return null;
}
function onEnd(g) {
  const holding = g.players.filter(p => p.hand.length);
  if (holding.length > 1) return 'more than one player still holds cards';
  if (g.durak && (holding.length !== 1 || holding[0].id !== g.durak)) return 'the durak is not the last player holding cards';
  if (g.talon.length) return 'game ended with cards in the talon';
  if (g.results.length !== (g.durak ? g.out.length + 1 : g.out.length)) return 'results do not list everyone';
  return null;
}
T.sims({ n: 360, sizes: [2, 3, 4, 5, 6], options: [{ variant: 'podkidnoy' }, { variant: 'perevodnoy' }], invariant, onEnd });

// ---------------- unit tests ----------------
// a started game with set hands: trump suit H, empty talon unless given
function table(n, hands, opts) {
  const g = E.newGame(opts && opts.options);
  for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true);
  E.start(g, 7);
  const used = new Set([].concat(...hands, opts && opts.talon || []));
  g.trump = (opts && opts.trump) || '6H';
  g.players.forEach((p, i) => p.hand = hands[i].slice());
  g.talon = (opts && opts.talon) || [];
  g.discard = K.deck(36).filter(c => !used.has(c) && !g.talon.includes(c));
  g.attacker = 0; g.defender = 1; g.table = []; g.taking = false; g.passed = {}; g.out = [];
  return g;
}
{ // beating
  const g = table(2, [[], []]);
  check('beat: higher same suit', E.beats(g, 'KS', 'TS') && !E.beats(g, '9S', 'TS'));
  check('beat: trump beats a plain card', E.beats(g, '6H', 'AS'));
  check('beat: a plain card never beats a trump', !E.beats(g, 'AS', '6H'));
  check('beat: higher trump beats lower trump', E.beats(g, '8H', '7H') && !E.beats(g, '7H', '8H'));
  check('beat: other plain suit never beats', !E.beats(g, 'AD', '6S'));
}
{ // first attacker = lowest trump
  let ok = true;
  for (let s = 0; s < 40; s++) { const g = E.newGame(); for (let i = 0; i < 4; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'x', true); E.start(g, s);
    const ts = g.trump[1]; let low = 99, who = -1; g.players.forEach((p, i) => p.hand.forEach(c => { if (c[1] === ts && K.value(c) < low) { low = K.value(c); who = i; } }));
    if (who >= 0 && g.attacker !== who) ok = false; if (g.trump !== g.talon[0]) ok = false; }
  check('start: lowest trump attacks first; trump is the bottom card', ok);
}
{ // attack + throw-in limits
  const g = table(3, [['7S', '7D', '9C', 'TS'], ['8S', 'KS'], ['7C', '9S', 'QD']]);
  check('attack: one rank only', throws(() => E.act(g, 'p0', { type: 'attack', cards: ['7S', '9C'] })));
  check('attack: no more cards than the defender holds', throws(() => E.act(g, 'p0', { type: 'attack', cards: ['7S', '7D', '7C'] })));
  check('attack: only the main attacker', throws(() => E.act(g, 'p2', { type: 'attack', cards: ['9S'] })));
  E.act(g, 'p0', { type: 'attack', cards: ['7S'] });
  check('throw: only ranks on the table', throws(() => E.act(g, 'p2', { type: 'throw', cards: ['9S'] })));
  check('throw: the defender cannot throw in', throws(() => E.act(g, 'p1', { type: 'throw', cards: ['8S'] })));
  E.act(g, 'p2', { type: 'throw', cards: ['7C'] });
  check('throw: unbeaten never more than the defender holds', throws(() => E.act(g, 'p0', { type: 'throw', cards: ['7D'] })));
  E.act(g, 'p1', { type: 'beat', attack: 0, card: '8S' });
  check('beat: a spade cannot beat a club', throws(() => E.act(g, 'p1', { type: 'beat', attack: 1, card: 'KS' })));
}
{ // take: others may still throw in, then the defender takes everything and is skipped
  const g = table(3, [['7S', '7D', 'AC', 'AD'], ['8C', 'KD', '9D', 'TD'], ['7C', 'QC', 'JD', 'JC']], { talon: ['6C', '6D', '6S'] });
  E.act(g, 'p0', { type: 'attack', cards: ['7S'] });
  E.act(g, 'p1', { type: 'take' });
  check('take: attackers act now', E.actors(g).join() === 'p0,p2');
  E.act(g, 'p2', { type: 'throw', cards: ['7C'] });
  E.act(g, 'p0', { type: 'pass' });
  check('take: not over while someone has not passed', g.table.length === 2);
  E.act(g, 'p2', { type: 'pass' });
  check('take: defender took all', g.players[1].hand.length === 6 && g.players[1].hand.includes('7S') && g.players[1].hand.includes('7C'));
  check('take: refill (attacker first; the 3 talon cards go to the attacker)', g.players[0].hand.length === 6 && g.talon.length === 0 && g.players[2].hand.length === 3, g.players.map(p => p.hand.length));
  check('take: the defender is skipped, next attacks', g.attacker === 2 && g.defender === 0, [g.attacker, g.defender]);
}
{ // successful defence: discard, the defender attacks next
  const g = table(3, [['7S', 'AC'], ['8S', 'KD'], ['QC', 'JD']], { talon: ['6C', '6D', '6S', '9S', '9C', '9D', '9H', 'TH'] });
  E.act(g, 'p0', { type: 'attack', cards: ['7S'] });
  E.act(g, 'p1', { type: 'beat', attack: 0, card: '8S' });
  check('defence: attackers may still throw in or pass', E.actors(g).join() === 'p0,p2');
  E.act(g, 'p0', { type: 'pass' }); E.act(g, 'p2', { type: 'pass' });
  check('defence: cards discarded', g.table.length === 0 && g.discard.includes('7S') && g.discard.includes('8S'));
  check('defence: the defender attacks next', g.attacker === 1 && g.defender === 2);
  check('refill: up to 6, attacker first, defender last (talon runs out)', g.players[0].hand.length === 6 && g.players[2].hand.length === 5 && g.players[1].hand.length === 1, g.players.map(p => p.hand.length));
}
{ // transfers (perevodnoy)
  const g0 = table(3, [['7S', 'AC'], ['7D', 'KD'], ['QC', 'JD', '9S']]);
  E.act(g0, 'p0', { type: 'attack', cards: ['7S'] });
  check('transfer: off in podkidnoy', throws(() => E.act(g0, 'p1', { type: 'transfer', card: '7D' })));
  const P = { options: { variant: 'perevodnoy' } };
  const g = table(3, [['7S', 'AC', 'KC', 'QS'], ['7D', 'KD', '7H'], ['QC', 'JD', '9S', '7C']], P);
  E.act(g, 'p0', { type: 'attack', cards: ['7S'] });
  check('transfer: same rank only', throws(() => E.act(g, 'p1', { type: 'transfer', card: 'KD' })));
  E.act(g, 'p1', { type: 'transfer', card: '7D' });
  check('transfer: next player defends, transferrer attacks', g.defender === 2 && g.attacker === 1 && g.table.length === 2);
  E.act(g, 'p2', { type: 'transfer', card: '7C' });
  check('transfer: chain (back round the table)', g.defender === 0 && g.attacker === 2 && g.table.length === 3);
  check('transfer: same rank needed to pass it on again', throws(() => E.act(g, 'p0', { type: 'transfer', card: 'AC' })));
  const h = table(2, [['8S', 'AC', 'KC'], ['8D', 'KD']], P);
  E.act(h, 'p0', { type: 'attack', cards: ['8S'] });
  E.act(h, 'p1', { type: 'transfer', card: '8D' });
  check('transfer: heads-up, back to the attacker', h.defender === 0 && h.attacker === 1);
  const k = table(3, [['7S', '8S', 'AC'], ['7D', '9S', 'KD'], ['QC', 'JD', '9C', 'TC']], P);
  E.act(k, 'p0', { type: 'attack', cards: ['7S'] });
  E.act(k, 'p1', { type: 'beat', attack: 0, card: '9S' });
  check('transfer: not after beating a card', throws(() => E.act(k, 'p1', { type: 'transfer', card: '7D' })));
  const m = table(3, [['7S', 'AC'], ['7D', 'KD'], ['QC']], P);
  E.act(m, 'p0', { type: 'attack', cards: ['7S'] });
  check('transfer: refused when the next player has too few cards', throws(() => E.act(m, 'p1', { type: 'transfer', card: '7D' })));
}
{ // end of game: out of cards with an empty talon = safe; last one holding cards is the durak
  const g = table(3, [['7S'], ['8S', 'AD'], ['QC', 'KC']]);
  E.act(g, 'p0', { type: 'attack', cards: ['7S'] });
  E.act(g, 'p1', { type: 'beat', attack: 0, card: '8S' });
  E.act(g, 'p0', { type: 'pass' }); E.act(g, 'p2', { type: 'pass' });
  check('end: empty hand + empty talon = out', g.out.includes('p0') && g.phase === 'play');
  check('end: next bout skips the player who is out', g.attacker === 1 && g.defender === 2);
  E.act(g, 'p1', { type: 'attack', cards: ['AD'] });
  E.act(g, 'p2', { type: 'take' });
  check('end: p1 out, p2 is the durak', g.phase === 'over' && g.durak === 'p2' && g.results[g.results.length - 1].id === 'p2' && g.results[0].id === 'p0');
}
{ // hidden hands
  const g = T.newGame(3);
  const v = E.view(g, 'p1');
  check('view: others\' hands hidden, counts shown', v.players[0].hand === null && v.players[0].count === 6 && v.players[1].hand.length === 6);
  check('view: talon order hidden', typeof v.talon === 'number' && !JSON.stringify(v).includes(JSON.stringify(g.talon.slice(-3))));
}
T.done();
