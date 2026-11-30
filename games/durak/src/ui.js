// Durak page (uses shared/shell, shared/cardui). Select cards in your hand; buttons in the side panel.
let dsel = new Set(), beatWith = null;
const me = () => V.players.find(p => p.id === V.me);
const isDef = () => V.defender === V.me, isAtt = () => V.attacker === V.me;
const isOut = id => V.out.includes(id);
const unbeaten = () => V.table.filter(t => !t.d).length;
const defCount = () => (V.players.find(p => p.id === V.defender) || {}).count || 0;
const roomFor = n => V.table.length + n <= 6 && unbeaten() + n <= defCount();
const ranksOnTable = () => Engine.tableRanks(V);
const trumpSuit = () => V.trump[1];
// what may I do with my hand right now?
function mode() {
  if (V.phase !== 'play' || isOut(V.me)) return null;
  if (!V.table.length) return isAtt() ? 'attack' : null;
  if (isDef()) return V.taking ? null : 'defend';
  return me().count ? 'throw' : null;
}
function openTargets(c) { return V.table.map((t, k) => ({ t, k })).filter(x => !x.t.d && Engine.beats(V, c, x.t.a)); }
function canTransfer(c) {
  if (V.options.variant !== 'perevodnoy' || !isDef() || V.taking || !V.table.length || V.table.some(t => t.d)) return false;
  if (V.table.some(t => t.a[0] !== c[0]) || V.table.length >= 6) return false;
  const i = V.players.findIndex(p => p.id === V.me), n = V.players.length;
  let ni = i; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!isOut(V.players[j].id)) { ni = j; break; } }
  return V.players[ni].count >= V.table.length + 1;
}
function clickCard(c) {
  const m = mode();
  if (m === 'attack' || m === 'throw') {
    if (m === 'throw' && !ranksOnTable().has(c[0])) { toast(`Only ranks already on the table: ${[...ranksOnTable()].map(Cards.rankLabel).join(', ')}`, true); return; }
    if (dsel.has(c)) dsel.delete(c); else { if (m === 'attack' && [...dsel].some(x => x[0] !== c[0])) dsel.clear(); dsel.add(c); }
    beatWith = null; render(); return;
  }
  if (m === 'defend') {
    const tg = openTargets(c);
    if (canTransfer(c) && !tg.length) { dsel = new Set([c]); render(); return; }
    if (!tg.length) { toast(`${Cards.label(c)} beats none of the open cards`, true); return; }
    if (tg.length === 1 && !canTransfer(c)) { send({ type: 'beat', attack: tg[0].k, card: c }); beatWith = null; dsel.clear(); return; }
    beatWith = c; dsel = new Set([c]); render(); return;
  }
}
const GAME = {
  sandboxBots: 2,
  rules: `<p><b>Goal:</b> get rid of all your cards. The last player still holding cards is the <b>durak</b> (the fool).</p>
  <p><b>Deck and trump:</b> 36 cards (6 to ace). Everyone gets 6. The bottom card of the talon is turned face up: its suit is <b>trump</b>. A trump beats any card of another suit.</p>
  <p><b>Attack:</b> the player with the lowest trump attacks first, against the next player. Lead one card, or several of the same rank.</p>
  <p><b>Defend:</b> beat every attack card with a higher card of the same suit, or with a trump (a trump only by a higher trump). Or <b>take</b> all the cards on the table.</p>
  <p><b>Throw in</b> (podkidnoy): every other player may add cards of a rank already on the table, up to 6 attack cards and never more unbeaten cards than the defender holds — even after the defender decides to take.</p>
  <p><b>Pass it on</b> (perevodnoy, lobby option): before beating anything, the defender may add a card of the same rank; the next player then defends against all of them (they must hold at least that many cards).</p>
  <p><b>End of a bout:</b> when everything is beaten and every attacker presses <b>Done</b>, the cards are discarded and the defender attacks next. If the defender took the cards, the player after them attacks. Everyone refills to 6 from the talon: the attacker first, the defender last.</p>
  <p><b>Out:</b> once the talon is empty, a player with no cards is safe. The last one holding cards loses.</p>`,
  resultCols: [['Place', r => r.place], ['Result', r => esc(r.detail || '')]],
  playerScore: (p) => isOut(p.id) ? '✓' : p.count,
  playerStats(p) {
    const b = [];
    if (V.phase === 'play') { if (p.id === V.attacker) b.push('<span class="badge hl">⚔ attacks</span>'); if (p.id === V.defender) b.push('<span class="badge hl">🛡 defends</span>'); }
    if (isOut(p.id)) b.push('<span class="badge">safe</span>');
    if (V.durak === p.id) b.push('<span class="badge off">durak</span>');
    if (V.passed[p.id]) b.push('<span class="badge">done</span>');
    return b.join('') || `${p.count} cards`;
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    const m = mode(), mine = isMine(), dn = pname(V.defender), an = pname(V.attacker);
    if (m === 'attack') return { text: 'Your attack: select cards of one rank', mine: true };
    if (m === 'defend') return { text: unbeaten() ? 'Defend: click a card in your hand to beat an attack card — or take' : 'All beaten — waiting for the attackers', mine };
    if (isDef() && V.taking) return { text: 'You are taking the cards — others may still throw in' };
    if (mine) return { text: V.taking ? `${dn} is taking: throw in more, or press Done` : `${dn} beat everything: throw in more, or press Done`, mine: true };
    return { text: !V.table.length ? `${an} is attacking…` : `${an} attacks ${dn}…` };
  },
  table(V, el) {
    const others = V.players.filter(p => p.id !== V.me);
    const seats = `<div class="seats">${others.map(p => `<div class="seat ${V.actors.includes(p.id) ? 'turn' : ''}"><span class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}</span>${isOut(p.id) ? '<span>safe ✓</span>' : CardUI.backs(p.count)}<span>${p.count} card${p.count === 1 ? '' : 's'}${p.id === V.attacker ? ' · ⚔' : ''}${p.id === V.defender ? ' · 🛡' : ''}</span></div>`).join('')}</div>`;
    const targets = beatWith ? openTargets(beatWith).map(x => x.k) : [];
    const pairs = V.table.length ? `<div class="pairs">${V.table.map((t, k) => `<div class="pair">${CardUI.card(t.a, { key: 't', cls: targets.includes(k) ? 'target' : '', data: { att: k } })}${t.d ? `<div class="def">${CardUI.card(t.d, { key: 't' })}</div>` : ''}</div>`).join('')}</div>`
      : `<div class="note" style="margin:0;color:#d7efe0">${V.phase === 'play' ? 'The table is empty — ' + esc(pname(V.attacker)) + ' attacks' : ''}</div>`;
    const talon = `<div class="talon">${V.talon ? `<div class="tstack">${CardUI.card(V.trump, { cls: 'trumpcard tside', animate: false })}${V.talon > 1 ? CardUI.card(null, { back: true, cls: 'ttop' }) : ''}</div><span>${V.talon} left · trump ${Cards.SYM[trumpSuit()]}</span>` : `<div class="tsuit">${Cards.SYM[trumpSuit()]}</div><span>talon empty · trump</span>`}<span>discard ${V.discard}</span></div>`;
    el.innerHTML = seats + `<div class="mid">${pairs}${talon}</div>`;
    el.querySelectorAll('[data-att]').forEach(e => e.onclick = () => { if (beatWith && targets.includes(+e.dataset.att)) { send({ type: 'beat', attack: +e.dataset.att, card: beatWith }); beatWith = null; dsel.clear(); } });
  },
  hand(V, el) {
    const p = me(); if (!p || !p.hand) { el.innerHTML = ''; return; }
    const m = mode(), hand = Cards.sort(p.hand, { trump: trumpSuit() });
    [...dsel].forEach(c => { if (!hand.includes(c)) dsel.delete(c); });
    if (!m) { dsel.clear(); beatWith = null; }
    const hint = c => m === 'defend' ? openTargets(c).length > 0 || canTransfer(c) : m === 'throw' ? ranksOnTable().has(c[0]) : m === 'attack';
    el.innerHTML = `<div><h4>Your hand · trump ${Cards.SYM[trumpSuit()]}</h4>${CardUI.hand(hand, { selected: dsel, clickable: () => !!m, dim: c => !!m && !hint(c), key: 'h' })}</div>`;
    CardUI.onCard(el, clickCard);
  },
  actions(V, el) {
    const m = mode(), n = dsel.size, mine = isMine();
    let h = '';
    if (m === 'attack') h += `<button class="primary" id="dGo" ${n && roomFor(n) ? '' : 'disabled'}>⚔ Attack with ${n || '…'} card${n === 1 ? '' : 's'}</button><div class="note" style="margin:0">Select one card, or several of the same rank.</div>`;
    if (m === 'throw') h += `<button class="primary" id="dGo" ${n && roomFor(n) ? '' : 'disabled'}>Throw in ${n || '…'}</button>${mine ? '<button id="dPass">✓ Done</button>' : ''}<div class="note" style="margin:0">${roomFor(1) ? `Ranks on the table: ${[...ranksOnTable()].map(Cards.rankLabel).join(', ')}` : 'No room for more cards.'}</div>`;
    if (m === 'defend') {
      const tc = [...dsel].find(canTransfer);
      if (beatWith) h += `<div>Click the card on the table to beat with ${Cards.label(beatWith)}.</div>`;
      if (tc) h += `<button class="primary" id="dTransfer">↪ Pass it on with ${Cards.label(tc)}</button>`;
      h += `<button id="dTake">Take the cards</button>`;
      if (V.options.variant === 'perevodnoy' && !V.table.some(t => t.d)) h += `<div class="note" style="margin:0">Perevodnoy: select a ${Cards.rankLabel(V.table[0].a[0])} to pass the attack on.</div>`;
    }
    if (!m && V.phase === 'play') h += `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`;
    el.innerHTML = h;
    if ($('dGo')) $('dGo').onclick = () => { const cards = [...dsel]; dsel.clear(); send(m === 'attack' ? { type: 'attack', cards } : { type: 'throw', cards }); };
    if ($('dPass')) $('dPass').onclick = () => { dsel.clear(); send({ type: 'pass' }); };
    if ($('dTake')) $('dTake').onclick = () => { dsel.clear(); beatWith = null; send({ type: 'take' }); };
    if ($('dTransfer')) $('dTransfer').onclick = () => { const c = [...dsel].find(canTransfer); dsel.clear(); beatWith = null; send({ type: 'transfer', card: c }); };
  },
};
