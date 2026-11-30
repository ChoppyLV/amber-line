// Crazy Eights page (uses shared/shell, shared/cardui). Click a playable card to play it; an 8 asks for a suit.
let eight = null;   // the 8 waiting for a suit choice
const meC = () => V.players.find(p => p.id === V.me);
const houseRules = () => [V.options.twos !== 'off' ? (V.options.twos === 'stack' ? '2 = draw 2 (stacking)' : '2 = draw 2') : '', V.options.queens === 'skip' ? 'Q = skip' : '', V.options.aces === 'reverse' ? 'A = reverse' : ''].filter(Boolean);
const playable = c => isMine() && Engine.canPlay(V, c) && (!V.drew || c === V.drew);
function playCard(c) {
  if (!isMine()) return;
  if (!playable(c)) { toast(V.pending ? `Draw ${V.pending}${V.options.twos === 'stack' ? ' or answer with a 2' : ''}` : V.drew ? 'After drawing you may only play the card you drew' : `${Cards.label(c)} does not match`, true); return; }
  if (c[0] === '8') { eight = c; render(); return; }
  send({ type: 'play', card: c });
}
const GAME = {
  sandboxBots: 3,
  botMs: 800,
  rules: `<p><b>Goal:</b> be the first to get rid of all your cards.</p>
  <p><b>Deal:</b> 7 cards each with 2 players, 5 with more. One card starts the discard pile.</p>
  <p><b>Your turn:</b> play one card that matches the top card's <b>rank</b> or the current <b>suit</b>. <b>Eights are wild:</b> play one on anything and name the next suit.</p>
  <p><b>Can't play?</b> Draw one card. If it fits you may play it at once; otherwise pass. When the stock runs out, the discard pile is shuffled into a new one.</p>
  <p><b>Scoring:</b> when someone goes out, everyone else counts penalty points for the cards they hold: 8 = 50, K/Q/J/10 = 10, ace = 1, others their number. If nobody can play or draw for a whole lap, the hand ends and the fewest penalty points wins.</p>
  <p><b>House rules</b> (lobby options): <b>2</b> = the next player draws 2 and misses the turn (stacking: they may answer with a 2 and pass on 4, 6…); <b>Q</b> = skip the next player; <b>A</b> = reverse the direction (with 2 players it works as a skip).</p>`,
  resultCols: [['Place', r => r.place], ['Penalty', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.count,
  playerStats(p) {
    const b = [];
    if (V.phase === 'play' && p.id === V.turn) b.push('<span class="badge hl">to play</span>');
    if (p.count === 1 && V.phase === 'play') b.push('<span class="badge off">last card!</span>');
    return b.join('') || `${p.count} cards`;
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) {
      if (V.pending) return { text: `Draw ${V.pending}${V.options.twos === 'stack' ? ' — or answer with a 2' : ''}`, mine: true };
      if (V.drew) return { text: Engine.canPlay(V, V.drew) ? 'Play the card you drew, or pass' : 'The card you drew does not fit — pass', mine: true };
      return { text: `Your turn: match ${Cards.label(V.top)}${V.suit !== V.top[1] ? ` (suit: ${Cards.SUIT_NAME[V.suit]})` : ''} — or draw`, mine: true };
    }
    return { text: `${pname(V.turn)} is playing…` };
  },
  table(V, el) {
    const others = V.players.filter(p => p.id !== V.me);
    const seats = `<div class="seats">${others.map(p => `<div class="seat ${V.actors.includes(p.id) ? 'turn' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}</span>${CardUI.backs(p.count)}<span>${p.count} card${p.count === 1 ? '' : 's'}</span></div>`).join('')}</div>`;
    const mineDraw = isMine() && !V.drew && (V.pending || V.canDraw);
    const stock = `<div class="pile ${mineDraw ? 'drawable' : ''}" id="ceStock">${V.stock ? CardUI.card(null, { back: true }) : '<div class="card empty"></div>'}<span>stock ${V.stock}${mineDraw ? ' · click to draw' : ''}</span></div>`;
    const disc = `<div class="pile">${CardUI.card(V.top, { key: 'd' })}<span>discard ${V.discardCount}</span></div>`;
    const suit = `<div class="cesuit ${Cards.isRed('x' + V.suit) ? 'red' : ''}"><span>${Cards.SYM[V.suit]}</span><small>${V.suit !== V.top[1] ? 'named suit' : 'suit'}</small></div>`;
    const dir = `<div class="cedir">${V.dir > 0 ? '↻' : '↺'}<small>${V.dir > 0 ? 'clockwise' : 'reversed'}</small></div>`;
    const pend = V.pending ? `<div class="cepend">+${V.pending}</div>` : '';
    const hr = houseRules();
    el.innerHTML = seats + `<div class="cemid">${stock}${disc}${suit}${pend}${V.options.aces === 'reverse' ? dir : ''}</div>` + (hr.length ? `<div class="cerules">House rules: ${hr.join(' · ')}</div>` : '');
    if (mineDraw) $('ceStock').onclick = () => send({ type: 'draw' });
  },
  hand(V, el) {
    const p = meC(); if (!p || !p.hand) { el.innerHTML = ''; return; }
    const hand = Cards.sort(p.hand);
    if (eight && !hand.includes(eight)) eight = null;
    el.innerHTML = `<div><h4>Your hand</h4>${CardUI.hand(hand, { selected: new Set(eight ? [eight] : V.drew ? [V.drew] : []), clickable: c => playable(c), dim: c => isMine() && !playable(c), key: 'h', spread: 11 })}</div>`;
    CardUI.onCard(el, playCard);
  },
  actions(V, el) {
    if (!isMine()) { eight = null; el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    let h = '';
    if (eight) h += `<div>Name the suit for ${Cards.label(eight)}:</div><div class="cesuits">${Cards.SUITS.map(s => `<button data-suit="${s}" class="${'HD'.includes(s) ? 'red' : ''}">${Cards.SYM[s]} ${Cards.SUIT_NAME[s]}</button>`).join('')}</div><button id="ceCancel">Cancel</button>`;
    else {
      if (V.pending) h += `<button class="primary" id="ceDraw">Draw ${V.pending}</button>`;
      else if (!V.drew && V.canDraw) h += `<button id="ceDraw">Draw a card</button>`;
      if (!V.pending && (V.drew || !V.canDraw)) h += `<button id="cePass">Pass</button>`;
      h += `<div class="note" style="margin:0">Click a highlighted card to play it.</div>`;
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-suit]').forEach(b => b.onclick = () => { const c = eight; eight = null; send({ type: 'play', card: c, suit: b.dataset.suit }); });
    if ($('ceCancel')) $('ceCancel').onclick = () => { eight = null; render(); };
    if ($('ceDraw')) $('ceDraw').onclick = () => send({ type: 'draw' });
    if ($('cePass')) $('cePass').onclick = () => send({ type: 'pass' });
  },
};
