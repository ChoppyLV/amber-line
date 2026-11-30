// Hearts page (uses shared/shell, shared/cardui trick table). Pass: select 3 cards; play: click a card.
let hsel = new Set();
const meIdx = () => V.players.findIndex(p => p.id === V.me);
const meHt = () => V.players[meIdx()];
const dirName = d => ({ 1: 'to the left', 3: 'to the right', 2: 'across' })[d] || '';
function legalNow() { const p = meHt(); return V.phase === 'play' && isMine() && p.hand ? Engine.legal(V, p.hand) : []; }
function clickCard(c) {
  if (V.phase === 'pass' && !V.passed.includes(V.me)) {
    if (hsel.has(c)) hsel.delete(c); else if (hsel.size < 3) hsel.add(c); else toast('You pass exactly 3 cards', true);
    render(); return;
  }
  if (V.phase !== 'play' || !isMine()) return;
  if (!legalNow().includes(c)) {
    const lead = V.trick.length ? V.trick[0].c[1] : null;
    toast(!lead && V.tricks === 0 ? 'Lead the 2♣' : lead && meHt().hand.some(x => x[1] === lead) ? `Follow suit: ${Cards.SUIT_NAME[lead]}` : !lead ? 'Hearts are not broken yet' : 'No points on the first trick', true);
    return;
  }
  send({ type: 'play', card: c });
}
const GAME = {
  sandboxBots: 3,
  botMs: 750,
  rules: `<p><b>Goal:</b> take as few points as possible. Every ♥ is 1 point, the Q♠ is 13.</p>
  <p><b>Passing:</b> before each hand pass 3 cards — to the left, then right, then across, then no pass, and round again (lobby option: no passing).</p>
  <p><b>Play:</b> the 2♣ leads the first trick. Follow suit if you can; otherwise play any card. The highest card of the led suit wins the trick and leads the next one. There are no trumps.</p>
  <p><b>First trick:</b> no ♥ and no Q♠ on it unless you have nothing else. <b>Hearts</b> may not be led until a heart has been played, unless you have only hearts.</p>
  <p><b>Shooting the moon:</b> take all 26 points in a hand and everyone else gets 26 instead.</p>
  <p><b>End:</b> when someone reaches 100 points (or 50, lobby option) at the end of a hand, the lowest score wins.</p>`,
  resultCols: [['Place', r => r.place], ['Points', r => r.score]],
  playerScore: p => p.score,
  playerStats(p) {
    const b = [];
    if (V.phase === 'play' && p.id === V.turn) b.push('<span class="badge hl">to play</span>');
    if (V.phase === 'pass' && !V.passed.includes(p.id)) b.push('<span class="badge hl">passing</span>');
    b.push(`<span class="badge">this hand ${p.taken}</span>`);
    return b.join('');
  },
  banner(V) {
    if (V.phase === 'pass') return V.passed.includes(V.me) ? { text: 'Waiting for the others to pass…' } : { text: `Choose 3 cards to pass ${dirName(V.passDir)}`, mine: true };
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: !V.trick.length ? (V.tricks === 0 ? 'Lead the 2♣' : 'Your lead') : `Your turn — follow ${Cards.SUIT_NAME[V.trick[0].c[1]]} if you can`, mine: true };
    return { text: `${pname(V.turn)} is playing…` };
  },
  table(V, el) {
    const n = 4, mi = meIdx();
    const seats = V.players.map((p, i) => ({ p, pos: CardUI.seatPos((i - mi + n) % n, n) })).filter(s => s.p.id !== V.me)
      .map(({ p, pos }) => ({ pos, html: `<div class="seat ${V.actors.includes(p.id) ? 'turn' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}</span>${CardUI.backs(p.count, 13)}<span>${p.score} pts · this hand ${p.taken}</span></div>` }));
    const posOf = i => CardUI.seatPos((i - mi + n) % n, n);
    let plays, note = '';
    if (V.trick.length) plays = V.trick.map(x => ({ pos: posOf(x.p), card: x.c }));
    else if (V.lastTrick && V.phase === 'play' && V.tricks > 0) { plays = V.lastTrick.plays.map(x => ({ pos: posOf(x.p), card: x.c, win: x.p === V.lastTrick.winner })); note = `<div class="htnote">Last trick: ${esc(V.players[V.lastTrick.winner].name)}</div>`; }
    else plays = [];
    const info = `<div class="htinfo">Hand ${V.hand} · trick ${Math.min(13, V.tricks + 1)}/13 · ${V.broken ? 'hearts broken ♥' : 'hearts not broken'}${V.phase === 'pass' ? ` · passing ${dirName(V.passDir)}` : ''}</div>`;
    const lh = V.lastHand ? `<div class="htnote">Hand ${V.lastHand.hand}: ${V.lastHand.moon ? `${esc(pname(V.lastHand.moon))} shot the moon!` : V.players.map((p, i) => `${esc(p.name)} +${V.lastHand.add[i]}`).join(' · ')}</div>` : '';
    el.innerHTML = CardUI.trickTable(seats, plays, 't' + V.hand + '.' + V.tricks) + `<div class="htfoot">${note}${info}${lh}</div>`;
  },
  hand(V, el) {
    const p = meHt(); if (!p || !p.hand) { el.innerHTML = ''; return; }
    const hand = Cards.sort(p.hand, { suits: ['C', 'D', 'S', 'H'] }), ok = new Set(legalNow());
    [...hsel].forEach(c => { if (!hand.includes(c)) hsel.delete(c); });
    if (V.phase !== 'pass') hsel.clear();
    const passing = V.phase === 'pass' && !V.passed.includes(V.me);
    const rec = new Set(V.received || []);
    el.innerHTML = `<div><h4>Your hand${p.taken ? ` · taken ${p.taken} point${p.taken === 1 ? '' : 's'}` : ''}${V.received && V.tricks === 0 ? ' · ★ = passed to you' : ''}</h4>${CardUI.hand(hand, { selected: hsel, clickable: c => passing || ok.has(c), dim: c => V.phase === 'play' && isMine() && !ok.has(c), hint: c => rec.has(c) && V.tricks === 0, key: 'h' + V.hand, spread: 13 })}</div>`;
    CardUI.onCard(el, clickCard);
  },
  actions(V, el) {
    if (V.phase === 'pass' && !V.passed.includes(V.me)) {
      el.innerHTML = `<button class="primary" id="htPass" ${hsel.size === 3 ? '' : 'disabled'}>Pass ${hsel.size}/3 ${dirName(V.passDir)}</button><div class="note" style="margin:0">Click cards in your hand to choose them.</div>`;
      $('htPass').onclick = () => { const cards = [...hsel]; hsel.clear(); send({ type: 'pass', cards }); };
      return;
    }
    el.innerHTML = `<div class="note" style="margin:0">${V.phase === 'play' && isMine() ? 'Click a highlighted card to play it.' : esc($('banner').textContent)}</div>`;
  },
};
