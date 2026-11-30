// Russian checkers page (uses shared/shell, shared/boardui with pan/zoom). Click a piece, then the square(s) it
// lands on — for a multi-capture click each landing square in turn (the move is sent when it is complete).
const CK = 70;
let ckPath = [];
const flip = () => V.myColour === 'b';
const pos = i => { let x = i % 8, y = Math.floor(i / 8); if (flip()) { x = 7 - x; y = 7 - y; } return [x * CK, y * CK]; };
const myMove = () => isMine() && V.moves;
const prefixMoves = () => myMove() ? V.moves.filter(m => ckPath.every((s, k) => m.path[k] === s)) : [];
function clickSq(i) {
  if (!myMove()) return;
  if (!ckPath.length || (Engine.side(V.cells[i]) === V.myColour && i !== ckPath[0] && ckPath.length === 1)) {
    if (V.moves.some(m => m.path[0] === i)) { ckPath = [i]; render(); return; }
    if (Engine.side(V.cells[i]) === V.myColour) { toast(V.moves.some(m => m.caps.length) ? 'You must capture — with a piece that can' : 'That piece cannot move', true); return; }
    return;
  }
  if (i === ckPath[ckPath.length - 1] && ckPath.length === 1) { ckPath = []; render(); return; }
  const next = ckPath.concat([i]), ms = V.moves.filter(m => next.every((s, k) => m.path[k] === s));
  if (!ms.length) { toast('Not a legal landing square', true); return; }
  const done = ms.find(m => m.path.length === next.length);
  if (done && ms.length === 1) { ckPath = []; send({ type: 'move', path: done.path }); return; }
  ckPath = next; render();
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
    V.last.path.forEach(i => { const [x, y] = pos(i); h += `<rect x="${x + 3}" y="${y + 3}" width="${CK - 6}" height="${CK - 6}" fill="none" stroke="#ffd36b" stroke-width="3" opacity=".7"/>`; });
  }
  const pm = prefixMoves(), movable = new Set(myMove() ? V.moves.map(m => m.path[0]) : []);
  const targets = new Set(ckPath.length ? pm.map(m => m.path[ckPath.length]).filter(x => x !== undefined) : []);
  targets.forEach(i => { const [x, y] = pos(i); h += `<circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="14" fill="#7fe08a" opacity=".8" data-sq="${i}" class="cktarget"/>`; });
  ckPath.slice(1).forEach(i => { const [x, y] = pos(i); h += `<circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="9" fill="#ffd36b" data-sq="${i}"/>`; });
  for (let i = 0; i < 64; i++) {
    const v = V.cells[i]; if (!v) continue;
    const [x, y] = pos(i), w = Engine.side(v) === 'w', sel = ckPath[0] === i, can = movable.has(i) && !ckPath.length;
    h += `<g data-sq="${i}" class="ckp ${can ? 'can' : ''}"><circle cx="${x + CK / 2}" cy="${y + CK / 2 + 3}" r="26" fill="#0006"/><circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="26" fill="${w ? '#f4efe4' : '#262220'}" stroke="${sel ? '#7fe08a' : can ? '#ffd36b' : w ? '#b9ae98' : '#000'}" stroke-width="${sel || can ? 5 : 2}"/><circle cx="${x + CK / 2}" cy="${y + CK / 2}" r="17" fill="none" stroke="${w ? '#c9bfa9' : '#4a4440'}" stroke-width="2"/>${Engine.isKing(v) ? `<text x="${x + CK / 2}" y="${y + CK / 2 + 9}" text-anchor="middle" font-size="26" fill="${w ? '#a07a1a' : '#ffd36b'}">♛</text>` : ''}</g>`;
  }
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
  <p><b>How to move here:</b> click a piece, then the square it lands on; for a multi-capture click each landing square in turn.</p>`,
  resultCols: [['Place', r => r.place], ['Colour', r => esc(r.detail || '')], ['Pieces left', r => r.score]],
  playerScore: p => p.pieces,
  playerStats(p) { return `<span class="badge">${p.colour === 'w' ? '⚪ white' : '⚫ black'}</span>${V.phase === 'play' && V.actors.includes(p.id) ? '<span class="badge hl">to move</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: ckPath.length ? 'Click where it lands' : V.moves.some(m => m.caps.length) ? 'You must capture!' : 'Your move: click a piece', mine: true };
    return { text: `${pname(V.actors[0])} is thinking…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -200, y: -20, w: 8 * CK + 400, h: 8 * CK + 50 }, 'checkers');
    if (!myMove()) ckPath = [];
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-sq]', e => clickSq(+e.dataset.sq));
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div>⚪ white · ⚫ black · ♛ king</div>${me ? `<div>You play <b>${me.colour === 'w' ? 'white' : 'black'}</b></div>` : ''}<div style="opacity:.85">Captures are compulsory · men capture backwards · kings fly</div>`);
    B.info(V.quiet >= 10 ? `King moves without capture: ${Math.floor(V.quiet / 2)}/15` : '');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">Captured: white took ${V.captured.w} · black took ${V.captured.b}</div>`; },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    el.innerHTML = `${ckPath.length ? '<button id="ckCancel">Cancel selection</button>' : ''}<button id="ckResign">Resign</button>`;
    if ($('ckCancel')) $('ckCancel').onclick = () => { ckPath = []; render(); };
    $('ckResign').onclick = () => { if ($('ckResign').dataset.sure) send({ type: 'resign' }); else { $('ckResign').dataset.sure = 1; $('ckResign').textContent = 'Click again to resign'; } };
  },
};
