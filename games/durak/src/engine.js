// Durak (2–6 players), 36-card deck. Default: podkidnoy (throw-in). Option: perevodnoy (transfers).
// Pure, host-authoritative engine on shared/core.js + shared/cards.js. view() hides other players' hands.
//
// A bout: the main attacker leads 1+ cards of one rank. The defender beats each card with a higher card of
// the same suit, or with a trump (a trump only by a higher trump). Every other player may throw in cards of a
// rank already on the table, as long as the table has at most 6 attack cards and the unbeaten cards never
// outnumber the defender's hand. The defender may instead take all the cards. Perevodnoy: before beating any
// card, the defender may pass the attack on by adding a card of the same rank (the next player must be able to
// cover all of them). When everything is beaten and every attacker says "done", the cards are discarded and
// the defender attacks next; if the defender took, the player after them attacks.
// Refill after each bout: main attacker first, then the others in turn, the defender last, up to 6 each.
// Once the talon is empty, players with no cards are out (safe). The last player holding cards is the durak.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 6, HAND = 6, MAX_TABLE = 6;
  const OPTIONS = [{ key: 'variant', label: 'Variant', values: [['podkidnoy', 'Podkidnoy', 'Throw in cards of the same rank'], ['perevodnoy', 'Perevodnoy', 'Also pass the attack on with a card of the same rank']] }];

  const newGame = options => C.base(OPTIONS, options, { talon: [], trump: null, discard: [], table: [], attacker: 0, defender: 1, taking: false, passed: {}, out: [], bout: 0 });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ hand: [] }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // ---- helpers ----
  const tsuit = g => g.trump[1];
  // does card d beat card a?
  function beats(g, d, a) {
    if (d[1] === a[1]) return K.value(d) > K.value(a);
    return d[1] === tsuit(g) && a[1] !== tsuit(g);
  }
  const active = (g, i) => !g.out.includes(g.players[i].id);
  const activeCount = g => g.players.filter((p, i) => active(g, i)).length;
  function nextActive(g, i) { const n = g.players.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (active(g, j)) return j; } return i; }
  const unbeaten = g => g.table.filter(t => !t.d).length;
  const tableRanks = g => new Set([].concat(...g.table.map(t => [t.a[0]].concat(t.d ? [t.d[0]] : []))));
  const def = g => g.players[g.defender];
  // players who may still throw in this bout: everyone active except the defender, with cards
  const throwers = g => g.players.filter((p, i) => i !== g.defender && active(g, i) && p.hand.length);
  function has(p, cards) { const h = p.hand.slice(); return cards.every(c => { const k = h.indexOf(c); if (k < 0) return false; h.splice(k, 1); return true; }); }
  function take(p, cards) { cards.forEach(c => p.hand.splice(p.hand.indexOf(c), 1)); }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    g.talon = C.shuffle(g, K.deck(36));
    g.trump = g.talon[0];             // the bottom card, face up: drawn last (with 6 players it is dealt to the last player)
    for (let r = 0; r < HAND; r++) g.players.forEach(p => p.hand.push(g.talon.pop()));
    // the player with the lowest trump attacks first (else a random player)
    let first = -1, low = 99;
    g.players.forEach((p, i) => p.hand.forEach(c => { if (c[1] === tsuit(g) && K.value(c) < low) { low = K.value(c); first = i; } }));
    if (first < 0) first = C.randInt(g, g.players.length);
    g.attacker = first; g.defender = nextActive(g, first);
    g.phase = 'play'; g.bout = 1;
    C.log(g, `Trump: ${K.label(g.trump)}. ${g.players[first].name} attacks first${low < 99 ? ' (lowest trump)' : ''}.`);
  }

  // who has to act now
  function actors(g) {
    if (g.phase !== 'play') return [];
    if (!g.table.length) return [g.players[g.attacker].id];
    if (!g.taking && unbeaten(g)) return [def(g).id];
    return throwers(g).filter(p => !g.passed[p.id]).map(p => p.id);
  }
  // can these cards be added to the table now (throw-in limits)?
  function canAdd(g, n) { return g.table.length + n <= MAX_TABLE && unbeaten(g) + n <= def(g).hand.length; }

  function endBout(g) {
    const d = def(g), took = g.taking;
    const cards = [].concat(...g.table.map(t => [t.a].concat(t.d ? [t.d] : [])));
    if (took) { d.hand.push(...cards); C.log(g, `${d.name} takes ${cards.length} card${cards.length > 1 ? 's' : ''}.`); }
    else { g.discard.push(...cards); C.log(g, `Beaten off — ${cards.length} cards to the discard pile.`); }
    g.table = []; g.taking = false; g.passed = {};
    // refill: main attacker, the others in turn order, defender last
    const order = [g.attacker]; for (let i = nextActive(g, g.attacker); i !== g.attacker; i = nextActive(g, i)) if (i !== g.defender) order.push(i);
    order.push(g.defender);
    order.forEach(i => { const p = g.players[i]; while (p.hand.length < HAND && g.talon.length) p.hand.push(g.talon.pop()); });
    // with the talon empty, players with no cards are out (in turn order from the attacker)
    if (!g.talon.length) for (let k = 0, i = g.attacker; k < g.players.length; k++, i = (i + 1) % g.players.length) {
      const p = g.players[i]; if (active(g, i) && !p.hand.length) { g.out.push(p.id); C.log(g, `${p.name} is out of cards — safe!`); }
    }
    if (activeCount(g) <= 1) return finish(g);
    // next bout
    const di = g.defender;
    g.attacker = took ? nextActive(g, di) : (active(g, di) ? di : nextActive(g, di));
    g.defender = nextActive(g, g.attacker);
    g.bout++;
  }
  function finish(g) {
    g.phase = 'over';
    const loser = g.players.find((p, i) => active(g, i));
    g.durak = loser ? loser.id : null;
    g.results = g.out.map((id, k) => { const p = g.players.find(q => q.id === id); return { id, name: p.name, place: k + 1, score: 0, detail: 'safe' }; });
    if (loser) g.results.push({ id: loser.id, name: loser.name, place: g.players.length, score: -1, detail: `durak (${loser.hand.length} cards left)` });
    g.winner = g.out[0] || null;
    g.resultText = loser ? `${loser.name} is the durak!` : 'A draw — nobody is the durak.';
    C.log(g, g.resultText);
  }
  function afterChange(g) { g.passed = {}; }
  function maybeEnd(g) {
    if (!g.table.length) return;
    if (!g.taking && unbeaten(g)) return;
    if (throwers(g).every(p => g.passed[p.id])) endBout(g);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (!active(g, i)) throw new Error('You are out of this game');
    const cards = Array.isArray(a.cards) ? a.cards : (a.card ? [a.card] : []);
    switch (a.type) {
      case 'attack': {
        if (i !== g.attacker || g.table.length) throw new Error('Not your attack');
        if (!cards.length || !has(p, cards)) throw new Error('Choose cards from your hand');
        if (new Set(cards.map(c => c[0])).size !== 1) throw new Error('Attack with cards of one rank');
        if (!canAdd(g, cards.length)) throw new Error(`Too many cards: the defender holds ${def(g).hand.length}`);
        take(p, cards); cards.forEach(c => g.table.push({ a: c, d: null, by: pid }));
        C.log(g, `${p.name} attacks ${def(g).name} with ${cards.map(K.label).join(' ')}.`);
        afterChange(g); break;
      }
      case 'throw': {
        if (!g.table.length) throw new Error('Nothing to throw in on yet');
        if (i === g.defender) throw new Error('The defender cannot throw in');
        if (!cards.length || !has(p, cards)) throw new Error('Choose cards from your hand');
        const ranks = tableRanks(g); if (!cards.every(c => ranks.has(c[0]))) throw new Error('Only ranks already on the table');
        if (!canAdd(g, cards.length)) throw new Error('No room: at most 6 cards, and no more unbeaten cards than the defender holds');
        take(p, cards); cards.forEach(c => g.table.push({ a: c, d: null, by: pid }));
        C.log(g, `${p.name} throws in ${cards.map(K.label).join(' ')}.`);
        afterChange(g); break;
      }
      case 'beat': {
        if (i !== g.defender || g.taking) throw new Error('Not your defence');
        const t = g.table[a.attack | 0], c = cards[0];
        if (!t || t.d) throw new Error('Choose an unbeaten card');
        if (!c || !has(p, [c])) throw new Error('Choose a card from your hand');
        if (!beats(g, c, t.a)) throw new Error(`${K.label(c)} does not beat ${K.label(t.a)}`);
        take(p, [c]); t.d = c;
        C.log(g, `${p.name} beats ${K.label(t.a)} with ${K.label(c)}.`);
        afterChange(g); break;
      }
      case 'transfer': {
        if (g.options.variant !== 'perevodnoy') throw new Error('Transfers are off (podkidnoy)');
        if (i !== g.defender || g.taking) throw new Error('Not your defence');
        if (!g.table.length || g.table.some(t => t.d)) throw new Error('You can only pass the attack on before beating anything');
        const c = cards[0];
        if (!c || !has(p, [c])) throw new Error('Choose a card from your hand');
        if (g.table.some(t => t.a[0] !== c[0])) throw new Error('Pass it on with a card of the same rank');
        const ni = nextActive(g, i);   // heads-up, that is the attacker, who then defends
        if (g.players[ni].hand.length < g.table.length + 1) throw new Error(`${g.players[ni].name} cannot cover ${g.table.length + 1} cards`);
        if (g.table.length + 1 > MAX_TABLE) throw new Error('At most 6 cards');
        take(p, [c]); g.table.push({ a: c, d: null, by: pid });
        g.attacker = i; g.defender = ni;
        C.log(g, `${p.name} passes the attack on with ${K.label(c)} — ${g.players[ni].name} defends now.`);
        afterChange(g); break;
      }
      case 'take': {
        if (i !== g.defender || g.taking) throw new Error('Not your defence');
        if (!g.table.length) throw new Error('Nothing to take');
        g.taking = true;
        C.log(g, `${p.name} takes the cards (others may still throw in).`);
        afterChange(g); break;
      }
      case 'pass': {
        if (i === g.defender || !g.table.length) throw new Error('Nothing to pass on');
        if (!g.taking && unbeaten(g)) throw new Error('Wait for the defence');
        g.passed[pid] = true;
        break;
      }
      default: throw new Error('Unknown action');
    }
    maybeEnd(g);
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), trump: g.trump, talon: g.talon.length, discard: g.discard.length, table: g.table, taking: g.taking, passed: g.passed,
      attacker: g.players[g.attacker] ? g.players[g.attacker].id : null, defender: g.players[g.defender] ? g.players[g.defender].id : null, out: g.out, durak: g.durak || null, bout: g.bout,
      players: g.players.map(p => Object.assign(C.pub(p), { count: p.hand.length, hand: p.id === pid || over ? p.hand : null })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, HAND, MAX_TABLE, newGame, addPlayer, start, act, view, actors, rematch, beats, canAdd, tableRanks };
})();
if (typeof module !== 'undefined') module.exports = Engine;
