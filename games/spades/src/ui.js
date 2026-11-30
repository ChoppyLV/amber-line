// Spades page (uses shared/shell, shared/cardui trick table). Bid with the number buttons; click a card to play.
const meIdxS = () => V.players.findIndex(p => p.id === V.me);
const meS = () => V.players[meIdxS()];
const teamOf = i => i % 2;
const teamLabel = t => `${esc(V.players[t].name)} & ${esc(V.players[t + 2].name)}`;
const bidTxt = b => b === null ? '…' : b === 0 ? 'Nil' : b;
function legalNowS() { const p = meS(); return V.phase === 'play' && isMine() && p && p.hand ? Engine.legal(V, p.hand) : []; }
function clickCardS(c) {
  if (V.phase !== 'play' || !isMine()) return;
  if (!legalNowS().includes(c)) { toast(V.trick.length ? `Follow suit: ${Cards.SUIT_NAME[V.trick[0].c[1]]}` : 'Spades are not broken yet', true); return; }
  send({ type: 'play', card: c });
}
const GAME = {
  sandboxBots: 3,
  botMs: 750,
  rules: `<p><b>Teams:</b> partners sit opposite each other (seats 1 + 3 against 2 + 4). Your partner is across the table from you.</p>
  <p><b>Bidding:</b> 13 cards each. Starting left of the dealer, everyone bids once how many tricks they will take. Partners' bids add up to the team's contract. A bid of <b>Nil</b> (0) is a promise to take no tricks at all.</p>
  <p><b>Play:</b> the player left of the dealer leads. Follow suit if you can; otherwise play anything. <b>Spades are always trumps.</b> Spades may not be led until one has been played on another suit, unless you hold only spades.</p>
  <p><b>Scoring:</b> made the contract → 10 points per trick bid, +1 per extra trick (a <b>bag</b>). Missed → minus 10 per trick bid. Every 10 bags → −100. Nil: +100 if that player takes no tricks, −100 if they take any (their tricks don't help the partner's bid, but count as bags).</p>
  <p><b>End:</b> the first team to 500 (or 300, lobby option) wins; if both pass it, the higher score wins. A team at −200 or below loses.</p>`,
  resultCols: [['Place', r => r.place], ['Team', r => esc(r.detail || '')], ['Points', r => r.score]],
  playerScore: p => { const i = V.players.indexOf(p); return V.taken ? `${V.taken[i]}/${bidTxt(V.bids[i])}` : ''; },
  playerStats(p) {
    const i = V.players.indexOf(p), b = [`<span class="badge">team ${teamOf(i) === teamOf(meIdxS()) ? 'us' : 'them'}</span>`];
    if (p.id === V.dealer) b.push('<span class="badge">dealer</span>');
    if ((V.phase === 'play' || V.phase === 'bid') && p.id === V.turn) b.push(`<span class="badge hl">${V.phase === 'bid' ? 'bidding' : 'to play'}</span>`);
    return b.join('');
  },
  banner(V) {
    if (V.phase === 'bid') return isMine() ? { text: 'Your bid: how many tricks will you take?', mine: true } : { text: `${pname(V.turn)} is bidding…` };
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: !V.trick.length ? 'Your lead' : `Your turn — follow ${Cards.SUIT_NAME[V.trick[0].c[1]]} if you can`, mine: true };
    return { text: `${pname(V.turn)} is playing…` };
  },
  table(V, el) {
    const n = 4, mi = meIdxS(), posOf = i => CardUI.seatPos((i - mi + n) % n, n);
    const seats = V.players.map((p, i) => ({ p, i })).filter(s => s.p.id !== V.me)
      .map(({ p, i }) => ({ pos: posOf(i), html: `<div class="seat ${V.actors.includes(p.id) ? 'turn' : ''} ${teamOf(i) === teamOf(mi) ? 'partner' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}${teamOf(i) === teamOf(mi) ? ' · partner' : ''}</span>${CardUI.backs(p.count, 13)}<span>bid ${bidTxt(V.bids[i])} · took ${V.taken[i]}</span></div>` }));
    let plays = [], note = '';
    if (V.trick.length) plays = V.trick.map(x => ({ pos: posOf(x.p), card: x.c }));
    else if (V.lastTrick && V.phase === 'play' && V.tricks > 0) { plays = V.lastTrick.plays.map(x => ({ pos: posOf(x.p), card: x.c, win: x.p === V.lastTrick.winner })); note = `Last trick: ${esc(V.players[V.lastTrick.winner].name)}`; }
    const team = t => { const bid = [t, t + 2].reduce((s, i) => s + (V.bids[i] || 0), 0), took = V.taken[t] + V.taken[t + 2];
      return `<div class="sptm ${t === teamOf(mi) ? 'us' : ''}"><b>${teamLabel(t)}</b><span>${V.score[t]} pts · ${V.bags[t]} bag${V.bags[t] === 1 ? '' : 's'}</span><span>this hand: bid ${bid} · took ${took}</span></div>`; };
    const lh = V.lastHand ? `<div class="spnote">Hand ${V.lastHand.hand}: ${[0, 1].map(t => { const r = V.lastHand.res[t]; return `${teamLabel(t)} ${r.pts >= 0 ? '+' : ''}${r.pts}${r.bagPenalty ? ` −${r.bagPenalty} (bags)` : ''}${r.nil.map(x => ` · Nil ${x.ok ? 'made' : 'failed'} (${esc(V.players[x.seat].name)})`).join('')}`; }).join(' · ')}</div>` : '';
    el.innerHTML = `<div class="spteams">${team(teamOf(mi))}${team(1 - teamOf(mi))}</div>` + CardUI.trickTable(seats, plays, 't' + V.hand + '.' + V.tricks)
      + `<div class="spfoot">${note ? `<div class="spnote">${note}</div>` : ''}<div class="spnote">Hand ${V.hand} · trick ${Math.min(13, V.tricks + 1)}/13 · ${V.broken ? 'spades broken ♠' : 'spades not broken'} · game to ${V.options.target}</div>${lh}</div>`;
  },
  hand(V, el) {
    const p = meS(); if (!p || !p.hand) { el.innerHTML = ''; return; }
    const hand = Cards.sort(p.hand, { trump: 'S' }), ok = new Set(legalNowS()), mi = meIdxS();
    el.innerHTML = `<div><h4>Your hand · bid ${bidTxt(V.bids[mi])} · took ${V.taken[mi]}</h4>${CardUI.hand(hand, { clickable: c => ok.has(c), dim: c => V.phase === 'play' && isMine() && !ok.has(c), key: 'h' + V.hand, spread: 13 })}</div>`;
    CardUI.onCard(el, clickCardS);
  },
  actions(V, el) {
    if (V.phase === 'bid' && isMine()) {
      const pi = (meIdxS() + 2) % 4, pb = V.bids[pi];
      el.innerHTML = `<div>Partner's bid: <b>${pb === null ? 'not yet' : bidTxt(pb)}</b></div><div class="spbids">${Array.from({ length: 14 }, (_, k) => `<button data-bid="${k}" class="${k === 0 ? 'nil' : ''}">${k === 0 ? 'Nil' : k}</button>`).join('')}</div>
        <div class="note" style="margin:0">Count your aces, guarded kings and spades. Nil = you promise to take no tricks (+100 / −100).</div>`;
      el.querySelectorAll('[data-bid]').forEach(b => b.onclick = () => send({ type: 'bid', n: +b.dataset.bid }));
      return;
    }
    el.innerHTML = `<div class="note" style="margin:0">${V.phase === 'play' && isMine() ? 'Click a highlighted card to play it.' : esc($('banner').textContent)}</div>`;
  },
};
