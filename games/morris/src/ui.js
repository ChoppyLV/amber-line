// Nine Men's Morris page (uses shared/shell, shared/boardui with pan/zoom). Placing and moving are drag and drop
// (shared/drag.js): drag a man from your pile to a point, or along a line (anywhere when flying). After a mill, click
// the enemy man to remove (that stays a click). A click on a man only shows where it can go.
const MU = 90;   // grid unit: the board is 6 × 6 units
const KX = [0, 1, 2, 2, 2, 1, 0, 0], KY = [0, 0, 0, 1, 2, 2, 2, 1];   // k → corner/midpoint offsets in a square
const ptXY = i => { const s = Math.floor(i / 8), k = i % 8, size = 6 - 2 * s; return [(s + KX[k] * size / 2) * MU, (s + KY[k] * size / 2) * MU]; };
let mFrom = null;                                    // selected man (point), or 'pile'
const myTurnM = () => isMine() && V.phase === 'play';
const pileX = c => c === 'w' ? -110 : 6 * MU + 110;
// the points a man (or 'pile') can go to
function targetsOf(from) {
  if (!myTurnM() || V.removing) return [];
  if (from === 'pile') return V.hand[V.myColour] > 0 ? V.steps.filter(s => s.type === 'place').map(s => s.at) : [];
  return V.hand[V.myColour] > 0 ? [] : V.steps.filter(s => s.from === from).map(s => s.to);
}
const targetsSvg = from => targetsOf(from).map(i => { const [x, y] = ptXY(i); return `<circle cx="${x}" cy="${y}" r="22" fill="#7fe08a66" stroke="#2f8a3e" stroke-width="3"/>`; }).join('');
// the point whose cell (MU × MU around it) holds a board position
function pointAt(bx, by) {
  for (let i = 0; i < 24; i++) { const [x, y] = ptXY(i); if (Math.abs(bx - x) <= MU / 2 && Math.abs(by - y) <= MU / 2) return i; }
  return null;
}
// clicks on points: remove after a mill; otherwise a hint (moving is by dragging)
function clickPt(i) {
  if (!myTurnM()) return;
  if (V.removing) { if (V.removable.includes(i)) send({ type: 'remove', at: i }); else toast(V.cells[i] && V.cells[i] !== V.myColour ? 'That man is in a mill — take another' : 'Click a glowing enemy man', true); return; }
  if (mFrom !== null) { mFrom = null; render(); return; }
  if (V.hand[V.myColour] > 0) toast('Drag a man from your pile to a point');
  else if (V.cells[i] === V.myColour) toast('That man cannot move', true);
}
function dragHandlers() {
  const from = el => el.dataset.mm === 'pile' ? 'pile' : +el.dataset.mm;
  return {
    lift: el => { const t = targetsSvg(from(el)); return t || null; },
    drop: (el, pt) => {
      const f = from(el), to = pointAt(pt.x, pt.y);
      if (to === null || !targetsOf(f).includes(to)) return false;
      mFrom = null;
      send(f === 'pile' ? { type: 'place', at: to } : { type: 'move', from: f, to });
      return true;
    },
    click: el => { const f = from(el); mFrom = mFrom === f ? null : f; render(); },
    cancel: () => render(),
    // grab anywhere in the cell around the point (or around the pile's top man)
    square: el => { if (el.dataset.mm === 'pile') { const c = V.myColour, y = (V.hand[c] - 1) * 52 + 30; return { x: pileX(c) - 26, y: y - 26, w: 52, h: 52 }; } const [x, y] = ptXY(+el.dataset.mm); return { x: x - MU / 2, y: y - MU / 2, w: MU, h: MU }; },
  };
}
const man = (x, y, c, r, ring) => `<circle cx="${x + 2}" cy="${y + 3}" r="${r}" fill="#0005"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c === 'w' ? '#f6f1e4' : '#2a2420'}" stroke="${ring || (c === 'w' ? '#a99d84' : '#000')}" stroke-width="${ring ? 6 : 2}"/><circle cx="${x}" cy="${y}" r="${r * 0.6}" fill="none" stroke="${c === 'w' ? '#cfc4ad' : '#4a423c'}" stroke-width="2"/>`;
function boardSvg(V) {
  let h = `<rect x="-60" y="-60" width="${6 * MU + 120}" height="${6 * MU + 120}" rx="16" fill="#d9c08f"/>`;
  for (let s = 0; s < 3; s++) { const a = s * MU, w = (6 - 2 * s) * MU; h += `<rect x="${a}" y="${a}" width="${w}" height="${w}" fill="none" stroke="#3b2a14" stroke-width="5"/>`; }
  for (const k of [1, 3, 5, 7]) { const [x1, y1] = ptXY(k), [x2, y2] = ptXY(16 + k); h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#3b2a14" stroke-width="5"/>`; }
  const mine = myTurnM() && !V.removing, placing = mine && V.hand[V.myColour] > 0;
  const sources = new Set(mine && !placing ? V.steps.map(s => s.from) : []);
  const rem = new Set(myTurnM() && V.removing ? V.removable : []);
  const last = V.last || {};
  for (let i = 0; i < 24; i++) { const [x, y] = ptXY(i); h += `<circle cx="${x}" cy="${y}" r="10" fill="#3b2a14" data-pt="${i}"/>`; }
  if (mFrom !== null) h += `<g pointer-events="none">${targetsSvg(mFrom)}</g>`;
  for (let i = 0; i < 24; i++) {
    const [x, y] = ptXY(i), v = V.cells[i]; if (!v) continue;
    const ring = rem.has(i) ? '#ff5a4a' : mFrom === i ? '#7fe08a' : sources.has(i) ? '#ffd36b' : (last.at === i || last.to === i) ? '#8fb7ff' : null;
    h += `<g ${sources.has(i) ? `data-mm="${i}"` : `data-pt="${i}"`} class="mman">${man(x, y, v, 27, ring)}</g>`;
  }
  if (last.removed !== undefined) { const [x, y] = ptXY(last.removed); h += `<text x="${x}" y="${y + 8}" text-anchor="middle" font-size="24" fill="#a33" pointer-events="none">✕</text>`; }
  // men still in hand, along the sides; while placing, the last one of my pile is the one to drag
  ['w', 'b'].forEach(c => {
    for (let j = 0; j < V.hand[c]; j++) {
      const top = placing && c === V.myColour && j === V.hand[c] - 1, x = pileX(c), y = j * 52 + 30;
      h += top ? `<g data-mm="pile">${man(x, y, c, 22, mFrom === 'pile' ? '#7fe08a' : '#ffd36b')}</g>` : `<g pointer-events="none">${man(x, y, c, 20)}</g>`;
    }
  });
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 700,
  rules: `<p><b>Goal:</b> leave your opponent with fewer than 3 men, or with no move.</p>
  <p><b>Placing:</b> each player has 9 men. Take turns placing one on an empty point (white starts).</p>
  <p><b>Moving:</b> when all men are placed, take turns moving one along a line to an adjacent empty point.</p>
  <p><b>Mills:</b> three of your men in a row on a line form a <b>mill</b> — then remove one enemy man, but not one that is in a mill unless all of them are. You can open a mill and close it again to make a new one.</p>
  <p><b>Flying</b> (lobby option, on by default): with only 3 men left you may move a man to any empty point.</p>
  <p><b>Draw:</b> 50 moves each without a mill.</p>
  <p><b>How to move here:</b> drag a man from your pile (glowing ring) to a point; later drag your men along the lines (anywhere when flying). Green rings show where it can go; clicking a man shows them too. After a mill, click the enemy man to remove.</p>`,
  resultCols: [['Place', r => r.place], ['Men left', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.men,
  playerStats(p) { return `<span class="badge">${p.colour === 'w' ? '⚪ white' : '⚫ black'}${p.inHand ? ` · ${p.inHand} to place` : ''}</span>${V.actors.includes(p.id) ? '<span class="badge hl">to play</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (!isMine()) return { text: `${pname(V.actors[0])} is thinking…` };
    if (V.removing) return { text: 'Mill! Click an enemy man to remove it', mine: true };
    if (V.hand[V.myColour] > 0) return { text: `Drag a man from your pile to a point (${V.hand[V.myColour]} left)`, mine: true };
    return { text: V.flying ? 'You can fly: drag a man to any empty point' : 'Drag a man along a line', mine: true };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -380, y: -90, w: 6 * MU + 760, h: 6 * MU + 180 }, 'morris');
    if (!myTurnM() || V.removing || (mFrom !== null && !targetsOf(mFrom).length)) mFrom = null;
    if (DragMove.busy()) return;                          // don't redraw under a man being held
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-pt]', e => clickPt(+e.dataset.pt));
    DragMove.bind(B, '[data-mm]', dragHandlers());
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div>⚪ white · ⚫ black · ✕ just removed</div>${me ? `<div>You play <b>${me.colour === 'w' ? 'white' : 'black'}</b></div>` : ''}<div style="opacity:.85">Three in a row on a line = mill → remove a man</div>`);
    B.info(V.quiet >= 40 ? `Moves without a mill: ${Math.floor(V.quiet / 2)}/50` : '');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">${V.players.map(p => `${esc(p.name)}: ${p.men} men${p.inHand ? ` (${p.inHand} to place)` : ''}`).join(' · ')}</div>`; },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    el.innerHTML = `<button id="mResign">Resign</button>`;
    $('mResign').onclick = () => { if ($('mResign').dataset.sure) send({ type: 'resign' }); else { $('mResign').dataset.sure = 1; $('mResign').textContent = 'Click again to resign'; } };
  },
};
