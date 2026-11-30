// Liar's Dice page (uses shared/shell, shared/diceui). Bid picker (quantity −/+ and a face) in the side panel.
let pick = null, pickSeq = -1, seenRound = 0;
const meL = () => V.players.find(p => p.id === V.me);
const isOutL = id => V.out.includes(id) && V.phase !== 'over';
const wildL = () => V.options.onesWild === 'on';
const D = (v, o) => DiceUI.die(v, o);
const bidText = b => `${b.q} × ${D(b.f, { size: 22 })}`;
// a sensible starting pick: the smallest legal raise on my most common face
function defaultPick() {
  const p = meL(), prev = V.bid;
  const faces = [1, 2, 3, 4, 5, 6].map(f => ({ f, n: (p.dice || []).filter(d => d === f || (wildL() && f !== 1 && d === 1)).length }))
    .sort((a, b) => b.n - a.n || b.f - a.f);
  for (const x of faces) { const b = Engine.minBid(V, x.f, prev); if (b) return b; }
  return { q: Math.min(V.total, prev ? prev.q + 1 : 1), f: 6 };
}
const GAME = {
  sandboxBots: 3,
  botMs: 1000,
  rules: `<p><b>Goal:</b> be the last player with dice.</p>
  <p><b>Each round</b> everyone rolls their dice in secret (5 each at the start). You see only your own.</p>
  <p><b>Bidding:</b> in turn, players bid on how many dice <i>on the whole table</i> show one face — for example "4 × ⚄" means "there are at least four 5s". Each bid must be higher: more dice (any face), or the same number of dice with a higher face.</p>
  <p><b>Liar!</b> Instead of bidding, call liar on the last bid. All dice are shown. If there are at least as many as bid, the caller loses a die; otherwise the bidder loses one. The loser opens the next round.</p>
  <p><b>Out:</b> lose your last die and you are out.</p>
  <p><b>Wild ones</b> (lobby option): ones count as every face. You cannot open on ones. Changing a bid to ones needs at least half the dice (rounded up): after 5 × ⚃ you may bid 3 × ⚀. Changing back needs double plus one: after 3 × ⚀ you need 7 of any face.</p>`,
  resultCols: [['Place', r => r.place], ['Result', r => esc(r.detail || '')]],
  playerScore: p => isOutL(p.id) ? '✗' : p.count,
  playerStats(p) {
    const b = [];
    if (V.phase === 'play' && p.id === V.turn) b.push('<span class="badge hl">to bid</span>');
    if (V.bid && V.bid.by === p.id) b.push('<span class="badge">last bid</span>');
    if (isOutL(p.id)) b.push('<span class="badge off">out</span>');
    return b.join('') || `${p.count} dice`;
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: V.bid ? `${pname(V.bid.by)} bid ${V.bid.q} × ${V.bid.f}s: raise it or call liar` : 'Your opening bid', mine: true };
    if (isOutL(V.me)) return { text: `You are out — ${pname(V.turn)} is bidding…` };
    return { text: `${pname(V.turn)} is bidding…` };
  },
  table(V, el) {
    const others = V.players.filter(p => p.id !== V.me);
    const seats = `<div class="seats">${others.map(p => `<div class="seat ${V.actors.includes(p.id) ? 'turn' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}</span>${p.count ? DiceUI.row(Array(p.count).fill(0), { size: 20 }) : '<span>out</span>'}<span>${p.count} di${p.count === 1 ? 'e' : 'ce'}</span></div>`).join('')}</div>`;
    const bid = V.bid ? `<div class="ldbid"><span class="who">${esc(pname(V.bid.by))} bids</span><span class="big">${V.bid.q} ×</span>${D(V.bid.f, { size: 54 })}</div>`
      : `<div class="ldbid"><span class="who">${V.phase === 'play' ? esc(pname(V.turn)) + ' opens the bidding' : ''}</span></div>`;
    const info = `<div class="ldinfo">${V.total} dice on the table${wildL() ? ' · ones are wild' : ''} · round ${V.round}</div>`;
    let last = '';
    if (V.last) {
      const L = V.last, match = d => d === L.bid.f || (L.wild && L.bid.f !== 1 && d === 1);
      last = `<div class="ldlast"><div class="cap">Last round: ${esc(pname(L.caller))} called liar on ${esc(pname(L.bid.by))}'s ${bidText(L.bid)} — there ${L.count === 1 ? 'was' : 'were'} <b>${L.count}</b>. <b>${esc(pname(L.loser))}</b> lost a die.</div>
        <div class="ldrows">${L.dice.map(x => `<div class="ldrow"><span class="nm">${esc(pname(x.id))}</span>${DiceUI.row(x.dice, d => ({ size: 22, cls: match(d) ? 'hl' : 'dim' }))}</div>`).join('')}</div></div>`;
    }
    el.innerHTML = seats + `<div class="ldmid">${bid}${info}</div>` + last;
  },
  hand(V, el) {
    const p = meL(); if (!p || !p.dice) { el.innerHTML = ''; return; }
    const fresh = V.round !== seenRound; seenRound = V.round;
    el.innerHTML = p.dice.length ? `<div><h4>Your dice (only you see them)</h4>${DiceUI.row(p.dice, { size: 46, roll: fresh })}</div>` : '<div class="note" style="margin:0">You are out.</div>';
  },
  actions(V, el) {
    if (!isMine()) { pick = null; el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    if (!pick || pickSeq !== V.seq) { pick = defaultPick(); pickSeq = V.seq; }
    const err = Engine.bidError(V, pick, V.bid);
    el.innerHTML = `<div class="ldpick">
      <div class="qrow"><button id="lqMinus">−</button><span class="q">${pick.q}</span><button id="lqPlus">+</button><span class="note" style="margin:0">dice showing</span></div>
      <div class="frow">${[1, 2, 3, 4, 5, 6].map(f => D(f, { size: 34, cls: 'click ' + (f === pick.f ? 'held' : Engine.bidError(V, { q: pick.q, f }, V.bid) ? 'dim' : ''), data: { face: f } })).join('')}</div>
      <button class="primary" id="lBid" ${err ? 'disabled' : ''}>Bid ${pick.q} × ${pick.f}${pick.q === 1 ? '' : 's'}</button>
      ${err ? `<div class="note" style="margin:0">${esc(err)}</div>` : ''}
      ${V.bid ? `<button id="lLiar" class="danger">Liar! (${V.bid.q} × ${V.bid.f}s)</button>` : ''}</div>`;
    const set = (q, f) => { pick = { q: Math.max(1, Math.min(V.total, q)), f }; render(); };
    $('lqMinus').onclick = () => set(pick.q - 1, pick.f);
    $('lqPlus').onclick = () => set(pick.q + 1, pick.f);
    el.querySelectorAll('[data-face]').forEach(e => e.onclick = () => {
      const f = +e.dataset.face;
      // switching face: keep the quantity if it is legal, else jump to the smallest legal one on that face
      if (Engine.bidError(V, { q: pick.q, f }, V.bid)) { const m = Engine.minBid(V, f, V.bid); if (m) return set(m.q, f); }
      set(pick.q, f);
    });
    $('lBid').onclick = () => { const b = pick; pick = null; send({ type: 'bid', q: b.q, f: b.f }); };
    if ($('lLiar')) $('lLiar').onclick = () => { pick = null; send({ type: 'liar' }); };
  },
};
