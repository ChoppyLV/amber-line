// Mancala page (uses shared/shell, shared/boardui with pan/zoom). Your pits are the bottom row (sowing runs left
// → right into your store on the right, then along the top row); click one of your pits to sow it.
const PITW = 90, PY = [70, 200];
function pitPos(p, me) {
  const mine = me === 1 ? p >= 7 : p < 7, k = p < 7 ? p : p - 7;   // k = 0..5 along the owner's row, 6 = store
  if (k === 6) return mine ? { x: 7 * PITW, y: 135, store: true } : { x: 0, y: 135, store: true };
  return mine ? { x: (k + 1) * PITW, y: PY[1] } : { x: (6 - k) * PITW, y: PY[0] };
}
function seedsSvg(cx, cy, n, wide) {
  let h = ''; const show = Math.min(n, 18);
  for (let k = 0; k < show; k++) {   // a deterministic little scatter
    const a = k * 2.4, r = 6 + (k % 6) * 3.2 * (wide ? 1.2 : 1);
    h += `<circle cx="${cx + Math.cos(a) * r * (wide ? 0.8 : 1)}" cy="${cy + Math.sin(a) * r * (wide ? 2.2 : 1)}" r="6" fill="hsl(${(k * 47) % 360},55%,62%)" stroke="#0005"/>`;
  }
  return h;
}
function boardSvg(V) {
  const me = V.mySide >= 0 ? V.mySide : 0, mine = isMine();
  let h = `<rect x="${PITW / 2 - 50}" y="0" width="${7 * PITW + 20}" height="270" rx="60" fill="#8a5a2b" stroke="#5a3a1a" stroke-width="6"/>`;
  for (let p = 0; p < 14; p++) {
    const q = pitPos(p, me), n = V.board[p], own = (p < 7 ? 0 : 1) === me, can = mine && own && !q.store && n > 0;
    const hl = V.last && (V.last.pit === p ? '#ffd36b' : V.last.lastPit === p ? '#8fb7ff' : null);
    if (q.store) h += `<rect x="${q.x - 36}" y="30" width="72" height="210" rx="34" fill="#5e3b1a" stroke="${hl || '#3a230e'}" stroke-width="${hl ? 4 : 2}"/>`;
    else h += `<circle cx="${q.x}" cy="${q.y}" r="38" fill="#5e3b1a" stroke="${can ? '#7fe08a' : hl || '#3a230e'}" stroke-width="${can || hl ? 4 : 2}" ${can ? `data-pit="${p}" class="mpit"` : ''}/>`;
    h += `<g pointer-events="none">${seedsSvg(q.x, q.store ? 135 : q.y, n, q.store)}</g>`;
    h += `<text x="${q.x}" y="${q.store ? 270 - 8 : q.y + (q.y < 135 ? -46 : 58)}" text-anchor="middle" font-size="18" font-weight="700" fill="#f3e2c2" pointer-events="none">${n}</text>`;
    if (can) h += `<circle cx="${q.x}" cy="${q.y}" r="38" fill="transparent" data-pit="${p}" class="mpit"/>`;
  }
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 800,
  rules: `<p><b>Goal:</b> more seeds in your store (the big pit on your right) at the end.</p>
  <p><b>Sowing:</b> pick up all seeds from one of your six pits (bottom row) and drop them one by one into the following pits, counter-clockwise: along your row, into your store, then along your opponent's row. You never sow into your opponent's store.</p>
  <p><b>Extra turn:</b> if your last seed lands in your store, move again.</p>
  <p><b>Capture:</b> if your last seed lands in one of your own empty pits and the pit opposite has seeds, both go into your store.</p>
  <p><b>End:</b> when one player's six pits are all empty, the other player puts the seeds left on their side into their own store. Most seeds wins.</p>`,
  resultCols: [['Place', r => r.place], ['Seeds', r => r.score]],
  playerScore: p => p.store,
  playerStats(p) { return V.actors.includes(p.id) ? '<span class="badge hl">to move</span>' : ''; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: V.last && V.last.again && V.last.side === V.mySide ? 'Last seed in your store — move again!' : 'Your move: click one of your pits (bottom row)', mine: true };
    return { text: `${pname(V.actors[0])} is thinking…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -160, y: -40, w: 8 * PITW + 320, h: 350 }, 'mancala');
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-pit]', e => send({ type: 'sow', pit: +e.dataset.pit }));
    const me = V.mySide >= 0 ? V.mySide : 0, opp = V.players[1 - me];
    B.legend(`<div>Bottom row + right store: ${esc(V.players[me] ? V.players[me].name : '')}</div><div>Top row + left store: ${esc(opp ? opp.name : '')}</div><div style="opacity:.85">Sowing runs counter-clockwise · ● yellow ring = last pit sown from, blue = last seed</div>`);
    B.info(V.last && V.last.capture ? `${esc(pname(V.players[V.last.side].id))} captured ${V.last.capture}` : '');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">Stores: ${V.players.map(p => `${esc(p.name)} ${p.store}`).join(' · ')}</div>`; },
  actions(V, el) { el.innerHTML = `<div class="note" style="margin:0">${isMine() ? 'Click a pit with a green ring.' : esc($('banner').textContent)}</div>`; },
};
