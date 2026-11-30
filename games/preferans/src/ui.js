// Preferans page (uses shared/shell, shared/cardui trick table). Bid grid, discard + contract, whist buttons in the
// side panel; the score sheet (pulka / mountain / whists) under the table.
let psel = new Set(), pcontract = null;
const meI = () => V.players.findIndex(p => p.id === V.me);
const bn = b => b ? Engine.bidName(b) : '—';
const SUITS5 = ['S', 'C', 'D', 'H', 'N'], SYM5 = { S: '♠', C: '♣', D: '♦', H: '♥', N: 'NT' };
const ctrlSeat = () => V.phase === 'play' ? (V.turnSeat === V.open ? V.whist.findIndex(w => w === 'whist') : V.turnSeat) : -1;
const playingSeat = () => V.phase === 'play' && ctrlSeat() === meI() ? V.turnSeat : -1;   // the seat whose cards I play now
function legalNowP() { const s = playingSeat(); return s >= 0 && V.players[s].hand ? Engine.legal(V, V.players[s].hand) : []; }
function playCardP(c) {
  if (V.phase === 'discard' && V.declarer === meI()) { if (psel.has(c)) psel.delete(c); else if (psel.size < 2) psel.add(c); else toast('Discard exactly 2 cards', true); render(); return; }
  const s = playingSeat(); if (s < 0) return;
  if (!V.players[s].hand.includes(c)) return;
  if (!legalNowP().includes(c)) { const l = Engine.ledSuit(V); toast(V.players[s].hand.some(x => x[1] === l) ? `Follow suit: ${Cards.SUIT_NAME[l]}` : 'You must trump', true); return; }
  send({ type: 'play', card: c });
}
function seatHtml(p, k) {
  const role = k === V.declarer ? (V.contract ? `declarer · ${bn(V.contract)}` : 'declarer') : V.whist[k] ? V.whist[k] : V.bids[k] ? bn(V.bids[k]) : '';
  const cards = p.open && p.hand ? `<div class="pfopen">${Cards.sort(p.hand).map(c => CardUI.card(c, { size: 34, animate: false, data: { card: c }, cls: playingSeat() === k && legalNowP().includes(c) ? 'click hint' : '' })).join('')}</div>` : CardUI.backs(p.count, 12);
  return `<div class="seat ${V.actors.includes(p.id) || (V.phase === 'play' && V.turnSeat === k) ? 'turn' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}${k === V.dealer ? ' · dealer' : ''}</span>${cards}<span>${esc(role)}${V.phase === 'play' ? ` · tricks ${V.taken[k]}` : ''}</span></div>`;
}
const GAME = {
  sandboxBots: 2,
  botMs: 800,
  rules: `<p><b>Preferans, Sochi rules.</b> 3 players, 32 cards (7 to ace). 10 cards each, 2 in the talon.</p>
  <p><b>Bidding</b> starts left of the dealer. Bids from low to high: 6♠ 6♣ 6♦ 6♥ 6NT 7♠ … 8NT, <b>misère</b>, 9♠ … 10NT. Each bid must be higher; a pass is final. Misère can only be your first bid, and after it you can only pass.</p>
  <p><b>Contract:</b> the winner takes the talon (shown to all), discards 2 cards and names a contract at least as high as the bid (the suit is trump; NT = no trumps). The other two say <b>whist</b> (play against it) or <b>pass</b>. Both pass → the contract counts as made. One whists → <b>open whist</b>: the passer's cards are laid open and the whister plays them.</p>
  <p><b>Misère:</b> the winner takes the talon unseen, discards 2 and must take <i>no</i> tricks. The defenders' cards are open.</p>
  <p><b>Raspasy</b> (everyone passes): take as few tricks as you can. In the first two tricks a talon card is turned and sets the suit; if nobody has it, nobody takes the trick.</p>
  <p><b>Play:</b> the elder hand (left of the dealer) leads. Follow suit; if you can't, you must trump; otherwise play anything.</p>
  <p><b>Scoring:</b> game values 6 = 2, 7 = 4, 8 = 6, 9 = 8, 10 = 10, misère = 10. Made → <b>pulka</b> (pool) + value. Failed → <b>mountain</b> + value per missing trick, and each whister gets the same in whists as consolation. Whists: each whister writes value × own tricks on the declarer (open whist: all defenders' tricks). Defenders must take 4 tricks against 6, 2 against 7, 1 against 8 or 9 (no whist on 10); a whister below their half writes the shortfall × value into the mountain. Misère failed: 10 per trick into the mountain. Raspasy: 1 per trick into the mountain; no tricks = pulka + 1. A full pulka takes no more: the excess cuts your mountain, then becomes whists on the others.</p>
  <p><b>End:</b> when every pulka is full. Mountains are compared with their average (10 whists per point); the final score is whists won minus whists lost plus that.</p>`,
  resultCols: [['Place', r => r.place], ['Score', r => (r.score > 0 ? '+' : '') + r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => { const k = V.players.indexOf(p); return (V.settle[k] > 0 ? '+' : '') + V.settle[k]; },
  playerStats(p) {
    const k = V.players.indexOf(p), b = [];
    if (V.actors.includes(p.id)) b.push(`<span class="badge hl">${V.phase === 'bid' ? 'bidding' : V.phase === 'whist' ? 'whist?' : V.phase === 'discard' ? 'discarding' : 'to play'}</span>`);
    b.push(`<span class="badge">pulka ${V.pulka[k]}/${V.options.pool}</span>`);
    if (V.gora[k]) b.push(`<span class="badge off">mountain ${V.gora[k]}</span>`);
    return b.join('');
  },
  banner(V) {
    const mine = isMine();
    if (V.phase === 'bid') return mine ? { text: V.high ? `Bid higher than ${bn(V.high)} — or pass` : 'Your bid — or pass', mine } : { text: `${pname(V.turn)} is bidding…` };
    if (V.phase === 'discard') return mine ? { text: V.mode === 'misere' ? 'Misère: discard 2 cards' : 'Discard 2 cards and name your contract', mine } : { text: `${pname(V.turn)} takes the talon and discards…` };
    if (V.phase === 'whist') return mine ? { text: `${pname(V.players[V.declarer].id)} plays ${bn(V.contract)}: whist or pass?`, mine } : { text: `${pname(V.turn)}: whist or pass…` };
    if (V.phase !== 'play') return { text: '' };
    const s = playingSeat();
    if (s >= 0) return { text: s === meI() ? (V.mode === 'raspasy' ? 'Your turn — take as few tricks as you can' : 'Your turn') : `Play for ${V.players[s].name} (open hand)`, mine: true };
    return { text: `${V.players[V.turnSeat].name} to play…` };
  },
  table(V, el) {
    const n = 3, mi = meI(), posOf = k => CardUI.seatPos((k - mi + n) % n, n);
    const seats = V.players.map((p, k) => ({ p, k })).filter(x => x.k !== mi).map(({ p, k }) => ({ pos: posOf(k), html: seatHtml(p, k) }));
    let plays = [], note = '';
    if (V.trick.length) plays = V.trick.map(x => ({ pos: posOf(x.p), card: x.c }));
    else if (V.lastTrick && V.phase === 'play' && V.tricks > 0) { plays = V.lastTrick.plays.map(x => ({ pos: posOf(x.p), card: x.c, win: x.p === V.lastTrick.winner })); note = V.lastTrick.winner >= 0 ? `Last trick: ${esc(V.players[V.lastTrick.winner].name)}` : 'Last trick: nobody'; }
    if (V.mode === 'raspasy' && V.phase === 'play' && V.tricks < 2 && V.talon && V.talon[V.tricks]) plays.push({ pos: 'N', card: V.talon[V.tricks] });
    const what = V.phase === 'bid' ? `Bidding · highest: ${bn(V.high)}` : V.mode === 'raspasy' ? `Raspasy · trick ${Math.min(10, V.tricks + 1)}/10` : V.contract ? `${esc(V.players[V.declarer].name)} plays ${bn(V.contract)}${V.contract !== 'M' && Engine.trumpOf(V.contract) ? ` · trump ${Cards.SYM[Engine.trumpOf(V.contract)]}` : V.contract === 'M' ? '' : ' · no trumps'}` : V.declarer >= 0 ? `${esc(V.players[V.declarer].name)} wins the bidding with ${bn(V.high)}` : '';
    const talon = V.talon && V.mode !== 'raspasy' ? `<span class="pftal">talon ${V.talon.map(c => CardUI.card(c, { size: 30, animate: false })).join('')}</span>` : '';
    const sheet = `<table class="pfsheet"><tr><th></th><th>Pulka</th><th>Mountain</th>${V.players.map(p => `<th>Whists on ${esc(p.name)}</th>`).join('')}<th>Now</th></tr>
      ${V.players.map((p, k) => `<tr class="${k === mi ? 'me' : ''}"><th>${esc(p.name)}</th><td>${V.pulka[k]}/${V.options.pool}</td><td>${V.gora[k]}</td>${V.players.map((q, j) => `<td>${j === k ? '·' : V.whists[k][j]}</td>`).join('')}<td><b>${V.settle[k] > 0 ? '+' : ''}${V.settle[k]}</b></td></tr>`).join('')}</table>`;
    const lh = V.lastHand ? `<div class="pfnote">Hand ${V.lastHand.hand}: ${V.lastHand.lines.map(esc).join(' · ')}</div>` : '';
    el.innerHTML = `<div class="pfinfo">Hand ${V.hand} · ${what} ${talon}</div>` + CardUI.trickTable(seats, plays, 't' + V.hand + '.' + V.tricks) + `<div class="pfnote">${note}</div>${lh}${sheet}`;
    CardUI.onCard(el.querySelector('.tt'), playCardP);
  },
  hand(V, el) {
    const mi = meI(), p = V.players[mi]; if (!p || !p.hand) { el.innerHTML = ''; return; }
    const discarding = V.phase === 'discard' && V.declarer === mi;
    if (!discarding) psel.clear();
    [...psel].forEach(c => { if (!p.hand.includes(c)) psel.delete(c); });
    const ok = new Set(playingSeat() === mi ? legalNowP() : []);
    const tr = V.contract && V.contract !== 'M' ? Engine.trumpOf(V.contract) : null;
    el.innerHTML = `<div><h4>Your hand${V.phase === 'play' ? ` · tricks ${V.taken[mi]}` : ''}${V.discard ? ` · discarded ${V.discard.map(Cards.label).join(' ')}` : ''}</h4>${CardUI.hand(Cards.sort(p.hand, { trump: tr, suits: ['S', 'C', 'D', 'H'] }), { selected: psel, clickable: c => discarding || ok.has(c), dim: c => playingSeat() === mi && !ok.has(c), key: 'h' + V.hand, spread: 12 })}</div>`;
    CardUI.onCard(el, playCardP);
  },
  actions(V, el) {
    const mi = meI();
    if (V.phase === 'bid' && isMine()) {
      const hi = V.high ? Engine.rank(V.high) : -1, myBid = V.bids[mi];
      const cell = b => { const ok = Engine.rank(b) > hi && myBid !== 'M' && (b !== 'M' || myBid === null); return `<button data-bid="${b}" ${ok ? '' : 'disabled'} class="${b.slice(-1) === 'H' || b.slice(-1) === 'D' ? 'red' : ''}">${b === 'M' ? 'Misère' : b.replace(/[SCDHN]$/, x => SYM5[x])}</button>`; };
      const rows = [6, 7, 8].map(l => SUITS5.map(s => cell(l + s)).join('')).join('') + `<div class="mis">${cell('M')}</div>` + [9, 10].map(l => SUITS5.map(s => cell(l + s)).join('')).join('');
      el.innerHTML = `<div class="pfbids">${rows}</div><button id="pfPass">Pass</button>`;
      el.querySelectorAll('[data-bid]').forEach(b => b.onclick = () => send({ type: 'bid', bid: b.dataset.bid }));
      $('pfPass').onclick = () => send({ type: 'pass' });
      return;
    }
    if (V.phase === 'discard' && V.declarer === mi) {
      const hi = Engine.rank(V.high);
      if (V.mode !== 'misere' && (!pcontract || Engine.rank(pcontract) < hi)) pcontract = V.high;
      const opts = V.mode === 'misere' ? '' : `<div class="note" style="margin:0">Contract (at least ${bn(V.high)}):</div><div class="pfbids">${V.bidsList.filter(b => b !== 'M' && Engine.rank(b) >= hi).map(b => `<button data-ct="${b}" class="${b === pcontract ? 'on' : ''} ${b.slice(-1) === 'H' || b.slice(-1) === 'D' ? 'red' : ''}">${b.replace(/[SCDHN]$/, x => SYM5[x])}</button>`).join('')}</div>`;
      el.innerHTML = `<div>Select 2 cards to discard (${psel.size}/2).</div>${opts}<button class="primary" id="pfDisc" ${psel.size === 2 ? '' : 'disabled'}>Discard${V.mode === 'misere' ? ' — play misère' : ` — play ${bn(pcontract)}`}</button>`;
      el.querySelectorAll('[data-ct]').forEach(b => b.onclick = () => { pcontract = b.dataset.ct; render(); });
      $('pfDisc').onclick = () => { const cards = [...psel]; psel.clear(); send(V.mode === 'misere' ? { type: 'discard', cards } : { type: 'discard', cards, contract: pcontract }); };
      return;
    }
    if (V.phase === 'whist' && isMine()) {
      const L = parseInt(V.contract, 10);
      el.innerHTML = `<div>${esc(V.players[V.declarer].name)} plays <b>${bn(V.contract)}</b>. Defenders need ${Engine.DUTY[L]} trick${Engine.DUTY[L] === 1 ? '' : 's'} together.</div><div class="row2"><button class="primary" id="pfWhist">Whist</button><button id="pfPassW">Pass</button></div>`;
      $('pfWhist').onclick = () => send({ type: 'whist' });
      $('pfPassW').onclick = () => send({ type: 'pass' });
      return;
    }
    el.innerHTML = `<div class="note" style="margin:0">${playingSeat() >= 0 ? 'Click a highlighted card to play it.' : esc($('banner').textContent)}</div>`;
  },
};
