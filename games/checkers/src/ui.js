// Russian checkers page (uses shared/shell, shared/boardui with pan/zoom). Moves are drag and drop (shared/drag.js):
// drag a piece to where it lands; a multi-capture is dragged one jump at a time — the piece waits on its landing
// square, still picked, until the capture is complete (then the move is sent). A click on a piece only shows its moves.
const CK = 70;
let ckPath = [];
const flip = () => V.myColour === 'b';
const pos = i => { let x = i % 8, y = Math.floor(i / 8); if (flip()) { x = 7 - x; y = 7 - y; } return [x * CK, y * CK]; };
const sqAt = (bx, by) => { let x = Math.floor(bx / CK), y = Math.floor(by / CK); if (x < 0 || x > 7 || y < 0 || y > 7) return null; if (flip()) { x = 7 - x; y = 7 - y; } return y * 8 + x; };
const myMove = () => isMine() && V.moves;
const prefixMoves = path => myMove() ? V.moves.filter(m => path.every((s, k) => m.path[k] === s)) : [];
const nextSquares = path => [...new Set(prefixMoves(path).map(m => m.path[path.length]).filter(x => x !== undefined))];
// the path being picked up from piece i: the current one mid-capture, else a fresh one
const pathFor = i => ckPath.length > 1 ? ckPath : [i];
function targetsSvg(path) {
  return nextSquares(path).map(i => { const [x, y] = pos(i); return `<circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="14" fill="#7fe08a" opacity=".85"/>`; }).join('');
}
// a click on a square or a piece that can't move: say why (compulsory capture), clear a fresh selection
function clickSq(i) {
  if (!myMove()) return;
  if (Engine.side(V.cells[i]) === V.myColour && !V.moves.some(m => m.path[0] === i) && ckPath.length < 2) toast(V.moves.some(m => m.caps.length) ? 'You must capture — with a piece that can' : 'That piece cannot move', true);
  if (ckPath.length === 1) { ckPath = []; render(); }
}
function dragHandlers() {
  return {
    lift: el => { const path = pathFor(+el.dataset.ck); return myMove() && nextSquares(path).length ? targetsSvg(path) : null; },
    drop: (el, pt) => {
      const path = pathFor(+el.dataset.ck), to = sqAt(pt.x, pt.y);
      if (to === null) return false;
      const next = path.concat([to]), ms = prefixMoves(next);
      if (!ms.length) return false;
      const done = ms.find(m => m.path.length === next.length);
      if (done && ms.length === 1) { ckPath = []; send({ type: 'move', path: done.path }); return true; }
      ckPath = next; render(); return true;                       // more jumps to come: the piece stays picked
    },
    click: el => { const i = +el.dataset.ck; if (ckPath.length < 2) ckPath = ckPath[0] === i ? [] : [i]; render(); },
    cancel: () => render(),
    square: el => { const [x, y] = pos(ckPath.length > 1 ? ckPath[ckPath.length - 1] : +el.dataset.ck); return { x, y, w: CK, h: CK }; },   // grab anywhere on the square
  };
}
function pieceSvg(v, x, y, ring, attrs) {
  const w = Engine.side(v) === 'w';
  return `<g ${attrs} class="ckp"><circle cx="${x + CK / 2}" cy="${y + CK / 2 + 3}" r="26" fill="#0006"/><circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="26" fill="${w ? '#f4efe4' : '#262220'}" stroke="${ring || (w ? '#b9ae98' : '#000')}" stroke-width="${ring ? 5 : 2}"/><circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="17" fill="none" stroke="${w ? '#c9bfa9' : '#4a4440'}" stroke-width="2"/>${Engine.isKing(v) ? `<text x="${x + CK / 2}" y="${y + CK / 2 + 9}" text-anchor="middle" font-size="26" fill="${w ? '#a07a1a' : '#ffd36b'}">♛</text>` : ''}</g>`;
}
function boardSvg(V) {
  let h = '';
  for (let i = 0; i < 64; i++) {
    const [x, y] = pos(i), d = Engine.dark(i);
    h += `<rect x="${x}" y="${y}" width="${CK}" height="${CK}" fill="${d ? '#7a4f2e' : '#ecd9b6'}" ${d ? `data-sq="${i}"` : ''}/>`;
  }
  // coordinates
  for (let k = 0; k < 8; k++) {
    const file = flip() ? 'hgfedcba'[k] : 'abcdefgh'[k], rank = flip() ? k + 1 : 8 - k;
    h += `<text x="${k * CK + CK / 2}" y="${8 * CK + 18}" text-anchor="middle" font-size="14" fill="#cbb">${file}</text><text x="-14" y="${k * CK + CK / 2 + 5}" text-anchor="middle" font-size="14" fill="#cbb">${rank}</text>`;
  }
  if (V.last) {
    V.last.path.forEach(i => { const [x, y] = pos(i); h += `<rect x="${x + 3}" y="${y + 3}" width="${CK - 6}" height="${CK - 6}" fill="none" stroke="#ffd36b" stroke-width="3" opacity=".7" pointer-events="none"/>`; });
  }
  const movable = new Set(myMove() ? V.moves.map(m => m.path[0]) : []);
  const mid = ckPath.length > 1, from = ckPath[0], at = ckPath[ckPath.length - 1];
  // the jumps made so far in this move, and the pieces they took (still on the board until the move ends)
  const jumped = new Set(); if (mid) { const m = prefixMoves(ckPath)[0]; if (m) m.caps.slice(0, ckPath.length - 1).forEach(c => jumped.add(c)); }
  ckPath.slice(0, -1).forEach(i => { const [x, y] = pos(i); h += `<circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="9" fill="#ffd36b" pointer-events="none"/>`; });
  if (ckPath.length === 1) h += targetsSvg(ckPath).replace(/<circle /g, '<circle pointer-events="none" ');
  for (let i = 0; i < 64; i++) {
    const v = V.cells[i]; if (!v || (mid && i === from)) continue;
    const [x, y] = pos(i), sel = ckPath[0] === i, can = movable.has(i) && !mid;
    if (jumped.has(i)) { h += `<g opacity=".35" pointer-events="none">${pieceSvg(v, x, y, '#ff5a4a', '')}</g>`; continue; }
    h += pieceSvg(v, x, y, sel ? '#7fe08a' : can ? '#ffd36b' : null, can ? `data-ck="${i}"` : `data-sq="${i}"`);
  }
  if (mid) { const [x, y] = pos(at); h += pieceSvg(V.cells[from], x, y, '#7fe08a', `data-ck="${from}"`); h += targetsSvg(ckPath).replace(/<circle /g, '<circle pointer-events="none" '); }
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 700,
  rules: `<p><b>Russian checkers</b> on the dark squares of an 8 × 8 board. 12 men each; white moves first.</p>
  <p><b>Men</b> move one square diagonally forward. <b>Capturing is compulsory</b>: jump an adjacent enemy piece onto the empty square behind it — men capture <b>forwards and backwards</b> — and keep jumping while you can. You may choose any capturing sequence (it doesn't have to be the longest).</p>
  <p>Captured pieces are removed when the move ends and can't be jumped twice.</p>
  <p><b>Kings:</b> a man reaching the far row is crowned at once — if it can capture on as a king, it continues in the same move. Kings fly: they move any distance diagonally and capture a piece at any distance, landing on any empty square beyond it (if one landing square lets the capture continue, you must land there).</p>
  <p><b>End:</b> you lose when you can't move. Draw after 15 moves each with only kings moving and no capture.</p>
  <p><b>How to move here:</b> drag a piece to the square it lands on (green dots show where it can go; clicking a piece shows them too). For a multi-capture drag one jump at a time — the piece stays picked until the capture is complete.</p>`,
  resultCols: [['Place', r => r.place], ['Colour', r => esc(r.detail || '')], ['Pieces left', r => r.score]],
  playerScore: p => p.pieces,
  playerStats(p) { return `<span class="badge">${p.colour === 'w' ? '⚪ white' : '⚫ black'}</span>${V.phase === 'play' && V.actors.includes(p.id) ? '<span class="badge hl">to move</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: ckPath.length > 1 ? 'Keep jumping: drag the piece on' : V.moves.some(m => m.caps.length) ? 'You must capture! Drag a piece' : 'Your move: drag a piece', mine: true };
    return { text: `${pname(V.actors[0])} is thinking…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -200, y: -20, w: 8 * CK + 400, h: 8 * CK + 50 }, 'checkers');
    if (!myMove() || (ckPath.length && !prefixMoves(ckPath).length)) ckPath = [];
    if (DragMove.busy()) return;                          // don't redraw under a piece being held
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-sq]', e => clickSq(+e.dataset.sq));
    DragMove.bind(B, '[data-ck]', dragHandlers());
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div>⚪ white · ⚫ black · ♛ king</div>${me ? `<div>You play <b>${me.colour === 'w' ? 'white' : 'black'}</b></div>` : ''}<div style="opacity:.85">Captures are compulsory · men capture backwards · kings fly</div>`);
    B.info(V.quiet >= 10 ? `King moves without capture: ${Math.floor(V.quiet / 2)}/15` : '');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">Captured: white took ${V.captured.w} · black took ${V.captured.b}</div>`; },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    el.innerHTML = `${ckPath.length ? `<button id="ckCancel">${ckPath.length > 1 ? 'Take back these jumps' : 'Cancel selection'}</button>` : ''}<button id="ckResign">Resign</button>`;
    if ($('ckCancel')) $('ckCancel').onclick = () => { ckPath = []; render(); };
    $('ckResign').onclick = () => { if ($('ckResign').dataset.sure) send({ type: 'resign' }); else { $('ckResign').dataset.sure = 1; $('ckResign').textContent = 'Click again to resign'; } };
  },
};
