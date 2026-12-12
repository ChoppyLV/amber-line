// Texas Hold'em page (uses shared/shell, shared/cardui): an oval table like an online poker room.
// Every player has a fixed seat (you at the bottom centre, the others clockwise in seat order); each seat shows
// name, stack, two cards, status and the last action. This round's bets sit in front of the seats and slide into the
// pot when the round ends; board, pot and side pots in the middle; dealer button and SB/BB markers. Revealed cards
// flip face up at their seat and stay there with the hand name until the next deal (the engine pauses between
// hands; the host's page deals after a few seconds). The action bar (fold / check-call / raise with a number box,
// quick sizes and a slider) sits under the table, fixed to the bottom of the screen on phones.
const meH = () => V.players.find(p => p.id === V.me);
const PAUSE_MS = { fold: 2200, show: 5000 };
let R_SEAT = [43, 40], R_BET = [27, 24];   // narrow screens: seats pulled in so the side ones stay on screen   // ellipse radii in % of the table box
let POT_AT = { x: 50, y: 63 }, R_MYBET = 20;   // your own bet sits a little closer to the middle, above your bigger cards
const betAt = (k, n) => at(k, n, k === 0 ? [R_BET[0], R_MYBET] : R_BET);

// ---------- geometry: seat k (0 = you, bottom centre) of n, clockwise ----------
const seatIndex = () => { const n = V.players.length, mi = Math.max(0, V.players.findIndex(p => p.id === V.me)); return id => (V.players.findIndex(p => p.id === id) - mi + n) % n; };
function at(k, n, r, perp) {
  const a = (90 + k * 360 / n) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: 50 + r[0] * c - (perp || 0) * s, y: 50 + r[1] * s + (perp || 0) * c };
}
const css = p => `left:${p.x.toFixed(2)}%;top:${p.y.toFixed(2)}%`;

// a little stack of chips for an amount (more discs for bigger amounts)
const CHIPC = ['#d8413a', '#2d6ad3', '#2f9e58', '#1d1d1d', '#9a4fd0'];
function chips(n) {
  const k = Math.max(1, Math.min(5, Math.ceil(Math.log10(Math.max(2, n)) * 1.3)));
  return `<span class="hxstack">${Array.from({ length: k }, (_, i) => `<i style="background:${CHIPC[(i + String(n).length) % CHIPC.length]};bottom:${i * 3}px"></i>`).join('')}</span>`;
}

// ---------- animations: bets → pot, pot → winners (a layer the table redraw never touches) ----------
let prevT = null;
const flown = new Set();
function fly(fx, from, to, html, delay, cls) {
  const d = document.createElement('div');
  d.className = 'hxfly ' + (cls || ''); d.innerHTML = html; d.style.cssText = css(from);
  fx.appendChild(d);
  setTimeout(() => { d.style.cssText = css(to); d.classList.add('go'); }, 30 + (delay || 0));
  setTimeout(() => d.remove(), 1500 + (delay || 0));
}
function animate(fx) {
  const n = V.players.length, si = seatIndex();
  const now = { hand: V.hand, street: V.street, pause: V.pause || V.phase === 'over', bets: Object.fromEntries(V.players.map(p => [p.id, p.bet])) };
  const p = prevT; prevT = now;
  if (!p || p.hand !== now.hand) return;
  const ended = now.pause && !p.pause;
  if (ended || (p.street !== now.street && !now.pause)) {
    for (const [id, b] of Object.entries(p.bets)) if (b > 0 && !(now.bets[id] > 0 && !ended)) fly(fx, betAt(si(id), n), POT_AT, chips(b), 0);
  }
  if (ended && V.last && V.last.hand === V.hand && !flown.has(V.hand)) {
    flown.add(V.hand);
    Object.entries(V.last.won || {}).forEach(([id, amt]) => fly(fx, POT_AT, at(si(id), n, R_SEAT), chips(amt) + `<b>+${amt}</b>`, 650, 'win'));
  }
}

// ---------- seats ----------
const revealed = new Set();   // flip animation once per hand and seat
function seatHTML(p, k, n) {
  const pos = at(k, n, R_SEAT), out = V.out.includes(p.id), me = p.id === V.me;
  const showdown = (V.pause || V.phase === 'over') && V.last && V.last.hand === V.hand && V.last.shown[p.id];
  const won = V.last && V.last.hand === V.hand && (V.pause || V.phase === 'over') && V.last.won && V.last.won[p.id];
  const turn = V.phase === 'play' && !V.pause && p.id === V.turn;
  let cards = '';
  if ((!out || showdown) && p.count) {
    const size = me ? 'var(--hxme)' : 'var(--hxcw)';
    if (p.cards) {
      const key = 's' + V.hand + p.id, flip = showdown && !me && !revealed.has(key);
      if (showdown) revealed.add(key);
      cards = p.cards.map(c => CardUI.card(c, { animate: me && !showdown, key: 'm' + V.hand, cls: (flip ? 'hxflip ' : '') + (p.folded ? 'dim' : '') })).join('');
    } else if (!p.folded) cards = CardUI.card(null, { back: true }) + CardUI.card(null, { back: true });
    cards = `<div class="hxcards" style="--cw:${size}">${cards}</div>`;
  }
  let line = '';
  if (showdown) line = `<span class="hxhand">${esc(showdown.text || showdown.name)}</span>`;
  else if (out) line = '<span class="hxout">out</span>';
  else if (won) line = `<span class="hxhand">wins ${won}</span>`;
  else if (turn) line = `<span class="hxthink">${me ? 'your turn' : 'thinking<i>.</i><i>.</i><i>.</i>'}</span>`;
  else if (p.act) line = `<span class="hxact a-${p.lastAct.t}">${esc(p.act)}</span>`;
  else if (me && p.cards && V.board.length >= 3 && !p.folded) line = `<span class="hxbest">${esc(Engine.describe(Engine.evaluate(p.cards.concat(V.board)).rank))}</span>`;
  const blind = p.id === V.sbId ? '<span class="hxblind sb">SB</span>' : p.id === V.bbId ? '<span class="hxblind bb">BB</span>' : '';
  const cls = ['hxseat', pos.x < 22 ? 'edgeL' : pos.x > 78 ? 'edgeR' : '', me ? 'me' : '', turn ? 'turn' : '', p.folded && !out ? 'folded' : '', out && !showdown ? 'out' : '', won ? 'win' : showdown ? 'lose' : ''].join(' ');
  return `<div class="${cls}" data-seat="${esc(p.id)}" style="${css(pos)}">${cards}
    <div class="hxbox"><div class="hxname">${p.bot ? '🤖 ' : ''}${esc(p.name)}${me ? ' <small>(you)</small>' : ''}${blind}</div>
    <div class="hxchips">${p.chips}${p.allIn && !out && !V.pause && V.phase === 'play' ? ' <span class="hxallin">ALL-IN</span>' : ''}${!p.online ? ' <span class="hxoff">offline</span>' : ''}</div></div>
    <div class="hxline">${line}</div></div>`;
}

// ---------- the middle: board, pot(s), result ----------
function middleHTML() {
  const board = `<div class="hxboard">${[0, 1, 2, 3, 4].map(k => V.board[k] ? CardUI.card(V.board[k], { key: 'b' + V.hand }) : '<div class="card hxslot"></div>').join('')}</div>`;
  let pot;
  const L = V.last && V.last.hand === V.hand && (V.pause || V.phase === 'over') ? V.last : null;
  if (L) {
    pot = `<div class="hxpot res">${L.pots.map((x, i) => `<div>${L.pots.length > 1 ? (i ? 'Side pot ' : 'Main pot ') : 'Pot '}${x.amount} → <b>${x.winners.map(id => esc(pname(id))).join(' & ')}</b>${x.winners.length > 1 ? ' (split)' : ''}${x.hand ? '' : ' — everyone else folded'}</div>`).join('')}</div>`;
  } else {
    const side = V.pots && V.pots.length > 1 ? `<div class="hxside">${V.pots.map((x, i) => `${i ? 'Side pot' : 'Main pot'} ${x.amount}`).join(' · ')}</div>` : '';
    pot = `<div class="hxpot">${V.pot ? `${chips(V.pot)}<span>Pot <b>${V.pot}</b></span>` : ''}</div>${side}`;
  }
  const info = `<div class="hxinfo">Hand ${V.hand} · blinds ${V.sb}/${V.bb}${V.nextBlinds ? ` · up in ${V.nextBlinds.inHands}` : ''}</div>`;
  return `<div class="hxmid">${info}${board}</div><div class="hxpotwrap" style="${css(POT_AT)}">${pot}</div>`;
}

function tableHTML() {
  const n = V.players.length, si = seatIndex();
  const seats = V.players.map(p => seatHTML(p, si(p.id), n)).join('');
  const bets = V.players.filter(p => p.bet > 0).map(p => `<div class="hxbet" data-bet="${esc(p.id)}" style="${css(betAt(si(p.id), n))}">${chips(p.bet)}<b>${p.bet}</b></div>`).join('');
  // dealer button: beside the dealer's seat, on the side towards the middle of the table
  const dp = V.dealer && at(si(V.dealer), n, R_SEAT), btn = dp && V.phase === 'play' ? `<div class="hxdealer ${dp.x > 55 ? 'l' : 'r'} ${V.dealer === V.me ? 'me' : ''}" style="${css(dp)}">D</div>` : '';
  return `<div class="hxfelt"></div>${middleHTML()}${bets}${btn}${seats}`;
}

// ---------- the action bar ----------
let barKey = '', raiseVal = '';
function quick(y) {
  const pot = V.pot + y.toCall, f = x => Math.round(V.bet + pot * x);
  return [['Min', y.minTo], ['½ pot', f(0.5)], ['¾ pot', f(0.75)], ['Pot', f(1)], ['All-in', y.maxTo]].map(([l, v]) => [l, Math.max(y.minTo, Math.min(y.maxTo, v))]);
}
// what an amount typed in the box means: { ok, allin, to, hint }
function judge(y, raw) {
  const v = Math.floor(Number(String(raw).trim()));
  const word = V.bet ? 'raise' : 'bet';
  if (String(raw).trim() === '' || !isFinite(v) || v <= 0) return { ok: false, hint: 'type an amount' };
  if (v >= y.maxTo) return { ok: true, allin: true, to: y.maxTo, hint: v > y.maxTo ? `you have ${y.maxTo} — all-in` : 'all-in' };
  if (v < y.minTo) return { ok: false, hint: `min ${word} ${y.minTo}` };
  return { ok: true, to: v, hint: '' };
}
function barHTML() {
  const p = meH(), y = V.you;
  if (!isMine()) {
    let msg;
    if (!p) msg = 'You are watching.';
    else if (V.out.includes(p.id)) msg = 'You are out of chips — watching the rest of the game.';
    else if (V.phase === 'over') msg = 'The game is over.';
    else if (V.pause) msg = 'Next hand in a moment…';
    else msg = `${esc(pname(V.turn))} to act${p.folded ? ' · you folded this hand' : ''}`;
    return `<div class="hxbar idle"><span>${msg}</span><span class="hxme">${V.phase === 'play' ? `Hand ${V.hand} · blinds ${V.sb}/${V.bb}` : ''}${p && !V.out.includes(p.id) ? ` · Stack <b>${p.chips}</b>` : ''}</span></div>`;
  }
  const word = V.bet ? 'Raise to' : 'Bet', allinCall = y.toCall >= p.chips;
  return `<div class="hxbar">
    <div class="hxtocall">To call <b>${y.toCall}</b><span>Stack <b>${p.chips}</b></span></div>
    <div class="hxmain">
      <button id="hFold" class="hxfold">Fold</button>
      ${y.toCall ? `<button id="hCall" class="primary">Call ${y.toCall}${allinCall ? ' (all-in)' : ''}</button>` : '<button id="hCheck" class="primary">Check</button>'}
      ${y.canRaise ? `<div class="hxraise">
        <div class="hxq">${quick(y).map(([l, v]) => `<button data-to="${v}">${l}</button>`).join('')}</div>
        <div class="hxrow"><input type="range" id="hRange" min="${y.minTo}" max="${y.maxTo}" step="1" aria-label="Raise amount">
        <input id="hAmt" type="number" inputmode="numeric" pattern="[0-9]*" enterkeyhint="go" min="${y.minTo}" max="${y.maxTo}" step="1" aria-label="${word}">
        <button id="hRaise" class="hxgo">${word}</button></div>
        <div class="hxhint" id="hHint"></div></div>`
        : (y.toCall && !allinCall ? '<div class="hxhint">You cannot raise now — only call or fold.</div>' : '')}
    </div></div>`;
}
function wireBar(el) {
  const y = V.you; if (!y) return;
  if ($('hFold')) $('hFold').onclick = () => send({ type: 'fold' });
  if ($('hCall')) $('hCall').onclick = () => send({ type: 'call' });
  if ($('hCheck')) $('hCheck').onclick = () => send({ type: 'check' });
  const amt = $('hAmt'); if (!amt) return;
  const word = V.bet ? 'Raise to' : 'Bet';
  const update = fromRange => {
    const j = judge(y, amt.value);
    $('hRaise').disabled = !j.ok;
    $('hRaise').textContent = j.ok ? (j.allin ? `All-in ${j.to}` : `${word} ${j.to}`) : word;
    $('hHint').textContent = j.hint;
    $('hHint').classList.toggle('bad', !j.ok);
    if (!fromRange && j.ok) $('hRange').value = j.to;
    raiseVal = amt.value;
  };
  const confirm = () => { const j = judge(y, amt.value); if (!j.ok) { $('hHint').classList.add('shake'); setTimeout(() => $('hHint') && $('hHint').classList.remove('shake'), 400); return; } send(j.allin ? { type: 'allin' } : { type: 'raise', to: j.to }); };
  amt.value = raiseVal || y.minTo; $('hRange').value = Math.max(y.minTo, Math.min(y.maxTo, +amt.value || y.minTo));
  amt.oninput = () => update(false);
  amt.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } };
  $('hRange').oninput = e => { amt.value = e.target.value; update(true); };
  el.querySelectorAll('[data-to]').forEach(b => b.onclick = () => { amt.value = b.dataset.to; update(false); amt.focus(); });
  $('hRaise').onclick = confirm;
  update(false);
}

// ---------- the host deals the next hand after a short pause ----------
let pauseSeen = null;
setInterval(() => {
  if (typeof NET === 'undefined' || NET.role !== 'host' || !G || G.phase !== 'play' || G.street !== 'end') { pauseSeen = null; return; }
  const k = G.hand + ':' + G.seq;
  if (!pauseSeen || pauseSeen.k !== k) { pauseSeen = { k, t: Date.now() }; return; }
  if (Date.now() - pauseSeen.t < (G.last && G.last.fold ? PAUSE_MS.fold : PAUSE_MS.show)) return;
  pauseSeen = null;
  try { Engine.act(G, NET.me, { type: 'deal' }); hostBroadcast(); } catch (e) { console.warn('deal', e.message); }
}, 200);

const GAME = {
  sandboxBots: 3,
  botMs: 900,
  rules: `<p><b>Goal:</b> win all the chips. No money — chips only.</p>
  <p><b>Each hand:</b> the dealer button (D) moves one seat. The next two players post the <b>small</b> and <b>big blind</b> (SB / BB; heads-up: the button posts the small blind). Everyone gets 2 hole cards that only they see.</p>
  <p><b>Betting rounds:</b> before the flop, after the <b>flop</b> (3 shared cards), the <b>turn</b> (1) and the <b>river</b> (1). On your turn: <b>fold</b>, <b>check</b> (if nothing to call), <b>call</b>, or <b>bet/raise</b>: type the total you want to have in for this round ("raise to") or use Min / ½ pot / ¾ pot / Pot / All-in, then press Enter or the button. No limit: a raise must be at least the size of the last raise (the big blind when opening) — or all-in for less. An all-in that is less than a full raise does not let players who already acted raise again.</p>
  <p><b>Showdown:</b> the best five cards from your 2 hole cards and the 5 board cards win; the cards are shown at each player's seat until the next deal. Ranks, high to low: straight flush, four of a kind, full house, flush, straight (A-2-3-4-5 is the lowest), three of a kind, two pair, pair, high card. Ties split the pot; an odd chip goes to the first winner left of the button.</p>
  <p><b>Side pots:</b> an all-in player can only win as much from each opponent as they put in; the rest forms a side pot for the others (shown separately in the middle).</p>
  <p><b>Out:</b> lose all your chips. Blinds go up every few hands (lobby option).</p>`,
  resultCols: [['Place', r => r.place], ['Chips', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.chips,
  playerStats(p) {
    if (V.out.includes(p.id)) return '<span class="badge off">out</span>';
    const b = [];
    if (p.id === V.dealer) b.push('<span class="badge">D</span>');
    if (V.phase === 'play' && !V.pause && p.id === V.turn) b.push('<span class="badge hl">to act</span>');
    if (p.folded) b.push('<span class="badge">folded</span>'); else if (p.allIn) b.push('<span class="badge off">all-in</span>');
    return b.join('');
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (V.pause && V.last) { const w = V.last.pots[0]; return { text: `Hand ${V.last.hand}: ${w.winners.map(pname).join(' & ')} ${w.winners.length > 1 ? 'split' : 'wins'} ${V.last.pots.length > 1 ? 'the main pot' : w.amount}${w.hand ? ' — ' + (V.last.shown[w.winners[0]].text || w.hand) : ''}` }; }
    if (isMine()) return { text: V.you.toCall ? `${V.you.toCall} to call — call, raise or fold` : 'Check or bet', mine: true };
    const m = meH();
    return { text: `${pname(V.turn)} to act…${m && m.folded && !V.out.includes(m.id) ? ' (you folded this hand)' : ''}` };
  },
  table(V, el) {
    el.classList.add('hxtable');
    let t = el.querySelector('.hxt');
    if (!t) { el.innerHTML = '<div class="hxt"><div class="hxin"></div><div class="hxfx"></div></div>'; t = el.querySelector('.hxt'); prevT = null; }
    const narrow = el.clientWidth < 620; t.classList.toggle('narrow', narrow);
    R_SEAT = narrow ? [38.5, 37.5] : [43, 40]; R_BET = narrow ? [21, 25] : [27, 24]; R_MYBET = narrow ? 15 : 20; POT_AT = { x: 50, y: narrow ? 56 : 62 };
    t.querySelector('.hxin').innerHTML = tableHTML();
    animate(t.querySelector('.hxfx'));
  },
  hand(V, el) {
    const mine = isMine(), key = `${V.seq}|${mine}|${V.phase}|${V.pause}`;
    el.classList.toggle('hxmine', mine);
    if (key === barKey && el.querySelector('.hxbar')) return;   // keep what you are typing across redraws
    if (!mine || key.split('|')[0] !== barKey.split('|')[0]) raiseVal = '';
    barKey = key;
    el.innerHTML = barHTML();
    if (mine) wireBar(el);
  },
  actions(V, el) {
    el.innerHTML = `<div class="note" style="margin:0">${isMine() ? 'Your turn — use the bar under the table.' : esc($('banner').textContent)}</div>`;
  },
};
