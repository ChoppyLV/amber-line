// Baltic Tycoon (2–6 players): a property-trading game in the genre of the public-domain "Landlord's Game".
// Pure, host-authoritative engine on shared/core.js + src/data.js. Nothing is secret except the card decks' order.
//
// Each turn: roll two dice and move. Passing Start pays the salary. Landing on an unowned street / harbour / utility:
// buy it at its price (or leave it). Landing on someone else's: pay rent (streets: base, doubled for a full colour
// group; harbours 25/50/100/200 for 1–4 owned; utilities 4× or 10× the dice with 1 or 2 owned; nothing while
// mortgaged). Taxes go to the bank. Fortune and Town Hall cards. Doubles: roll again; three doubles in a row, the
// Go-to-jail square or a card → jail. In jail: pay 50, use a card, or try for doubles (3 tries, then pay 50).
// Can't pay → bankrupt: the creditor gets your cash, your property goes back to the bank; you're out.
// The game ends when one player is left or after the round limit (highest net worth wins).
// Money is conserved: the bank holds a fixed stock; every payment moves cash between bank, players and the pot.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const D = typeof TycoonBoard !== 'undefined' ? TycoonBoard : require('./data.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 6, BANK = 100000, JAIL = 10, JAIL_FEE = 50, SAFETY_ROUNDS = 200;
  const OPTIONS = [
    { key: 'rounds', label: 'Game length', values: [[30, '30 rounds', 'After 30 rounds the highest net worth wins'], [50, '50 rounds', 'A longer game'], [20, '20 rounds', 'A short game'], [0, 'Last player standing', 'Play until one player is left']], def: 30 },
  ];
  const SQ = D.SQUARES;

  const newGame = options => C.base(OPTIONS, options, {
    props: {}, bank: BANK, pot: 0, turn: 0, step: 'roll', dice: [0, 0], doubles: 0, round: 1, decks: {}, card: null,
    buySq: -1, out: [], lastMove: null, events: [],
  });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ cash: 0, pos: 0, inJail: false, jailTries: 0, jailCards: [], bankrupt: false }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // ---------------- helpers ----------------
  const owner = (g, sq) => g.props[sq] ? g.props[sq].owner : null;
  const ownedBy = (g, pi) => D.PROPS.filter(sq => owner(g, sq) === pi);
  const groupOwner = (g, grp) => { const sqs = D.groupSquares(grp), o = owner(g, sqs[0]); return o !== null && sqs.every(s => owner(g, s) === o) ? o : null; };
  const active = g => g.players.map((p, i) => i).filter(i => !g.players[i].bankrupt);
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
    return p.cash + ownedBy(g, pi).reduce((s, sq) => { const pr = g.props[sq], d = SQ[sq]; return s + (pr.mortgaged ? d.price / 2 : d.price) + (pr.houses || 0) * (d.group ? D.GROUPS[d.group].house : 0); }, 0);
  }
  const ev = (g, e) => { g.events.push(e); if (g.events.length > 30) g.events.shift(); };

  // ---------------- money ----------------
  // move cash; 'bank' and 'pot' are the other holders. Returns false if the payer cannot pay (nothing moves).
  function transfer(g, from, to, amount) {
    if (amount <= 0) return true;
    const take = from === 'bank' ? null : g.players[from];
    if (take && take.cash < amount) return false;
    if (from === 'bank') g.bank -= amount; else if (from === 'pot') g.pot -= amount; else take.cash -= amount;
    if (to === 'bank') g.bank += amount; else if (to === 'pot') g.pot += amount; else g.players[to].cash += amount;
    return true;
  }
  // a player owes money: pay it, or go bankrupt (milestone 1: everything back to the bank, cash to the creditor)
  function charge(g, pi, to, amount, why) {
    const p = g.players[pi];
    if (transfer(g, pi, to, amount)) { if (why) C.log(g, `${p.name} pays ${amount}${to !== 'bank' && to !== 'pot' ? ' to ' + g.players[to].name : ''} (${why}).`); return true; }
    bankrupt(g, pi, to, why);
    return false;
  }
  function bankrupt(g, pi, to, why) {
    const p = g.players[pi];
    transfer(g, pi, to === 'pot' ? 'bank' : to, p.cash);
    for (const sq of ownedBy(g, pi)) g.props[sq] = { owner: null, houses: 0, mortgaged: false };
    p.jailCards.forEach(d => g.decks[d].push(jailCard(d)));
    p.jailCards = []; p.bankrupt = true; p.inJail = false;
    g.out.push(p.id);
    C.log(g, `${p.name} cannot pay${why ? ' ' + why : ''} and goes bankrupt!`);
    ev(g, { t: 'bankrupt', pi });
    if (active(g).length <= 1) finish(g);
  }
  const jailCard = d => D.CARDS[d].findIndex(c => c.t === 'jailfree');   // its index in the deck

  // ---------------- turn flow ----------------
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    D.PROPS.forEach(sq => g.props[sq] = { owner: null, houses: 0, mortgaged: false });
    for (const d of ['fortune', 'townhall']) g.decks[d] = C.shuffle(g, D.CARDS[d].map((c, k) => k));
    g.players.forEach((p, i) => transfer(g, 'bank', i, 1500));
    g.turn = C.randInt(g, g.players.length); g.first = g.turn;
    g.phase = 'play'; g.step = 'roll';
    C.log(g, `${g.players[g.turn].name} starts. Everyone has 1500.`);
  }
  const actors = g => g.phase === 'play' ? [g.players[g.turn].id] : [];
  function moveTo(g, pi, to, collect) {
    const p = g.players[pi];
    if (collect && to < p.pos) { transfer(g, 'bank', pi, 200); C.log(g, `${p.name} passes Start: +200.`); }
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
      case 'tax': return charge(g, pi, 'bank', s.amount, s.name.toLowerCase());
      case 'card': return drawCard(g, pi, s.deck);
      case 'street': case 'harbour': case 'utility': {
        const o = owner(g, p.pos);
        if (o === null) { g.buySq = p.pos; g.step = 'buy'; return; }
        if (o === pi) return;
        if (g.props[p.pos].mortgaged) { C.log(g, `${s.name} is mortgaged: no rent.`); return; }
        const r = rent(g, p.pos, diceTotal, mod);
        ev(g, { t: 'rent', pi, to: o, amount: r, sq: p.pos });
        return charge(g, pi, o, r, `rent for ${s.name}`);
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
      case 'back': p.pos = (p.pos + 40 - c.n) % 40; g.lastMove = { pi, from: (p.pos + c.n) % 40, to: p.pos }; return resolve(g, pi);
      case 'jail': return sendToJail(g, pi);
      case 'cash': return c.amount > 0 ? void transfer(g, 'bank', pi, c.amount) : void charge(g, pi, 'bank', -c.amount, 'card');
      case 'each': {
        for (const j of active(g)) {
          if (j === pi || g.phase !== 'play' || p.bankrupt) continue;
          if (c.amount > 0) charge(g, pi, j, c.amount, 'card');
          else charge(g, j, pi, -c.amount, 'card');
        }
        return;
      }
      case 'repairs': {
        let n = 0; ownedBy(g, pi).forEach(sq => { const h = g.props[sq].houses || 0; n += h === 5 ? c.hotel : h * c.house; });
        return void charge(g, pi, 'bank', n, 'repairs');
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
    g.turn = j; g.step = 'roll'; g.doubles = 0; g.card = null;
    const limit = g.options.rounds || SAFETY_ROUNDS;
    if (g.round > limit) { C.log(g, `Round ${limit} is over.`); finish(g); }
  }
  function finish(g) {
    if (g.phase === 'over') return;
    g.phase = 'over';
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

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), pi = g.players.indexOf(p);
    if (pi !== g.turn) throw new Error('Not your turn');
    switch (a.type) {
      case 'payJail': {
        if (!p.inJail || g.step !== 'roll') throw new Error('You are not in jail');
        if (!transfer(g, pi, 'bank', JAIL_FEE)) throw new Error(`You need ${JAIL_FEE}`);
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
        g.dice = d; g.card = null;
        ev(g, { t: 'roll', pi, dice: d });
        if (p.inJail) {
          if (dbl) { p.inJail = false; p.jailTries = 0; C.log(g, `${p.name} rolls ${d[0]}-${d[1]}: doubles, out of jail!`); g.doubles = 0; }
          else {
            p.jailTries++;
            if (p.jailTries < 3) { C.log(g, `${p.name} rolls ${d[0]}-${d[1]} and stays in jail.`); g.step = 'done'; break; }
            C.log(g, `${p.name} rolls ${d[0]}-${d[1]}: third try — pays ${JAIL_FEE} and leaves jail.`);
            if (!charge(g, pi, 'bank', JAIL_FEE, 'jail')) break;
            p.inJail = false; p.jailTries = 0;
          }
          moveTo(g, pi, (p.pos + d[0] + d[1]) % 40, true);
          g.step = 'moving'; resolve(g, pi); if (g.step === 'moving') g.step = 'done';   // no extra roll after leaving jail
          break;
        }
        if (dbl) g.doubles++; else g.doubles = 0;
        if (g.doubles === 3) { C.log(g, `${p.name} rolls a third double.`); sendToJail(g, pi); break; }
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
          g.props[sq].owner = pi; C.log(g, `${p.name} buys ${s.name} for ${s.price}.`); ev(g, { t: 'buy', pi, sq });
        } else C.log(g, `${p.name} leaves ${s.name} unsold.`);
        g.buySq = -1; g.step = 'done'; afterMove(g, pi);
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
      card: g.card, buySq: g.buySq, lastMove: g.lastMove, events: g.events.slice(-12), out: g.out,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { cash: p.cash, pos: p.pos, inJail: p.inJail, jailTries: p.jailTries, jailCards: p.jailCards.length, bankrupt: p.bankrupt, worth: netWorth(g, i) })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, BANK, JAIL, JAIL_FEE, D, newGame, addPlayer, start, act, view, actors, rematch, rent, netWorth, ownedBy, groupOwner, transfer };
})();
if (typeof module !== 'undefined') module.exports = Engine;
