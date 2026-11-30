// Baltic Tycoon (2–6 players): a property-trading game in the genre of the public-domain "Landlord's Game".
// Pure, host-authoritative engine on shared/core.js + src/data.js. Nothing is secret except the card decks' order.
//
// Each turn: roll two dice and move. Passing Start pays the salary. Landing on an unowned street / harbour / utility:
// buy it at its price, or it is auctioned to everyone (turn-based bidding; pass = out). Landing on someone else's:
// pay rent (streets: base, doubled for a full colour group, or the house/hotel rent; harbours 25/50/100/200 for 1–4
// owned; utilities 4× or 10× the dice; nothing while mortgaged). Taxes go to the bank. Fortune and Town Hall cards.
// Doubles: roll again; three doubles in a row, the Go-to-jail square or a card → jail. In jail: pay 50, use a card,
// or try for doubles (3 tries, then pay 50).
// Building: with a full colour group and nothing in it mortgaged, build evenly (a square may only get a house if
// no square of its group has fewer), up to 4 houses, then a hotel (the 4 houses go back to the bank). The bank has
// 32 houses and 12 hotels; when fewer houses are left than players who could build, a house is auctioned.
// Sell buildings back at half price (evenly), mortgage for half the price (no buildings in the group), unmortgage
// for the mortgage + 10%.
// Trading: on your turn (or while raising money) offer any player properties, cash and get-out-of-jail cards in both
// directions; they accept, decline or counter. Streets of a group with buildings can't be traded (sell first).
// Whoever receives a mortgaged property pays the bank 10% of its mortgage at once.
// A player who can't pay may first sell, mortgage and trade; if that isn't enough they go bankrupt: owing a player,
// everything (cash, property — mortgaged too, with the 10% rule — and jail cards) goes to that player; owing the bank,
// the property is auctioned. The game ends when one player is left, after the
// round limit, or when the host's time limit runs out (the host page sends `timeUp`) — then the highest net worth wins.
// Lobby options (house rules): starting cash; free-parking jackpot (taxes and fees go to the pot, landing on Free
// parking collects it); auctions on/off; double salary for landing exactly on Start; game length.
// Money is conserved: the bank holds a fixed stock; every payment moves cash between bank, players and the pot.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const D = typeof TycoonBoard !== 'undefined' ? TycoonBoard : require('./data.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 6, BANK = 100000, JAIL = 10, JAIL_FEE = 50, SAFETY_ROUNDS = 200, HOUSES = 32, HOTELS = 12, MIN_BID = 10;
  const OPTIONS = [
    { key: 'rounds', label: 'Game length', values: [[30, '30 rounds', 'After 30 rounds the highest net worth wins'], [50, '50 rounds', 'A longer game'], [20, '20 rounds', 'A short game'], [0, 'Last player standing', 'Play until one player is left']], def: 30 },
    { key: 'time', label: 'Time limit', values: [[0, 'None', 'No time limit'], [60, '60 minutes', 'When time is up, the turn in progress is finished and the richest wins'], [90, '90 minutes', ''], [120, '2 hours', '']], def: 0 },
    { key: 'cash', label: 'Starting cash', values: [[1500, '1500', 'The usual amount'], [1000, '1000', 'Tighter money, faster bankruptcies'], [2000, '2000', 'More money, more building']], def: 1500 },
    { key: 'auctions', label: 'Auctions', values: [['on', 'On', 'Property nobody buys is auctioned to everyone'], ['off', 'Off', 'Property nobody buys stays with the bank']], def: 'on' },
    { key: 'parking', label: 'Free parking', values: [['off', 'Nothing', 'Free parking is just a rest'], ['pot', 'Jackpot', 'Taxes and fees go to the middle; land on Free parking to collect them']], def: 'off' },
    { key: 'salary', label: 'Start salary', values: [['single', '200', '200 every time you pass or land on Start'], ['double', '400 on landing', '400 if you land exactly on Start, 200 when you pass']], def: 'single' },
  ];
  const SQ = D.SQUARES;

  const newGame = options => C.base(OPTIONS, options, {
    props: {}, bank: BANK, pot: 0, houses: HOUSES, hotels: HOTELS, turn: 0, step: 'roll', dice: [0, 0], doubles: 0, round: 1, decks: {}, card: null,
    buySq: -1, out: [], lastMove: null, events: [], debts: [], auction: null, auctionQueue: [], houseRight: null, trade: null, offers: 0, timeUp: false,
    stats: { rent: 0, tax: 0, salary: 0, cardsIn: 0, cardsOut: 0, jail: 0, buildings: 0, auctions: 0, buys: 0, tradeCash: 0, trades: 0, pot: 0, sets: {} },
  });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ cash: 0, pos: 0, inJail: false, jailTries: 0, jailCards: [], bankrupt: false }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // ---------------- helpers ----------------
  const owner = (g, sq) => g.props[sq] ? g.props[sq].owner : null;
  const ownedBy = (g, pi) => D.PROPS.filter(sq => owner(g, sq) === pi);
  const groupOwner = (g, grp) => { const sqs = D.groupSquares(grp), o = owner(g, sqs[0]); return o !== null && sqs.every(s => owner(g, s) === o) ? o : null; };
  const active = g => g.players.map((p, i) => i).filter(i => !g.players[i].bankrupt);
  const houseCost = sq => SQ[sq].group ? D.GROUPS[SQ[sq].group].house : 0;
  const levels = (g, grp) => D.groupSquares(grp).map(s => g.props[s].houses);
  const unmortgageCost = sq => Math.ceil(SQ[sq].price / 2 * 1.1);
  const mortgageFee = sq => Math.ceil(SQ[sq].price / 2 * 0.1);   // paid by whoever takes over a mortgaged property
  function rent(g, sq, diceTotal, mod) {
    const s = SQ[sq], pr = g.props[sq];
    if (!pr || pr.owner === null || pr.mortgaged) return 0;
    if (s.kind === 'street') return pr.houses ? s.rent[pr.houses] : s.rent[0] * (groupOwner(g, s.group) === pr.owner ? 2 : 1);
    if (s.kind === 'harbour') { const n = D.PROPS.filter(q => SQ[q].kind === 'harbour' && owner(g, q) === pr.owner).length; return D.HARBOUR_RENT[n] * (mod === 'double' ? 2 : 1); }
    if (s.kind === 'utility') { const n = D.PROPS.filter(q => SQ[q].kind === 'utility' && owner(g, q) === pr.owner).length; return diceTotal * (mod === 'ten' ? 10 : D.UTILITY_MULT[n]); }
    return 0;
  }
  function netWorth(g, pi) {
    const p = g.players[pi]; if (p.bankrupt) return 0;
    return p.cash + ownedBy(g, pi).reduce((s, sq) => { const pr = g.props[sq]; return s + (pr.mortgaged ? SQ[sq].price / 2 : SQ[sq].price) + pr.houses * houseCost(sq); }, 0);
  }
  // cash a player could raise right now by selling every building and mortgaging everything
  function liquidValue(g, pi) {
    return ownedBy(g, pi).reduce((s, sq) => { const pr = g.props[sq]; return s + pr.houses * houseCost(sq) / 2 + (pr.mortgaged ? 0 : SQ[sq].price / 2); }, 0);
  }
  const feeTo = g => g.options.parking === 'pot' ? 'pot' : 'bank';   // taxes, fines, jail fees, repairs
  const stat = (g, k, n) => { g.stats[k] += n; };
  const ev = (g, e) => { g.events.push(e); if (g.events.length > 30) g.events.shift(); };

  // ---------------- building rules ----------------
  // why square sq can't get one more building from player pi now (null = it can)
  function buildError(g, pi, sq) {
    const s = SQ[sq], pr = g.props[sq];
    if (!s || s.kind !== 'street') return 'Only streets can be built on';
    if (pr.owner !== pi) return 'Not your street';
    if (groupOwner(g, s.group) !== pi) return 'You need the whole colour group';
    if (D.groupSquares(s.group).some(q => g.props[q].mortgaged)) return 'Unmortgage the whole group first';
    if (pr.houses >= 5) return 'It already has a hotel';
    if (pr.houses > Math.min(...levels(g, s.group))) return 'Build evenly: the other streets of the group first';
    if (pr.houses < 4 && !g.houses) return 'The bank has no houses left';
    if (pr.houses === 4 && !g.hotels) return 'The bank has no hotels left';
    return null;
  }
  function sellError(g, pi, sq) {
    const s = SQ[sq], pr = g.props[sq];
    if (!s || s.kind !== 'street' || pr.owner !== pi) return 'Not your street';
    if (!pr.houses) return 'Nothing built there';
    if (pr.houses < Math.max(...levels(g, s.group))) return 'Sell evenly: the other streets of the group first';
    if (pr.houses === 5 && g.houses < 4) return 'The bank has fewer than 4 houses to break the hotel — sell the whole group instead';
    return null;
  }
  function mortgageError(g, pi, sq) {
    const s = SQ[sq], pr = g.props[sq];
    if (!s || !s.price || pr.owner !== pi) return 'Not your property';
    if (pr.mortgaged) return 'Already mortgaged';
    if (s.group && D.groupSquares(s.group).some(q => g.props[q].houses)) return 'Sell the buildings of this group first';
    return null;
  }
  const canBuildAnywhere = (g, pi) => D.PROPS.some(sq => SQ[sq].kind === 'street' && !buildError(g, pi, sq) && g.props[sq].houses < 4);

  // ---------------- money ----------------
  // move cash; 'bank' and 'pot' are the other holders. Returns false if the payer cannot pay (nothing moves).
  function transfer(g, from, to, amount) {
    if (amount <= 0) return true;
    const take = from === 'bank' || from === 'pot' ? null : g.players[from];
    if (take && take.cash < amount) return false;
    if (from === 'bank') g.bank -= amount; else if (from === 'pot') g.pot -= amount; else take.cash -= amount;
    if (to === 'bank') g.bank += amount; else if (to === 'pot') g.pot += amount; else g.players[to].cash += amount;
    return true;
  }
  const who = (g, to) => to === 'bank' ? 'the bank' : to === 'pot' ? 'the pot' : g.players[to].name;
  // a player owes money: pay it; if short, they must raise it first (a debt that blocks the game) — or, with nothing
  // left to sell or mortgage, they go bankrupt at once. Returns true if paid now.
  function charge(g, pi, to, amount, why) {
    const p = g.players[pi];
    if (transfer(g, pi, to, amount)) { if (why) C.log(g, `${p.name} pays ${amount} to ${who(g, to)} (${why}).`); return true; }
    if (liquidValue(g, pi) > 0) {
      g.debts.push({ pi, to, amount, why: why || '' });
      C.log(g, `${p.name} owes ${amount} to ${who(g, to)} but has only ${p.cash}: sell or mortgage to raise the money.`);
      return false;
    }
    bankrupt(g, pi, to, why);
    return false;
  }
  function bankrupt(g, pi, to, why) {
    const p = g.players[pi];
    if (to !== 'bank' && to !== 'pot' && g.players[to].bankrupt) to = 'bank';
    // buildings go back to the supply first (their half value is part of what the creditor gets in cash)
    for (const sq of ownedBy(g, pi)) { const pr = g.props[sq]; if (pr.houses) { const h = pr.houses; if (h === 5) g.hotels++; else g.houses += h; transfer(g, 'bank', pi, h * houseCost(sq) / 2); pr.houses = 0; } }
    transfer(g, pi, to === 'pot' ? 'bank' : to, p.cash);
    const props = ownedBy(g, pi), toPlayer = to !== 'bank' && to !== 'pot';
    if (toPlayer) {
      // everything goes to the creditor: property (mortgages stay; the 10% fee is due now) and jail cards
      const c = g.players[to];
      props.forEach(sq => { g.props[sq].owner = to; });
      c.jailCards.push(...p.jailCards);
      C.log(g, `${c.name} takes over ${props.length} propert${props.length === 1 ? 'y' : 'ies'} from ${p.name}.`);
    } else {
      props.forEach(sq => g.props[sq] = { owner: null, houses: 0, mortgaged: false });
      p.jailCards.forEach(d => g.decks[d].push(jailCard(d)));
    }
    p.jailCards = []; p.bankrupt = true; p.inJail = false;
    g.debts = g.debts.filter(d => d.pi !== pi);
    if (g.trade && (g.trade.from === pi || g.trade.to === pi)) g.trade = null;
    g.out.push(p.id);
    C.log(g, `${p.name} cannot pay${why ? ' (' + why + ')' : ''} and goes bankrupt!`);
    ev(g, { t: 'bankrupt', pi });
    if (active(g).length <= 1) return finish(g);
    if (toPlayer) { const fee = props.filter(sq => g.props[sq].mortgaged).reduce((s, sq) => s + mortgageFee(sq), 0); if (fee) charge(g, to, 'bank', fee, '10% on mortgaged property taken over'); }
    else if (g.options.auctions !== 'off') { g.auctionQueue.push(...props); nextAuction(g); }
  }
  const jailCard = d => D.CARDS[d].findIndex(c => c.t === 'jailfree');   // its index in the deck

  // ---------------- auctions ----------------
  // kind 'prop' (a square) or 'house' (the right to build one house); bidders in seat order starting after the
  // player whose turn it is; bid more than the current bid or pass (= out). Last bidder standing wins.
  function startAuction(g, a) {
    const n = g.players.length, order = [];
    for (let k = 1; k <= n; k++) { const j = (g.turn + k) % n; if (!g.players[j].bankrupt && (!a.only || a.only.includes(j))) order.push(j); }
    g.auction = Object.assign({ bid: 0, high: null, in: order, idx: 0 }, a);
    C.log(g, a.kind === 'prop' ? `Auction: ${SQ[a.sq].name} (price ${SQ[a.sq].price}).` : `Housing shortage: one house is auctioned (opening bid ${a.min}).`);
    settleAuction(g);
  }
  function nextAuction(g) { while (!g.auction && g.auctionQueue.length && g.phase === 'play') { const sq = g.auctionQueue.shift(); if (g.props[sq].owner === null) startAuction(g, { kind: 'prop', sq }); } }
  function settleAuction(g) {
    const A = g.auction;
    if (A.in.length === 0 || (A.in.length === 1 && A.high === A.in[0])) {
      g.auction = null;
      if (A.high !== null) {
        const w = g.players[A.high];
        transfer(g, A.high, 'bank', A.bid); stat(g, 'auctions', A.bid);
        if (A.kind === 'prop') { g.props[A.sq].owner = A.high; C.log(g, `${w.name} wins ${SQ[A.sq].name} for ${A.bid}.`); ev(g, { t: 'buy', pi: A.high, sq: A.sq }); }
        else { g.houseRight = A.high; C.log(g, `${w.name} wins the house for ${A.bid} and places it.`); if (!canBuildAnywhere(g, A.high)) g.houseRight = null; }
      } else {
        C.log(g, A.kind === 'prop' ? `Nobody bids: ${SQ[A.sq].name} stays with the bank.` : 'Nobody bids for the house: it can be built at the normal price this turn.');
        if (A.kind === 'house') g.noHouseAuction = g.round + ':' + g.turn;   // no new shortage auction this turn
      }
      nextAuction(g);
      return;
    }
    A.idx %= A.in.length;
  }

  // ---------------- turn flow ----------------
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    D.PROPS.forEach(sq => g.props[sq] = { owner: null, houses: 0, mortgaged: false });
    for (const d of ['fortune', 'townhall']) g.decks[d] = C.shuffle(g, D.CARDS[d].map((c, k) => k));
    g.players.forEach((p, i) => transfer(g, 'bank', i, g.options.cash || 1500));
    g.turn = C.randInt(g, g.players.length); g.first = g.turn;
    g.phase = 'play'; g.step = 'roll';
    C.log(g, `${g.players[g.turn].name} starts. Everyone has ${g.options.cash || 1500}.`);
  }
  // who must act now: a debtor first, then an auction bidder, then the winner of a house auction, then the turn
  function actors(g) {
    if (g.phase !== 'play') return [];
    if (g.trade) return [g.players[g.trade.to].id];
    if (g.debts.length) return [g.players[g.debts[0].pi].id];
    if (g.auction) return [g.players[g.auction.in[g.auction.idx]].id];
    if (g.houseRight !== null) return [g.players[g.houseRight].id];
    return [g.players[g.turn].id];
  }
  function moveTo(g, pi, to, collect) {
    const p = g.players[pi];
    if (collect && to < p.pos) {
      const pay = to === 0 && g.options.salary === 'double' ? 400 : 200;
      transfer(g, 'bank', pi, pay); stat(g, 'salary', pay);
      C.log(g, to === 0 ? `${p.name} lands on Start: +${pay}.` : `${p.name} passes Start: +${pay}.`);
    }
    g.lastMove = { pi, from: p.pos, to };
    p.pos = to;
  }
  function sendToJail(g, pi) {
    const p = g.players[pi];
    g.lastMove = { pi, from: p.pos, to: JAIL, jail: true };
    p.pos = JAIL; p.inJail = true; p.jailTries = 0; g.doubles = 0;
    C.log(g, `${p.name} goes to jail!`);
    ev(g, { t: 'jail', pi });
    g.step = 'done';
  }
  // what happens on the square the player stands on
  function resolve(g, pi, mod) {
    const p = g.players[pi], s = SQ[p.pos], diceTotal = g.dice[0] + g.dice[1];
    switch (s.kind) {
      case 'gojail': return sendToJail(g, pi);
      case 'tax': stat(g, 'tax', s.amount); return void charge(g, pi, feeTo(g), s.amount, s.name.toLowerCase());
      case 'park': if (g.pot > 0) { const n = g.pot; transfer(g, 'pot', pi, n); stat(g, 'pot', n); C.log(g, `${p.name} collects the parking jackpot: ${n}!`); ev(g, { t: 'pot', pi, amount: n }); } return;
      case 'card': return drawCard(g, pi, s.deck);
      case 'street': case 'harbour': case 'utility': {
        const o = owner(g, p.pos);
        if (o === null) { g.buySq = p.pos; g.step = 'buy'; return; }
        if (o === pi) return;
        if (g.props[p.pos].mortgaged) { C.log(g, `${s.name} is mortgaged: no rent.`); return; }
        const r = rent(g, p.pos, diceTotal, mod);
        ev(g, { t: 'rent', pi, to: o, amount: r, sq: p.pos });
        stat(g, 'rent', r);
        return void charge(g, pi, o, r, `rent for ${s.name}`);
      }
    }
  }
  function drawCard(g, pi, deck) {
    const p = g.players[pi], k = g.decks[deck].shift(), c = D.CARDS[deck][k];
    g.card = { deck, k, text: c.text, pi };
    C.log(g, `${p.name} draws ${deck === 'fortune' ? 'Fortune' : 'Town Hall'}: “${c.text}”`);
    if (c.t === 'jailfree') { p.jailCards.push(deck); return; }   // kept by the player, back to the deck when used
    g.decks[deck].push(k);
    switch (c.t) {
      case 'move': moveTo(g, pi, c.to, true); return resolve(g, pi);
      case 'nearest': {
        let to = p.pos; do { to = (to + 1) % 40; } while (SQ[to].kind !== c.kind);
        moveTo(g, pi, to, true);
        return resolve(g, pi, c.kind === 'harbour' ? 'double' : 'ten');
      }
      case 'back': { const from = p.pos; p.pos = (p.pos + 40 - c.n) % 40; g.lastMove = { pi, from, to: p.pos }; return resolve(g, pi); }
      case 'jail': return sendToJail(g, pi);
      case 'cash': if (c.amount > 0) { stat(g, 'cardsIn', c.amount); return void transfer(g, 'bank', pi, c.amount); } stat(g, 'cardsOut', -c.amount); return void charge(g, pi, feeTo(g), -c.amount, 'card');
      case 'each': {
        for (const j of active(g)) {
          if (j === pi || g.phase !== 'play' || p.bankrupt) continue;
          if (c.amount > 0) charge(g, pi, j, c.amount, 'card');
          else charge(g, j, pi, -c.amount, 'card');
        }
        return;
      }
      case 'repairs': {
        let n = 0; ownedBy(g, pi).forEach(sq => { const h = g.props[sq].houses; n += h === 5 ? c.hotel : h * c.house; });
        stat(g, 'cardsOut', n);
        return void charge(g, pi, feeTo(g), n, 'repairs');
      }
    }
  }
  function afterMove(g, pi) {
    if (g.phase !== 'play' || g.players[pi].bankrupt) return;
    if (g.step === 'roll' || g.step === 'buy') return;
    g.step = g.doubles && !g.players[pi].inJail ? 'roll' : 'done';
  }
  function nextTurn(g) {
    const n = g.players.length; let j = g.turn;
    do { j = (j + 1) % n; if (j === g.first) g.round++; } while (g.players[j].bankrupt);
    g.turn = j; g.step = 'roll'; g.doubles = 0; g.card = null; g.buySq = -1; g.offers = 0;
    const limit = g.options.rounds || SAFETY_ROUNDS;
    if (g.timeUp) { C.log(g, 'Time is up.'); finish(g); }
    else if (g.round > limit) { C.log(g, `Round ${limit} is over.`); finish(g); }
  }
  function finish(g) {
    if (g.phase === 'over') return;
    g.phase = 'over'; g.auction = null; g.debts = []; g.houseRight = null; g.trade = null;
    const alive = active(g).sort((a, b) => netWorth(g, b) - netWorth(g, a));
    const order = alive.concat(g.out.slice().reverse().map(id => g.players.findIndex(p => p.id === id)));
    let place = 0;
    g.results = order.map((i, k) => {
      const p = g.players[i], w = netWorth(g, i), prev = k ? order[k - 1] : -1;
      if (k === 0 || p.bankrupt || g.players[prev].bankrupt || w !== netWorth(g, prev)) place = k + 1;
      return { id: p.id, name: p.name, place, score: w, detail: p.bankrupt ? 'bankrupt' : `cash ${p.cash} · ${ownedBy(g, i).length} properties` };
    });
    g.winner = g.results[0].place === 1 && !(g.results[1] && g.results[1].place === 1) ? g.results[0].id : null;
    const w = g.players.find(p => p.id === g.results[0].id);
    g.resultText = active(g).length === 1 ? `${w.name} is the last tycoon standing!` : g.winner ? `${w.name} wins with a net worth of ${g.results[0].score}!` : 'A tie for the richest!';
    C.log(g, g.resultText);
  }

  // ---------------- property management (own turn, or while raising money) ----------------
  function manage(g, pi, a) {
    const p = g.players[pi], sq = a.sq | 0, s = SQ[sq], inDebt = g.debts.length && g.debts[0].pi === pi;
    switch (a.type) {
      case 'build': {
        if (inDebt) throw new Error('Pay your debt first');
        const prepaid = g.houseRight === pi;
        const err = buildError(g, pi, sq); if (err) throw new Error(err);
        const pr = g.props[sq], cost = houseCost(sq);
        if (prepaid) { if (pr.houses >= 4) throw new Error('Place the house you won on a street that can take a house'); }
        else {
          if (p.cash < cost) throw new Error(`A house costs ${cost}`);
          // housing shortage: fewer houses than players who could build one → auction it
          if (pr.houses < 4) {
            const want = active(g).filter(j => canBuildAnywhere(g, j));
            if (want.length >= 2 && g.houses < want.length && g.options.auctions !== 'off' && g.noHouseAuction !== g.round + ':' + g.turn) { startAuction(g, { kind: 'house', min: cost, only: want }); return; }
          }
          transfer(g, pi, 'bank', cost); stat(g, 'buildings', cost);
        }
        if (pr.houses === 4) { pr.houses = 5; g.houses += 4; g.hotels--; C.log(g, `${p.name} builds a hotel on ${s.name}.`); }
        else { pr.houses++; g.houses--; C.log(g, `${p.name} builds a house on ${s.name} (${pr.houses}).`); }
        if (prepaid) g.houseRight = null;
        ev(g, { t: 'build', pi, sq });
        return;
      }
      case 'sell': {
        const err = sellError(g, pi, sq); if (err) throw new Error(err);
        const pr = g.props[sq], half = houseCost(sq) / 2;
        if (pr.houses === 5) { pr.houses = 4; g.hotels++; g.houses -= 4; } else { pr.houses--; g.houses++; }
        transfer(g, 'bank', pi, half);
        C.log(g, `${p.name} sells a building on ${s.name} for ${half}.`);
        return;
      }
      case 'sellGroup': {
        const grp = a.group; if (!D.GROUPS[grp] || groupOwner(g, grp) !== pi) throw new Error('Not your colour group');
        let got = 0;
        for (const q of D.groupSquares(grp)) { const pr = g.props[q]; if (!pr.houses) continue; if (pr.houses === 5) g.hotels++; else g.houses += pr.houses; got += pr.houses * houseCost(q) / 2; pr.houses = 0; }
        if (!got) throw new Error('Nothing built there');
        transfer(g, 'bank', pi, got);
        C.log(g, `${p.name} sells every building in ${D.GROUPS[grp].name} for ${got}.`);
        return;
      }
      case 'mortgage': {
        const err = mortgageError(g, pi, sq); if (err) throw new Error(err);
        g.props[sq].mortgaged = true; transfer(g, 'bank', pi, s.price / 2);
        C.log(g, `${p.name} mortgages ${s.name} for ${s.price / 2}.`);
        return;
      }
      case 'unmortgage': {
        if (inDebt) throw new Error('Pay your debt first');
        const pr = g.props[sq]; if (!s || !s.price || pr.owner !== pi || !pr.mortgaged) throw new Error('Not a mortgaged property of yours');
        const cost = unmortgageCost(sq);
        if (!transfer(g, pi, 'bank', cost)) throw new Error(`Unmortgaging costs ${cost}`);
        pr.mortgaged = false; C.log(g, `${p.name} pays off the mortgage on ${s.name} (${cost}).`);
        return;
      }
    }
  }
  const MANAGE = ['build', 'sell', 'sellGroup', 'mortgage', 'unmortgage'];

  // ---------------- trading ----------------
  // a side of a trade: { props: [sq], cash, jail } — what that player hands over
  const MAX_OFFERS = 6, MAX_COUNTERS = 4;
  function cleanSide(s) { s = s || {}; return { props: [...new Set((s.props || []).map(x => x | 0))], cash: Math.max(0, Math.floor(+s.cash || 0)), jail: Math.max(0, Math.floor(+s.jail || 0)) }; }
  // why player pi can't hand over side s (null = fine)
  function sideError(g, pi, s) {
    const p = g.players[pi];
    for (const sq of s.props) {
      if (!SQ[sq] || !SQ[sq].price || owner(g, sq) !== pi) return `${p.name} doesn't own ${SQ[sq] ? SQ[sq].name : 'that'}`;
      if (SQ[sq].group && D.groupSquares(SQ[sq].group).some(q => g.props[q].houses)) return `Sell the buildings in ${D.GROUPS[SQ[sq].group].name} before trading ${SQ[sq].name}`;
    }
    if (s.cash > p.cash) return `${p.name} has only ${p.cash}`;
    if (s.jail > p.jailCards.length) return `${p.name} has only ${p.jailCards.length} get-out-of-jail card${p.jailCards.length === 1 ? '' : 's'}`;
    return null;
  }
  function tradeError(g, from, to, give, get) {
    if (!(to >= 0 && to < g.players.length) || to === from || g.players[to].bankrupt) return 'Choose another player';
    if (!give.props.length && !give.cash && !give.jail && !get.props.length && !get.cash && !get.jail) return 'The offer is empty';
    return sideError(g, from, give) || sideError(g, to, get);
  }
  const sideText = (g, s) => [...s.props.map(sq => SQ[sq].name), s.cash ? s.cash + ' cash' : '', s.jail ? s.jail + ' jail card' + (s.jail > 1 ? 's' : '') : ''].filter(Boolean).join(', ') || 'nothing';
  function moveSide(g, from, to, s) {
    s.props.forEach(sq => { g.props[sq].owner = to; });
    transfer(g, from, to, s.cash);
    for (let k = 0; k < s.jail; k++) g.players[to].jailCards.push(g.players[from].jailCards.shift());
  }
  function doTrade(g) {
    const T = g.trade; g.trade = null;
    const err = tradeError(g, T.from, T.to, T.give, T.get);
    if (err) { C.log(g, 'The trade no longer works: ' + err); return; }
    moveSide(g, T.from, T.to, T.give); moveSide(g, T.to, T.from, T.get);
    stat(g, 'trades', 1); stat(g, 'tradeCash', T.give.cash + T.get.cash);
    C.log(g, `Trade: ${g.players[T.from].name} gives ${sideText(g, T.give)} — ${g.players[T.to].name} gives ${sideText(g, T.get)}.`);
    ev(g, { t: 'trade', from: T.from, to: T.to });
    // 10% on mortgaged property received
    for (const [who, side] of [[T.to, T.give], [T.from, T.get]]) {
      const fee = side.props.filter(sq => g.props[sq].mortgaged).reduce((s, sq) => s + mortgageFee(sq), 0);
      if (fee && !g.players[who].bankrupt) charge(g, who, 'bank', fee, '10% on mortgaged property received');
    }
  }
  function trade(g, pi, a) {
    const p = g.players[pi];
    if (a.type === 'offerTrade') {
      if (g.trade) throw new Error('A trade is already waiting for an answer');
      if (g.offers >= MAX_OFFERS) throw new Error(`At most ${MAX_OFFERS} offers per turn`);
      const give = cleanSide(a.give), get = cleanSide(a.get), to = a.to | 0, err = tradeError(g, pi, to, give, get);
      if (err) throw new Error(err);
      g.offers++;
      g.trade = { from: pi, to, give, get, counters: 0, by: pi };
      C.log(g, `${p.name} offers ${g.players[to].name} a trade.`);
      return;
    }
    const T = g.trade;
    if (!T || T.to !== pi) throw new Error('No trade offer for you');
    if (a.type === 'acceptTrade') { C.log(g, `${p.name} accepts.`); doTrade(g); }
    else if (a.type === 'declineTrade') { C.log(g, `${p.name} declines the trade.`); g.trade = null; }
    else if (a.type === 'counterTrade') {
      if (T.counters >= MAX_COUNTERS) throw new Error('Enough counter-offers: accept or decline');
      const give = cleanSide(a.give), get = cleanSide(a.get), err = tradeError(g, pi, T.from, give, get);
      if (err) throw new Error(err);
      g.trade = { from: pi, to: T.from, give, get, counters: T.counters + 1, by: T.by };
      C.log(g, `${p.name} makes a counter-offer.`);
    }
  }
  const TRADE = ['offerTrade', 'acceptTrade', 'declineTrade', 'counterTrade'];

  function noteSets(g) { for (const grp of Object.keys(D.GROUPS)) if (g.stats.sets[grp] === undefined && groupOwner(g, grp) !== null) g.stats.sets[grp] = g.round; }
  function act(g, pid, a) {
    actInner(g, pid, a);
    if (g.phase === 'play' || g.phase === 'over') if (g.stats) noteSets(g);
  }
  function actInner(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), pi = g.players.indexOf(p);
    // the host's page sends this when the time limit runs out: the turn in progress is finished, then the game ends
    if (a.type === 'timeUp') {
      if (pi !== 0 || !g.options.time) throw new Error('Only the host ends a timed game');
      if (!g.timeUp) { g.timeUp = true; C.log(g, 'Time is up: this is the last turn.'); }
      g.seq++; return;
    }
    if (!actors(g).includes(pid)) throw new Error(g.trade ? 'Waiting for an answer to a trade' : g.auction ? 'Wait for the auction' : g.debts.length ? 'Waiting for a player to pay' : 'Not your turn');
    if (g.trade) {   // the receiver answers
      if (!['acceptTrade', 'declineTrade', 'counterTrade'].includes(a.type)) throw new Error('Accept, decline or counter the trade offer first');
      trade(g, pi, a);
      if (g.phase === 'play' && g.players[g.turn].bankrupt) nextTurn(g);
      g.seq++; return;
    }
    // a debtor: raise money, pay, or give up
    if (g.debts.length) {
      const d = g.debts[0];
      if (a.type === 'payDebt') {
        const to = d.to !== 'bank' && d.to !== 'pot' && g.players[d.to].bankrupt ? 'bank' : d.to;
        if (!transfer(g, pi, to, d.amount)) throw new Error(`You need ${d.amount}; you have ${p.cash}`);
        C.log(g, `${p.name} pays ${d.amount} to ${who(g, to)}${d.why ? ' (' + d.why + ')' : ''}.`);
        g.debts.shift();
      } else if (a.type === 'bankrupt') { g.debts.shift(); bankrupt(g, pi, d.to, d.why); }
      else if (a.type === 'offerTrade') trade(g, pi, a);
      else if (['sell', 'sellGroup', 'mortgage'].includes(a.type)) manage(g, pi, a);
      else throw new Error(`Raise ${d.amount} first: sell buildings or mortgage, then pay`);
      if (g.phase === 'play' && g.players[g.turn].bankrupt) nextTurn(g);
      g.seq++; return;
    }
    if (g.auction) {
      const A = g.auction;
      if (a.type === 'bid') {
        const amt = Math.floor(+a.amount), min = Math.max(A.bid + 1, A.kind === 'house' ? A.min : MIN_BID);
        if (!(amt >= min)) throw new Error(`Bid at least ${min}`);
        if (amt > p.cash) throw new Error(`You only have ${p.cash}`);
        A.bid = amt; A.high = pi; A.idx = (A.idx + 1) % A.in.length;
        C.log(g, `${p.name} bids ${amt}.`);
      } else if (a.type === 'pass') { A.in.splice(A.idx, 1); C.log(g, `${p.name} passes.`); }
      else throw new Error('Bid or pass');
      settleAuction(g);
      g.seq++; return;
    }
    if (g.houseRight === pi) {
      if (a.type !== 'build') throw new Error('Place the house you won');
      manage(g, pi, a); g.seq++; return;
    }
    if (MANAGE.includes(a.type) || a.type === 'offerTrade') {
      if (g.step === 'buy') throw new Error('Buy it or leave it first');
      if (a.type === 'offerTrade') trade(g, pi, a); else manage(g, pi, a);
      g.seq++; return;
    }
    switch (a.type) {
      case 'payJail': {
        if (!p.inJail || g.step !== 'roll') throw new Error('You are not in jail');
        if (!transfer(g, pi, feeTo(g), JAIL_FEE)) throw new Error(`You need ${JAIL_FEE}`);
        stat(g, 'jail', JAIL_FEE);
        p.inJail = false; p.jailTries = 0; C.log(g, `${p.name} pays ${JAIL_FEE} and leaves jail.`); break;
      }
      case 'useCard': {
        if (!p.inJail || g.step !== 'roll') throw new Error('You are not in jail');
        if (!p.jailCards.length) throw new Error('You have no get-out-of-jail card');
        const d = p.jailCards.shift(); g.decks[d].push(jailCard(d));
        p.inJail = false; p.jailTries = 0; C.log(g, `${p.name} uses a get-out-of-jail card.`); break;
      }
      case 'roll': {
        if (g.step !== 'roll') throw new Error(g.step === 'buy' ? 'Buy it or leave it first' : 'You already rolled — end your turn');
        const d = [1 + C.randInt(g, 6), 1 + C.randInt(g, 6)], dbl = d[0] === d[1];
        g.lastRoll = { n: (g.lastRoll ? g.lastRoll.n : 0) + 1, pi, dice: d, doubles: 0, jail: false, fromJail: p.inJail };
        g.dice = d; g.card = null;
        ev(g, { t: 'roll', pi, dice: d });
        if (p.inJail) {
          if (dbl) { p.inJail = false; p.jailTries = 0; C.log(g, `${p.name} rolls ${d[0]}-${d[1]}: doubles, out of jail!`); g.doubles = 0; }
          else {
            p.jailTries++;
            if (p.jailTries < 3) { C.log(g, `${p.name} rolls ${d[0]}-${d[1]} and stays in jail.`); g.step = 'done'; break; }
            C.log(g, `${p.name} rolls ${d[0]}-${d[1]}: third try — pays ${JAIL_FEE} and leaves jail.`);
            p.inJail = false; p.jailTries = 0;
            stat(g, 'jail', JAIL_FEE); charge(g, pi, feeTo(g), JAIL_FEE, 'jail');
            if (p.bankrupt || g.phase !== 'play') break;
          }
          moveTo(g, pi, (p.pos + d[0] + d[1]) % 40, true);
          g.step = 'moving'; resolve(g, pi); if (g.step === 'moving') g.step = 'done';   // no extra roll after leaving jail
          break;
        }
        if (dbl) g.doubles++; else g.doubles = 0;
        g.lastRoll.doubles = g.doubles;
        if (g.doubles === 3) { g.lastRoll.jail = true; C.log(g, `${p.name} rolls a third double.`); sendToJail(g, pi); break; }
        C.log(g, `${p.name} rolls ${d[0]}-${d[1]}${dbl ? ' (doubles)' : ''}.`);
        moveTo(g, pi, (p.pos + d[0] + d[1]) % 40, true);
        g.step = 'moving'; resolve(g, pi);
        if (g.step === 'moving') g.step = 'done';
        afterMove(g, pi);
        break;
      }
      case 'buy': case 'decline': {
        if (g.step !== 'buy') throw new Error('Nothing to buy');
        const sq = g.buySq, s = SQ[sq];
        if (a.type === 'buy') {
          if (!transfer(g, pi, 'bank', s.price)) throw new Error(`You need ${s.price}`);
          g.props[sq].owner = pi; stat(g, 'buys', s.price); C.log(g, `${p.name} buys ${s.name} for ${s.price}.`); ev(g, { t: 'buy', pi, sq });
        } else C.log(g, `${p.name} doesn't buy ${s.name}.`);
        g.buySq = -1; g.step = 'done'; afterMove(g, pi);
        if (a.type === 'decline' && g.options.auctions !== 'off') startAuction(g, { kind: 'prop', sq });
        break;
      }
      case 'end': {
        if (g.step !== 'done') throw new Error(g.step === 'buy' ? 'Buy it or leave it first' : 'Roll first');
        nextTurn(g); break;
      }
      default: throw new Error('Unknown action');
    }
    if (g.phase === 'play' && g.players[g.turn].bankrupt) nextTurn(g);
    g.seq++;
  }

  function view(g, pid) {
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-80), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.turn, step: g.step, dice: g.dice, doubles: g.doubles, round: g.round, props: g.props, bank: g.bank, pot: g.pot,
      houses: g.houses, hotels: g.hotels, debts: g.debts, auction: g.auction, houseRight: g.houseRight, trade: g.trade, offers: g.offers,
      card: g.card, buySq: g.buySq, timeUp: g.timeUp, lastRoll: g.lastRoll || null, clockStart: g.clockStart || null, lastMove: g.lastMove, events: g.events.slice(-12), out: g.out,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { cash: p.cash, pos: p.pos, inJail: p.inJail, jailTries: p.jailTries, jailCards: p.jailCards.length, bankrupt: p.bankrupt, worth: netWorth(g, i) })),
    };
  }
  return {
    OPTIONS, MIN_PLAYERS, MAX_PLAYERS, BANK, JAIL, JAIL_FEE, HOUSES, HOTELS, MIN_BID, D, newGame, addPlayer, start, act, view, actors, rematch,
    rent, netWorth, liquidValue, ownedBy, groupOwner, transfer, tradeError, sideError, cleanSide, mortgageFee, MAX_OFFERS, buildError, sellError, mortgageError, houseCost, unmortgageCost, canBuildAnywhere,
  };
})();
if (typeof module !== 'undefined') module.exports = Engine;
