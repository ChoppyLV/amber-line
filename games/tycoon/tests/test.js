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
  // buildings: supply, even building, only on full unmortgaged groups
  let houses = 0, hotels = 0;
  for (const grp of Object.keys(D.GROUPS)) {
    const sqs = D.groupSquares(grp), lv = sqs.map(s => g.props[s].houses);
    lv.forEach(h => { if (h === 5) hotels++; else houses += h; });
    if (lv.some(h => h < 0 || h > 5)) return 'bad building level';
    if (Math.max(...lv) - Math.min(...lv) > 1) return 'uneven building in ' + grp;
    if (Math.max(...lv) > 0 && E.groupOwner(g, grp) === null) return 'buildings without a full group in ' + grp;
    if (Math.max(...lv) > 0 && sqs.some(s => g.props[s].mortgaged)) return 'buildings in a mortgaged group ' + grp;
  }
  if (D.PROPS.some(sq => SQ[sq].kind !== 'street' && g.props[sq].houses)) return 'buildings on a harbour/utility';
  if (houses + g.houses !== E.HOUSES || hotels + g.hotels !== E.HOTELS) return 'house supply ' + houses + '+' + g.houses + ', hotels ' + hotels + '+' + g.hotels;
  if (g.houses < 0 || g.hotels < 0) return 'negative supply';
  if (g.auction && g.auction.high !== null && g.auction.bid > g.players[g.auction.high].cash) return 'bid above cash';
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
const stats = { builds: 0, auctions: 0, debts: 0, bankrupt: 0, houseAuctions: 0 };
T.sims({ n: 300, sizes: [2, 3, 4, 5, 6], options: [{ rounds: 30 }, { rounds: 20 }, { rounds: 0 }, { rounds: 30, auctions: 'off' }, { rounds: 30, parking: 'pot', salary: 'double' }, { rounds: 20, cash: 1000 }, { rounds: 20, cash: 2000, parking: 'pot' }], invariant: (g, s) => {
  if (s === 1) { g._a = 0; g._d = 0; }
  if (g.auction && !g._a) { stats.auctions++; if (g.auction.kind === 'house') stats.houseAuctions++; }
  if (g.debts.length && !g._d) stats.debts++;
  const a = g.auction ? 1 : 0, d = g.debts.length; delete g._a; delete g._d;   // keep g clean for the replay check
  const bad = invariant(g, s); g._a = a; g._d = d; return bad;
}, onEnd: g => { delete g._a; delete g._d; stats.builds += D.PROPS.filter(sq => g.props[sq].houses).length; stats.bankrupt += g.out.length; return onEnd(g); }, maxSteps: 80000, replays: 20 });
console.log('  bot games:', JSON.stringify(stats));
check('bot games use buildings, auctions, debts and bankruptcies', stats.builds > 100 && stats.auctions > 100 && stats.debts > 20 && stats.bankrupt > 50, stats);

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
function otherTurn(g, id) {
  while (g.phase === 'play' && g.players[g.turn].id === id) {
    const who = E.actors(g)[0];
    E.act(g, who, g.auction ? { type: 'pass' } : g.debts.length ? { type: 'bankrupt' } : { type: g.step === 'buy' ? 'decline' : g.step === 'roll' ? 'roll' : 'end' });
  }
}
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
  check('bankrupt: with something to mortgage you get a debt first', g.debts.length === 1 && !g.players[0].bankrupt);
  E.act(g, 'p0', { type: 'bankrupt' });
  check('bankrupt to a player: cash and property go to the creditor', g.players[0].bankrupt && g.players[1].cash === 1600 && g.props[1].owner === 1 && g.turn === 1);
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
// ---------------- milestone 2: building, mortgages, auctions, debts ----------------
function setOwner(g, pi, sqs) { sqs.forEach(sq => own(g, sq, pi)); }
const BROWN = D.groupSquares('brown'), SKY = D.groupSquares('sky');
{ // building evenly, hotels, supply
  const g = game(); setOwner(g, 0, BROWN);
  check('build: needs the whole group', throws(() => { const h = game(); own(h, 1, 0); E.act(h, 'p0', { type: 'build', sq: 1 }); }));
  E.act(g, 'p0', { type: 'build', sq: 1 });
  check('build: one house costs the group price', g.props[1].houses === 1 && g.players[0].cash === 1450 && g.houses === 31);
  check('build: evenly — no second house before the other street has one', throws(() => E.act(g, 'p0', { type: 'build', sq: 1 })));
  E.act(g, 'p0', { type: 'build', sq: 3 });
  for (let k = 0; k < 3; k++) { E.act(g, 'p0', { type: 'build', sq: 1 }); E.act(g, 'p0', { type: 'build', sq: 3 }); }
  E.act(g, 'p0', { type: 'build', sq: 1 });
  check('hotel: after 4 houses; the 4 houses go back to the bank', g.props[1].houses === 5 && g.hotels === 11 && g.houses === 32 - 4);
  check('rent: hotel', E.rent(g, 1, 7) === SQ[1].rent[5]);
  check('sell: evenly from the top (not the lower street first)', throws(() => E.act(g, 'p0', { type: 'sell', sq: 3 })));
  const cash = g.players[0].cash; E.act(g, 'p0', { type: 'sell', sq: 1 });
  check('sell: half price, a hotel back to 4 houses', g.props[1].houses === 4 && g.players[0].cash === cash + 25 && g.hotels === 12 && g.houses === 24);
  E.act(g, 'p0', { type: 'sellGroup', group: 'brown' });
  check('sell group: every building at half price', g.props[1].houses === 0 && g.props[3].houses === 0 && g.houses === 32 && g.players[0].cash === cash + 25 + 8 * 25);
  const s = game(); setOwner(s, 0, BROWN); s.houses = 0;
  check('supply: no houses in the bank → no building', throws(() => E.act(s, 'p0', { type: 'build', sq: 1 })));
}
{ // mortgages
  const g = game(); setOwner(g, 0, BROWN);
  E.act(g, 'p0', { type: 'mortgage', sq: 1 });
  check('mortgage: half the price from the bank', g.props[1].mortgaged && g.players[0].cash === 1530);
  check('mortgage: no building in a group with a mortgage', throws(() => E.act(g, 'p0', { type: 'build', sq: 3 })));
  E.act(g, 'p0', { type: 'unmortgage', sq: 1 });
  check('unmortgage: mortgage + 10%', !g.props[1].mortgaged && g.players[0].cash === 1530 - 33);
  E.act(g, 'p0', { type: 'build', sq: 1 });
  check('mortgage: not while the group has buildings', throws(() => E.act(g, 'p0', { type: 'mortgage', sq: 3 })));
}
{ // auctions
  const g = game(3); rollIs(g, 2, 3); E.act(g, 'p0', { type: 'roll' });
  E.act(g, 'p0', { type: 'decline' });
  check('auction: declining starts one, the next player bids first', g.auction && g.auction.sq === 5 && E.actors(g).join() === 'p1');
  check('auction: at least the minimum bid', throws(() => E.act(g, 'p1', { type: 'bid', amount: 5 })));
  E.act(g, 'p1', { type: 'bid', amount: 50 });
  E.act(g, 'p2', { type: 'bid', amount: 60 });
  E.act(g, 'p0', { type: 'pass' });
  check('auction: not above your cash', throws(() => E.act(g, 'p1', { type: 'bid', amount: 99999 })));
  E.act(g, 'p1', { type: 'pass' });
  check('auction: the last bidder wins and pays', !g.auction && g.props[5].owner === 2 && g.players[2].cash === 1440);
  check('auction: then the turn goes on', E.actors(g).join() === 'p0' && g.step === 'done');
  const n = game(2); rollIs(n, 2, 3); E.act(n, 'p0', { type: 'roll' }); E.act(n, 'p0', { type: 'decline' });
  E.act(n, 'p1', { type: 'pass' }); E.act(n, 'p0', { type: 'pass' });
  check('auction: nobody bids → stays with the bank', !n.auction && n.props[5].owner === null);
  const o = game(2, { auctions: 'off' }); rollIs(o, 2, 3); E.act(o, 'p0', { type: 'roll' }); E.act(o, 'p0', { type: 'decline' });
  check('auction: option off → no auction', !o.auction);
}
{ // debts: raise money by selling/mortgaging, then pay; or go bankrupt and the property is auctioned
  const g = game(2); setOwner(g, 0, BROWN); g.players[0].cash = 20; own(g, 5, 1); rollIs(g, 2, 3);
  E.act(g, 'p0', { type: 'roll' });
  check('debt: short of cash with property → must raise it first', g.debts.length === 1 && E.actors(g).join() === 'p0');
  check('debt: no ending the turn meanwhile', throws(() => E.act(g, 'p0', { type: 'end' })));
  E.act(g, 'p0', { type: 'mortgage', sq: 1 });
  E.act(g, 'p0', { type: 'payDebt' });
  check('debt: mortgage then pay', !g.debts.length && g.players[0].cash === 20 + 30 - 25 && g.players[1].cash === 1525);
  const b = game(3); own(b, 1, 0); b.players[0].cash = 10; b.players[0].pos = 2; rollIs(b, 1, 1);   // income tax 200 to the bank
  E.act(b, 'p0', { type: 'roll' });
  E.act(b, 'p0', { type: 'bankrupt' });
  check('bankrupt to the bank: property is auctioned', b.players[0].bankrupt && b.auction && b.auction.sq === 1 && b.props[1].owner === null);
}
{ // housing shortage → a house is auctioned among those who could build
  const g = game(2); setOwner(g, 0, BROWN); setOwner(g, 1, SKY); g.houses = 1;
  E.act(g, 'p0', { type: 'build', sq: 1 });
  check('shortage: fewer houses than builders → auction', g.auction && g.auction.kind === 'house' && g.props[1].houses === 0);
  E.act(g, 'p1', { type: 'bid', amount: 60 }); E.act(g, 'p0', { type: 'pass' });
  check('shortage: the winner pays and places the house', g.houseRight === 1 && E.actors(g).join() === 'p1' && g.players[1].cash === 1440);
  E.act(g, 'p1', { type: 'build', sq: 6 });
  check('shortage: placed at no further cost', g.props[6].houses === 1 && g.houses === 0 && g.players[1].cash === 1440 && g.houseRight === null);
}
// ---------------- milestone 3: trading, bankruptcy to players ----------------
{
  const g = game(3); own(g, 1, 0); own(g, 3, 1); own(g, 6, 1); g.players[1].jailCards = ['fortune']; g.decks.fortune = g.decks.fortune.filter(x => D.CARDS.fortune[x].t !== 'jailfree');
  const offer = (from, a) => E.act(g, 'p' + from, Object.assign({ type: 'offerTrade' }, a));
  check('trade: not someone else\'s property', throws(() => offer(0, { to: 1, give: { props: [3] }, get: {} })));
  check('trade: not more cash than you have', throws(() => offer(0, { to: 1, give: { cash: 9999 }, get: { props: [3] } })));
  check('trade: not with yourself, not empty', throws(() => offer(0, { to: 0, give: { cash: 10 }, get: {} })) && throws(() => offer(0, { to: 1, give: {}, get: {} })));
  offer(0, { to: 1, give: { props: [1], cash: 100 }, get: { props: [3], jail: 1 } });
  check('trade: the receiver must answer first', E.actors(g).join() === 'p1' && throws(() => E.act(g, 'p0', { type: 'roll' })));
  E.act(g, 'p1', { type: 'counterTrade', give: { props: [3], jail: 1 }, get: { props: [1], cash: 150 } });
  check('trade: a counter-offer goes back to the proposer', g.trade.from === 1 && g.trade.to === 0 && E.actors(g).join() === 'p0');
  E.act(g, 'p0', { type: 'acceptTrade' });
  check('trade: accepted → property, cash and jail card change hands', g.props[1].owner === 1 && g.props[3].owner === 0 && g.players[0].cash === 1350 && g.players[1].cash === 1650 && g.players[0].jailCards.length === 1 && !g.trade);
  offer(0, { to: 1, give: { cash: 10 }, get: { props: [6] } });
  E.act(g, 'p1', { type: 'declineTrade' });
  check('trade: declined → nothing changes', g.props[6].owner === 1 && g.players[0].cash === 1350 && !g.trade);
  const h = game(2); own(h, 1, 0); own(h, 3, 0, { houses: 1 }); h.props[1].houses = 1; own(h, 5, 1);
  check('trade: no trading streets of a group with buildings', throws(() => E.act(h, 'p0', { type: 'offerTrade', to: 1, give: { props: [1] }, get: { props: [5] } })));
  const m = game(2); own(m, 5, 0, { mortgaged: true });
  E.act(m, 'p0', { type: 'offerTrade', to: 1, give: { props: [5] }, get: { cash: 50 } }); E.act(m, 'p1', { type: 'acceptTrade' });
  check('trade: a mortgaged property costs the receiver 10% of the mortgage', m.props[5].owner === 1 && m.props[5].mortgaged && m.players[1].cash === 1500 - 50 - 10);
}
{ // bankruptcy to a player: everything goes over, mortgaged with the 10% fee
  const g = game(3); own(g, 1, 0, { mortgaged: true }); own(g, 5, 0); g.players[0].jailCards = ['townhall']; g.decks.townhall = g.decks.townhall.filter(x => D.CARDS.townhall[x].t !== 'jailfree');
  g.players[0].cash = 10; own(g, 39, 1, { houses: 5 }); own(g, 37, 1); g.players[0].pos = 35; rollIs(g, 2, 2);
  E.act(g, 'p0', { type: 'roll' });
  E.act(g, 'p0', { type: 'bankrupt' });
  check('bankrupt to a player: property (mortgaged too) and jail cards go over, 10% fee paid', g.props[1].owner === 1 && g.props[1].mortgaged && g.props[5].owner === 1 && g.players[1].jailCards.length === 1 && g.players[1].cash === 1500 + 10 - 3, g.players[1].cash);
}
{ // bots and trades
  const B = T.B;
  const g = game(2); g.players.forEach(p => p.bot = true); own(g, 1, 0); own(g, 3, 1);
  E.act(g, 'p0', { type: 'offerTrade', to: 1, give: { cash: 10 }, get: { props: [3] } });
  check('bot: never hands over a set-completing street for almost nothing', B.next(g, 'p1').type === 'declineTrade');
  E.act(g, 'p1', { type: 'declineTrade' });
  E.act(g, 'p0', { type: 'offerTrade', to: 1, give: { cash: 500 }, get: { props: [3] } });
  check('bot: accepts a generous offer', B.next(g, 'p1').type === 'acceptTrade');
  const p = game(2); own(p, 1, 0); own(p, 3, 1); p.step = 'done'; p.players[0].cash = 1500; B.CFG.alwaysTrade = true;
  const a = B.next(p, 'p0');
  check('bot: proposes a trade to complete a set', a.type === 'offerTrade' && a.get.props.includes(3) && a.give.cash > 60, a);
}
{ // the last roll (shown in the board centre): roller, doubles in a row, third doubles → jail
  const g = game(); rollIs(g, 3, 3); E.act(g, 'p0', { type: 'roll' });
  check('last roll: dice, roller and doubles count', g.lastRoll.pi === 0 && g.lastRoll.dice.join() === '3,3' && g.lastRoll.doubles === 1 && !g.lastRoll.jail && E.view(g, 'p1').lastRoll.n === 1);
  const j = game(); j.doubles = 2; rollIs(j, 5, 5); E.act(j, 'p0', { type: 'roll' });
  check('last roll: third doubles marked as jail', j.lastRoll.jail && j.lastRoll.doubles === 3 && j.players[0].inJail);
}
// ---------------- milestone 4: lobby options ----------------
{
  const g = game(2, { cash: 1000 });
  check('option: starting cash', g.players.every(p => p.cash === 1000) && g.bank === E.BANK - 2000);
  const j = game(2, { parking: 'pot' }); j.players[0].pos = 1; rollIs(j, 1, 2);
  E.act(j, 'p0', { type: 'roll' });
  check('jackpot: taxes go to the pot', j.pot === 200 && j.bank === E.BANK - 3000);
  E.act(j, 'p0', { type: 'end' }); j.players[1].pos = 15; rollIs(j, 2, 3);
  E.act(j, 'p1', { type: 'roll' });
  check('jackpot: Free parking collects the pot', j.pot === 0 && j.players[1].cash === 1700 && j.stats.pot === 200);
  const n = game(2); n.players[0].pos = 1; rollIs(n, 1, 2); E.act(n, 'p0', { type: 'roll' });
  check('jackpot off: taxes to the bank', n.pot === 0);
  const d = game(2, { salary: 'double' }); d.players[0].pos = 35; rollIs(d, 2, 3);
  E.act(d, 'p0', { type: 'roll' });
  check('double salary: landing exactly on Start pays 400', d.players[0].pos === 0 && d.players[0].cash === 1900);
  const s = game(2, { salary: 'double' }); s.players[0].pos = 35; rollIs(s, 3, 4); E.act(s, 'p0', { type: 'roll' });
  check('double salary: passing Start still pays 200', s.players[0].cash >= 1700 - 200 && s.players[0].cash <= 1700 + 200 && s.players[0].pos === 2);
  const tl = game(2, { time: 60 });
  check('time limit: only the host ends it, only in a timed game', throws(() => E.act(tl, 'p1', { type: 'timeUp' })) && throws(() => E.act(game(2), 'p0', { type: 'timeUp' })));
  E.act(tl, 'p0', { type: 'timeUp' });
  check('time limit: the turn in progress is finished first', tl.phase === 'play' && tl.timeUp);
  rollIs(tl, 1, 2); E.act(tl, 'p0', { type: 'roll' }); otherTurn(tl, 'p0');
  check('time limit: then the richest wins', tl.phase === 'over' && tl.results.length === 2);
  const st = game(2); own(st, 1, 0); own(st, 3, 1); E.act(st, 'p0', { type: 'offerTrade', to: 1, give: { cash: 400 }, get: { props: [3] } }); E.act(st, 'p1', { type: 'acceptTrade' });
  check('stats: trades and completed sets are counted', st.stats.trades === 1 && st.stats.tradeCash === 400 && st.stats.sets.brown === 1);
}
T.done();
