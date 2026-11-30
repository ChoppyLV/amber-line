// Texas Hold'em page (uses shared/shell, shared/cardui). Seats with chips/bets, board + pot in the middle,
// the last hand's showdown, your hole cards; fold / check / call / raise (slider + quick sizes) in the side panel.
let raiseTo = null, raiseSeq = -1;
const meH = () => V.players.find(p => p.id === V.me);
const chip = n => `<span class="hechip">${n}</span>`;
function seatBadges(p) {
  const b = [];
  if (p.id === V.dealer) b.push('<span class="hebtn">D</span>');
  if (p.id === V.sbId) b.push('<span class="badge">SB</span>');
  if (p.id === V.bbId) b.push('<span class="badge">BB</span>');
  return b.join('');
}
const GAME = {
  sandboxBots: 3,
  botMs: 900,
  rules: `<p><b>Goal:</b> win all the chips. No money — chips only.</p>
  <p><b>Each hand:</b> the button (D) moves one seat. The next two players post the <b>small</b> and <b>big blind</b> (heads-up: the button posts the small blind). Everyone gets 2 hole cards that only they see.</p>
  <p><b>Betting rounds:</b> before the flop, after the <b>flop</b> (3 shared cards), the <b>turn</b> (1) and the <b>river</b> (1). On your turn: <b>fold</b>, <b>check</b> (if nothing to call), <b>call</b>, or <b>bet/raise</b>. No limit: a raise must be at least the size of the last raise (the big blind when opening) — or all-in for less. An all-in that is less than a full raise does not let players who already acted raise again.</p>
  <p><b>Showdown:</b> the best five cards from your 2 hole cards and the 5 board cards win. Ranks, high to low: straight flush, four of a kind, full house, flush, straight (A-2-3-4-5 is the lowest), three of a kind, two pair, pair, high card. Ties split the pot; an odd chip goes to the first winner left of the button.</p>
  <p><b>Side pots:</b> an all-in player can only win as much from each opponent as they put in; the rest forms a side pot for the others.</p>
  <p><b>Out:</b> lose all your chips. Blinds go up every few hands (lobby option).</p>`,
  resultCols: [['Place', r => r.place], ['Chips', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.chips,
  playerStats(p) {
    if (V.out.includes(p.id)) return '<span class="badge off">out</span>';
    const b = [seatBadges(p)];
    if (V.phase === 'play' && p.id === V.turn) b.push('<span class="badge hl">to act</span>');
    if (p.folded) b.push('<span class="badge">folded</span>'); else if (p.allIn) b.push('<span class="badge off">all-in</span>');
    if (p.bet) b.push(`<span class="badge">bet ${p.bet}</span>`);
    return b.join('');
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: V.you.toCall ? `${V.you.toCall} to call — call, raise or fold` : 'Check or bet', mine: true };
    const m = meH();
    return { text: `${pname(V.turn)} to act…${m && m.folded && !V.out.includes(m.id) ? ' (you folded this hand)' : ''}` };
  },
  table(V, el) {
    const others = V.players.filter(p => p.id !== V.me);
    const seat = p => {
      const out = V.out.includes(p.id);
      const cards = out ? '<span class="heout">out</span>' : p.folded ? '<span class="hefold">folded</span>' : `<span class="hebacks">${CardUI.card(null, { back: true })}${CardUI.card(null, { back: true })}</span>`;
      return `<div class="seat hseat ${V.actors.includes(p.id) ? 'turn' : ''} ${p.folded || out ? 'dimseat' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)} ${seatBadges(p)}</span>${cards}<span>${chip(p.chips)}${p.allIn && !out ? ' <b class="heall">all-in</b>' : ''}</span>${p.bet ? `<span class="hebet">bet ${p.bet}</span>` : '<span class="hebet"> </span>'}</div>`;
    };
    const board = `<div class="heboard">${[0, 1, 2, 3, 4].map(k => V.board[k] ? CardUI.card(V.board[k], { key: 'b' + V.hand }) : '<div class="card heslot"></div>').join('')}</div>`;
    const pot = `<div class="hepot">Pot ${chip(V.pot)}<small>hand ${V.hand} · ${V.street || ''} · blinds ${V.sb}/${V.bb}${V.nextBlinds ? ` · up in ${V.nextBlinds.inHands} hand${V.nextBlinds.inHands === 1 ? '' : 's'}` : ''}</small></div>`;
    let last = '';
    if (V.last) {
      const L = V.last;
      last = `<div class="helast"><div class="cap">Hand ${L.hand}: ${L.pots.map((p, k) => `${p.winners.map(id => `<b>${esc(pname(id))}</b>`).join(' and ')} ${p.winners.length > 1 ? 'split' : 'won'} ${k ? 'a side pot of' : ''} ${p.amount}${p.hand ? ' with ' + esc(p.hand.toLowerCase()) : ' (everyone else folded)'}`).join('; ')}</div>
        ${Object.keys(L.shown).length ? `<div class="heshown">${L.board.length ? `<span class="hb">${L.board.map(c => CardUI.card(c, { size: 30, animate: false })).join('')}</span>` : ''}${Object.entries(L.shown).map(([id, s]) => `<span class="hs ${L.pots.some(p => p.winners.includes(id)) ? 'win' : ''}"><span class="nm">${esc(pname(id))}</span>${s.cards.map(c => CardUI.card(c, { size: 30, animate: false })).join('')}<small>${esc(s.name)}</small></span>`).join('')}</div>` : ''}</div>`;
    }
    el.innerHTML = `<div class="seats">${others.map(seat).join('')}</div><div class="hemid">${board}${pot}</div>${last}`;
  },
  hand(V, el) {
    const p = meH(); if (!p) { el.innerHTML = ''; return; }
    if (V.out.includes(p.id)) { el.innerHTML = '<div class="note" style="margin:0">You are out of chips — watching the rest of the game.</div>'; return; }
    const best = p.cards && p.cards.length && V.board.length >= 3 ? Engine.evaluate(p.cards.concat(V.board)).name : '';
    el.innerHTML = `<div><h4>Your cards ${seatBadges(p)}</h4>${p.cards && p.cards.length ? `<div class="cards-row">${p.cards.map(c => CardUI.card(c, { key: 'm' + V.hand, size: 72, cls: p.folded ? 'dim' : '' })).join('')}</div>` : ''}</div>
      <div class="hemine">${chip(p.chips)} chips${p.bet ? ` · bet ${p.bet}` : ''}${p.allIn ? ' · <b class="heall">all-in</b>' : ''}${p.folded ? ' · folded' : ''}${best && !p.folded ? `<div class="hebest">${esc(best)}</div>` : ''}</div>`;
  },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    const y = V.you;
    if (raiseSeq !== V.seq || raiseTo === null) { raiseTo = y.minTo; raiseSeq = V.seq; }
    raiseTo = Math.max(y.minTo, Math.min(y.maxTo, raiseTo));
    const word = V.bet ? 'Raise to' : 'Bet';
    const quick = [['Min', y.minTo], ['½ pot', V.bet + Math.round((V.pot + y.toCall) / 2)], ['Pot', V.bet + V.pot + y.toCall], ['All-in', y.maxTo]];
    el.innerHTML = `<div class="heacts">
      <div class="row">${y.toCall ? '<button id="hFold">Fold</button>' : ''}${y.toCall ? `<button class="primary" id="hCall">Call ${y.toCall}${y.toCall >= meH().chips ? ' (all-in)' : ''}</button>` : '<button class="primary" id="hCheck">Check</button>'}</div>
      ${y.canRaise ? `<div class="raise"><div class="qs">${quick.map(([l, v]) => `<button data-to="${Math.max(y.minTo, Math.min(y.maxTo, v))}">${l}</button>`).join('')}</div>
        <input type="range" id="hRange" min="${y.minTo}" max="${y.maxTo}" step="1" value="${raiseTo}">
        <button id="hRaise">${raiseTo >= y.maxTo ? 'All-in ' + y.maxTo : word + ' ' + raiseTo}</button></div>` : (y.toCall && meH().chips > y.toCall ? '<div class="note" style="margin:0">You cannot raise now (only call or fold).</div>' : '')}
      </div>`;
    if ($('hFold')) $('hFold').onclick = () => send({ type: 'fold' });
    if ($('hCall')) $('hCall').onclick = () => send({ type: 'call' });
    if ($('hCheck')) $('hCheck').onclick = () => send({ type: 'check' });
    if ($('hRange')) $('hRange').oninput = e => { raiseTo = +e.target.value; $('hRaise').textContent = raiseTo >= y.maxTo ? 'All-in ' + y.maxTo : word + ' ' + raiseTo; };
    el.querySelectorAll('[data-to]').forEach(b => b.onclick = () => { raiseTo = +b.dataset.to; render(); });
    if ($('hRaise')) $('hRaise').onclick = () => send(raiseTo >= y.maxTo ? { type: 'allin' } : { type: 'raise', to: raiseTo });
  },
};
