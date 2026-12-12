// Texas Hold'em, no-limit, chips only (2–8 players). Pure, host-authoritative engine on shared/core.js +
// shared/cards.js. view() hides hole cards (shown only at a showdown) and the deck.
//
// A hand: the button moves to the next player with chips; the two players after it post the small and big
// blinds (heads-up: the button posts the small blind and acts first before the flop). Everyone gets 2 hole
// cards. Betting rounds: pre-flop, flop (3 board cards), turn (1), river (1). On your turn: fold, check (when
// nothing to call), call, or bet/raise to a total for this round — at least the last full raise more (the
// big blind when opening), or all-in for less. An all-in for less than a full raise does not reopen the
// betting for players who already acted. When betting ends with one player left, they win without showing.
// Otherwise, at the showdown each pot (main pot + side pots for all-ins) goes to the best 5-card hand made
// from hole cards + board among the players in it; ties split it (odd chips to the first winner left of the
// button). A player with no chips is out; the last player with chips wins. Blinds rise every N hands (option).
// Between hands the table pauses (street 'end'): the shown cards and the result stay on the table until a `deal`
// action (the host's page sends it after a few seconds; bots in node games deal at once). Any other action in the
// pause deals first, so records made before the pause existed replay unchanged.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 8;
  const OPTIONS = [
    { key: 'stack', label: 'Starting chips', values: [[1000, '1000', 'Blinds start at 10/20'], [500, '500', 'Blinds start at 5/10 — a shorter game'], [2000, '2000', 'Blinds start at 20/40 — a deeper game']], def: 1000 },
    { key: 'blinds', label: 'Blinds', values: [[10, 'Rise every 10 hands', 'Blinds go up one level every 10 hands'], [5, 'Rise every 5 hands', 'A faster game'], [0, 'Fixed', 'The blinds never change']], def: 10 },
  ];
  // blind levels as multiples of the first small blind (= starting chips / 100)
  const LEVELS = [1, 1.5, 2.5, 5, 7.5, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200, 300, 500, 750, 1000];
  const STREETS = ['preflop', 'flop', 'turn', 'river'];

  const newGame = options => C.base(OPTIONS, options, { dealer: -1, deck: [], board: [], street: null, turn: 0, bet: 0, minRaise: 0, hand: 0, sb: 0, bb: 0, sbI: -1, bbI: -1, last: null, out: [] });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ chips: 0, cards: [], bet: 0, total: 0, folded: false, allIn: false, acted: false, lastAct: null }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // ---------------- hand ranking ----------------
  const NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
  // highest straight in a set of values (5..14; the wheel A-2-3-4-5 counts as 5), or 0
  function straightHigh(vals) {
    const has = new Set(vals); if (has.has(14)) has.add(1);
    for (let h = 14; h >= 5; h--) { let ok = true; for (let k = 0; k < 5; k++) if (!has.has(h - k)) { ok = false; break; } if (ok) return h; }
    return 0;
  }
  // best 5-card hand from 5–7 cards → { rank: [category, tie-breakers…], name }
  function evaluate(cards) {
    const vals = cards.map(K.value), bySuit = {};
    cards.forEach(c => (bySuit[c[1]] = bySuit[c[1]] || []).push(K.value(c)));
    const fl = Object.values(bySuit).find(v => v.length >= 5);
    if (fl) { const sf = straightHigh(fl); if (sf) return { rank: [8, sf], name: sf === 14 ? 'Royal flush' : NAMES[8] }; }
    const cnt = {}; vals.forEach(v => cnt[v] = (cnt[v] || 0) + 1);
    const groups = Object.keys(cnt).map(Number).sort((a, b) => cnt[b] - cnt[a] || b - a);
    const kick = (excl, n) => vals.filter(v => !excl.includes(v)).sort((a, b) => b - a).slice(0, n);
    const uniqDesc = [...new Set(vals)].sort((a, b) => b - a);
    if (cnt[groups[0]] === 4) return { rank: [7, groups[0], kick([groups[0]], 1)[0]], name: NAMES[7] };
    if (cnt[groups[0]] === 3 && groups.length > 1 && cnt[groups[1]] >= 2) return { rank: [6, groups[0], groups[1]], name: NAMES[6] };
    if (fl) return { rank: [5].concat(fl.slice().sort((a, b) => b - a).slice(0, 5)), name: NAMES[5] };
    const st = straightHigh(uniqDesc); if (st) return { rank: [4, st], name: NAMES[4] };
    if (cnt[groups[0]] === 3) return { rank: [3, groups[0]].concat(kick([groups[0]], 2)), name: NAMES[3] };
    if (cnt[groups[0]] === 2 && cnt[groups[1]] === 2) return { rank: [2, groups[0], groups[1]].concat(kick([groups[0], groups[1]], 1)), name: NAMES[2] };
    if (cnt[groups[0]] === 2) return { rank: [1, groups[0]].concat(kick([groups[0]], 3)), name: NAMES[1] };
    return { rank: [0].concat(uniqDesc.slice(0, 5)), name: NAMES[0] };
  }
  // the hand in words, from evaluate().rank: "Flush, ace high", "Two pair, kings and nines", "Pair of sevens"
  const VN = [, , 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king', 'ace'];
  const PL = v => v === 6 ? 'sixes' : VN[v] + 's';
  function describe(r) {
    const [c, a, b] = r, hi = VN[a];
    return [`${hi[0].toUpperCase() + hi.slice(1)} high`, `Pair of ${PL(a)}`, `Two pair, ${PL(a)} and ${PL(b)}`, `Three of a kind, ${PL(a)}`, `Straight, ${hi} high`,
      `Flush, ${hi} high`, `Full house, ${PL(a)} over ${PL(b)}`, `Four of a kind, ${PL(a)}`, a === 14 ? 'Royal flush' : `Straight flush, ${hi} high`][c];
  }
  function compare(a, b) { for (let k = 0; k < Math.max(a.length, b.length); k++) { const d = (a[k] || 0) - (b[k] || 0); if (d) return d; } return 0; }

  // ---------------- pots ----------------
  // main pot + side pots from what everyone put in this hand: [{ amount, eligible: [player index] }]
  function pots(players) {
    const levels = [...new Set(players.map(p => p.total).filter(t => t > 0))].sort((a, b) => a - b);
    const out = []; let prev = 0;
    for (const L of levels) {
      const amount = players.reduce((s, p) => s + Math.min(p.total, L) - Math.min(p.total, prev), 0);
      const eligible = players.map((p, i) => i).filter(i => !players[i].folded && players[i].total >= L);
      prev = L;
      if (!amount) continue;
      const last = out[out.length - 1];
      if (!eligible.length) { if (last) last.amount += amount; continue; }    // dead money from folded players
      if (last && last.eligible.join() === eligible.join()) last.amount += amount; else out.push({ amount, eligible });
    }
    return out;
  }

  // ---------------- table helpers ----------------
  const n = g => g.players.length;
  const hasChips = (g, i) => g.players[i].chips > 0;
  function nextIdx(g, i, pred) { for (let k = 1; k <= n(g); k++) { const j = (i + k) % n(g); if (pred(j)) return j; } return -1; }
  const needs = (g, p) => !p.folded && !p.allIn && (!p.acted || p.bet < g.bet);
  const nextToAct = (g, from) => nextIdx(g, from, j => needs(g, g.players[j]));
  const inHand = g => g.players.filter(p => !p.folded);
  function blinds(g) {
    const lvl = g.options.blinds ? Math.min(LEVELS.length - 1, Math.floor((g.hand - 1) / g.options.blinds)) : 0;
    const sb = Math.round(LEVELS[lvl] * g.options.stack / 100);
    return { sb, bb: sb * 2, lvl };
  }
  function put(p, amt) { const a = Math.min(amt, p.chips); p.chips -= a; p.bet += a; p.total += a; if (!p.chips) p.allIn = true; return a; }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    g.players.forEach(p => p.chips = g.options.stack);
    g.dealer = C.randInt(g, n(g)) - 1;     // newHand moves it on by one
    g.phase = 'play';
    g.lastStart = Object.fromEntries(g.players.map(p => [p.id, p.chips]));
    newHand(g);
  }
  function newHand(g) {
    g.hand++;
    const b = blinds(g);
    if (b.sb !== g.sb) C.log(g, `Blinds ${b.sb}/${b.bb}.`);
    g.sb = b.sb; g.bb = b.bb;
    g.dealer = nextIdx(g, (g.dealer + n(g)) % n(g), j => hasChips(g, j));
    g.players.forEach(p => Object.assign(p, { cards: [], bet: 0, total: 0, folded: p.chips === 0, allIn: false, acted: false, lastAct: null }));
    g.deck = C.shuffle(g, K.deck(52)); g.board = []; g.street = 'preflop';
    const alive = g.players.filter(p => !p.folded).length;
    for (let r = 0; r < 2; r++) for (let k = 1; k <= n(g); k++) { const p = g.players[(g.dealer + k) % n(g)]; if (!p.folded) p.cards.push(g.deck.pop()); }
    g.sbI = alive === 2 ? g.dealer : nextIdx(g, g.dealer, j => hasChips(g, j));
    g.bbI = nextIdx(g, g.sbI, j => hasChips(g, j));
    put(g.players[g.sbI], g.sb); put(g.players[g.bbI], g.bb);
    g.players[g.sbI].lastAct = { t: 'sb', n: g.players[g.sbI].bet }; g.players[g.bbI].lastAct = { t: 'bb', n: g.players[g.bbI].bet };
    g.bet = g.bb; g.minRaise = g.bb;
    C.log(g, `Hand ${g.hand}: ${g.players[g.dealer].name} has the button; ${g.players[g.sbI].name} posts ${g.sb}, ${g.players[g.bbI].name} posts ${g.bb}.`);
    g.turn = nextToAct(g, g.bbI);
    if (g.turn < 0) endStreet(g);
  }
  function endStreet(g) {
    g.players.forEach(p => { p.bet = 0; p.acted = false; if (!p.folded && !p.allIn) p.lastAct = null; });
    g.bet = 0; g.minRaise = g.bb;
    const canAct = inHand(g).filter(p => !p.allIn).length;
    if (g.street === 'river' || canAct <= 1) {           // no more betting: deal the rest and show down
      while (g.board.length < 5) g.board.push(g.deck.pop());
      return showdown(g);
    }
    g.street = STREETS[STREETS.indexOf(g.street) + 1];
    const k = g.street === 'flop' ? 3 : 1;
    for (let j = 0; j < k; j++) g.board.push(g.deck.pop());
    C.log(g, `${g.street[0].toUpperCase() + g.street.slice(1)}: ${g.board.map(K.label).join(' ')}.`);
    g.turn = nextToAct(g, g.dealer);
    if (g.turn < 0) endStreet(g);
  }
  // order for odd chips: seats starting left of the button
  const seatOrder = (g, ids) => ids.slice().sort((a, b) => ((a - g.dealer - 1 + n(g)) % n(g)) - ((b - g.dealer - 1 + n(g)) % n(g)));
  function showdown(g) {
    const shown = {}, hands = {};
    g.players.forEach((p, i) => { if (!p.folded) { hands[i] = evaluate(p.cards.concat(g.board)); shown[p.id] = { cards: p.cards.slice(), name: hands[i].name, text: describe(hands[i].rank) }; } });
    const result = [];
    for (const pot of pots(g.players)) {
      let best = null, win = [];
      for (const i of pot.eligible) { const c = best ? compare(hands[i].rank, best) : 1; if (c > 0) { best = hands[i].rank; win = [i]; } else if (c === 0) win.push(i); }
      win = seatOrder(g, win);
      const share = Math.floor(pot.amount / win.length); let odd = pot.amount - share * win.length;
      win.forEach(i => { g.players[i].chips += share + (odd > 0 ? 1 : 0); odd--; });
      result.push({ amount: pot.amount, winners: win.map(i => g.players[i].id), hand: hands[win[0]].name, eligible: pot.eligible.length });
      C.log(g, `${win.map(i => g.players[i].name).join(' and ')} ${win.length > 1 ? 'split' : 'wins'} ${result.length === 1 ? 'the pot' : 'a side pot'} of ${pot.amount} with ${hands[win[0]].name.toLowerCase()}.`);
    }
    g.last = { hand: g.hand, board: g.board.slice(), pots: result, shown, fold: false, won: wonBy(g, result) };
    endHand(g);
  }
  function foldWin(g) {
    const i = g.players.findIndex(p => !p.folded), w = g.players[i];
    const amount = g.players.reduce((s, p) => s + p.total, 0);
    w.chips += amount;
    g.last = { hand: g.hand, board: g.board.slice(), pots: [{ amount, winners: [w.id], hand: null }], shown: {}, fold: true, won: { [w.id]: amount } };
    C.log(g, `${w.name} wins ${amount} — everyone else folded.`);
    endHand(g);
  }
  // chips each winner took from the pots (same split as above: odd chips to the first winners)
  function wonBy(g, result) {
    const won = {};
    for (const pot of result) { const share = Math.floor(pot.amount / pot.winners.length); let odd = pot.amount - share * pot.winners.length; pot.winners.forEach(id => { won[id] = (won[id] || 0) + share + (odd > 0 ? 1 : 0); odd--; }); }
    return won;
  }
  function endHand(g) {
    g.players.forEach(p => { p.bet = 0; p.total = 0; });
    // busted this hand: whoever had fewer chips at the start of it places lower (pushed first)
    const bust = g.players.filter(p => p.chips === 0 && !g.out.includes(p.id));
    bust.sort((a, b) => (g.lastStart[a.id] || 0) - (g.lastStart[b.id] || 0)).forEach(p => { g.out.push(p.id); p.outHand = g.hand; C.log(g, `${p.name} is out of chips.`); });
    if (g.players.filter(p => p.chips > 0).length === 1) return finish(g);
    g.lastStart = Object.fromEntries(g.players.map(p => [p.id, p.chips]));
    g.street = 'end'; g.turn = -1;     // pause: the result stays on the table until `deal`
  }
  function finish(g) {
    g.phase = 'over'; g.street = null; g.turn = -1;
    const w = g.players.find(p => p.chips > 0);
    const order = [w.id].concat(g.out.slice().reverse());
    g.results = order.map((id, k) => { const p = g.players.find(q => q.id === id); return { id, name: p.name, place: k + 1, score: p.chips, detail: k === 0 ? `won all ${p.chips} chips` : `out in hand ${p.outHand || '?'}` }; });
    g.winner = w.id;
    g.resultText = `${w.name} wins all the chips!`;
    C.log(g, g.resultText);
  }

  // in the pause between hands the first player is the one to deal (in node bot games; the host's page deals in the browser)
  const actors = g => g.phase !== 'play' ? [] : g.street === 'end' ? [g.players[0].id] : g.turn >= 0 ? [g.players[g.turn].id] : [];
  const LABEL = { sb: 'SB', bb: 'BB', fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise to', allin: 'All-in' };
  const actLabel = a => a ? LABEL[a.t] + (a.n && a.t !== 'fold' && a.t !== 'check' ? ' ' + a.n : '') : '';
  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    if (a.type === 'deal') { if (g.street !== 'end') throw new Error('The hand is still running'); C.player(g, pid); newHand(g); g.seq++; return; }
    if (g.street === 'end') newHand(g);     // an action in the pause deals first (records from before the pause)
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (i !== g.turn) throw new Error('Not your turn');
    const toCall = g.bet - p.bet;
    switch (a.type) {
      case 'fold': p.folded = true; p.lastAct = { t: 'fold' }; C.log(g, `${p.name} folds.`); break;
      case 'check': if (toCall > 0) throw new Error(`Call ${toCall}, raise or fold`); p.lastAct = { t: 'check' }; C.log(g, `${p.name} checks.`); break;
      case 'call': {
        if (toCall <= 0) throw new Error('Nothing to call: check');
        const paid = put(p, toCall); p.lastAct = { t: p.allIn ? 'allin' : 'call', n: p.allIn ? p.bet : paid };
        C.log(g, `${p.name} calls ${paid}${p.allIn ? ' (all-in)' : ''}.`); break;
      }
      case 'raise': case 'allin': {
        const max = p.bet + p.chips, to = a.type === 'allin' ? max : Math.floor(+a.to);
        if (a.type === 'allin' && max <= g.bet) { const paid = put(p, toCall); p.lastAct = { t: 'allin', n: p.bet }; C.log(g, `${p.name} calls ${paid} (all-in).`); break; }
        if (p.acted) throw new Error('The betting was not reopened: call or fold');
        if (!g.players.some((q, k) => k !== i && !q.folded && !q.allIn)) throw new Error('Everyone else is all-in: call or fold');
        if (!(to > g.bet)) throw new Error(`Raise above ${g.bet}`);
        if (to > max) throw new Error(`You only have ${max}`);
        if (to < g.bet + g.minRaise && to < max) throw new Error(`${g.bet ? 'Raise' : 'Bet'} at least to ${g.bet + g.minRaise} (or all-in)`);
        const size = to - g.bet, opening = g.bet === 0;
        put(p, to - p.bet);
        if (size >= g.minRaise) { g.minRaise = size; g.players.forEach(q => { if (q !== p) q.acted = false; }); }
        g.bet = to; p.lastAct = { t: p.allIn ? 'allin' : opening ? 'bet' : 'raise', n: to };
        C.log(g, `${p.name} ${opening ? 'bets' : 'raises to'} ${to}${p.allIn ? ' (all-in)' : ''}.`); break;
      }
      default: throw new Error('Unknown action');
    }
    p.acted = true;
    if (inHand(g).length === 1) foldWin(g);
    else { const nt = nextToAct(g, i); if (nt >= 0) g.turn = nt; else endStreet(g); }
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over', pause = g.phase === 'play' && g.street === 'end', me = g.players.find(p => p.id === pid);
    const shown = (pause || over) && g.last ? g.last.shown : {};
    // pots already collected in the middle (this round's bets still sit in front of the players)
    const collected = pause || over ? [] : pots(g.players.map(p => ({ total: p.total - p.bet, folded: p.folded }))).map(x => ({ amount: x.amount, players: x.eligible.length }));
    const you = me && g.phase === 'play' && g.players[g.turn] === me ? {
      toCall: Math.min(g.bet - me.bet, me.chips), canRaise: !me.acted && me.bet + me.chips > g.bet && g.players.some(q => q !== me && !q.folded && !q.allIn),
      minTo: Math.min(g.bet + g.minRaise, me.bet + me.chips), maxTo: me.bet + me.chips } : null;
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: pause ? [] : actors(g), pause, turn: g.players[g.turn] ? g.players[g.turn].id : null, pots: collected, hand: g.hand, street: g.street, board: g.board, bet: g.bet, minRaise: g.minRaise,
      sb: g.sb, bb: g.bb, dealer: g.players[g.dealer] ? g.players[g.dealer].id : null, sbId: g.players[g.sbI] ? g.players[g.sbI].id : null, bbId: g.players[g.bbI] ? g.players[g.bbI].id : null,
      pot: g.players.reduce((s, p) => s + p.total, 0), last: g.last, you, out: g.out,
      nextBlinds: g.options.blinds ? { inHands: g.options.blinds - ((g.hand - 1) % g.options.blinds) } : null,
      players: g.players.map(p => Object.assign(C.pub(p), { chips: p.chips, bet: p.bet, total: p.total, folded: p.folded, allIn: p.allIn, count: p.cards.length, lastAct: p.lastAct || null, act: actLabel(p.lastAct), cards: p.id === pid || shown[p.id] ? p.cards : null })),
    };
  }
  return { actLabel, describe, OPTIONS, MIN_PLAYERS, MAX_PLAYERS, LEVELS, newGame, addPlayer, start, act, view, actors, rematch, evaluate, compare, pots, blinds };
})();
if (typeof module !== 'undefined') module.exports = Engine;
