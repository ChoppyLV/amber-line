// Chess page (shared/shell + shared/boardui with pan/zoom). Click a piece then a square, or drag it; dots show the
// legal moves. Promotion asks in a docked sheet (the board stays visible). The board is flipped for Black. Clocks tick
// locally from the last state; on the host they are authoritative: moves are stamped with the host's time before the
// engine applies and records them, and the host claims a fallen flag.
const CS = 70;                                       // square size in board units
let chSel = null, chDrag = null, chPromo = null, chV = null, chRecv = 0, chFlagSeq = -1;
const PIECE_ORDER = 'pnbrq';

// ---- host: stamp moves/flags with the host's clock before they are applied and recorded ----
(function () {
  const _act = Engine.act;
  Engine.act = function (g, pid, a) {
    if (typeof G !== 'undefined' && g === G && g.clock && a && (a.type === 'move' || a.type === 'flag')) a.at = Date.now();
    return _act.call(this, g, pid, a);
  };
})();

// ---- plain SVG pieces (drawn here, 100 × 100 box) ----
const PIECE_SVG = {
  p: '<circle cx="50" cy="30" r="12"/><path d="M38 79 Q39 58 44 46 L56 46 Q61 58 62 79 Z"/><ellipse cx="50" cy="46" rx="13" ry="4.5"/>',
  r: '<path d="M31 79 L34 42 L66 42 L69 79 Z"/><path d="M27 42 L27 21 L36 21 L36 28 L45 28 L45 21 L55 21 L55 28 L64 28 L64 21 L73 21 L73 42 Z"/>',
  n: '<path d="M33 79 L35 63 C35 53 41 47 44 41 L31 47 C26 49 22 44 24 40 L39 25 C42 20 46 16 52 16 L54 9 L59 18 C70 22 75 37 73 53 C71 63 67 70 67 79 Z"/><circle cx="44" cy="29" r="2.8" class="det"/>',
  b: '<path d="M36 79 Q38 62 44 53 L56 53 Q62 62 64 79 Z"/><path d="M50 17 C35 31 35 46 42 53 L58 53 C65 46 65 31 50 17 Z"/><path d="M53 29 L46 41" class="det" fill="none" stroke-width="3.5"/><circle cx="50" cy="13" r="4.5"/>',
  q: '<path d="M30 70 L23 33 L37 52 L38 23 L46 48 L50 19 L54 48 L62 23 L63 52 L77 33 L70 70 Z"/><circle cx="23" cy="31" r="4.5"/><circle cx="38" cy="21" r="4.5"/><circle cx="50" cy="17" r="4.5"/><circle cx="62" cy="21" r="4.5"/><circle cx="77" cy="31" r="4.5"/><rect x="30" y="68" width="40" height="11" rx="3"/>',
  k: '<path d="M31 71 C23 52 34 40 50 47 C66 40 77 52 69 71 Z"/><rect x="47" y="12" width="6" height="27" rx="1.5"/><rect x="39.5" y="18" width="21" height="6" rx="1.5"/><path d="M50 38 L50 47" fill="none"/><rect x="30" y="69" width="40" height="10" rx="3"/>',
};
const BASE_SVG = '<rect x="24" y="79" width="52" height="10" rx="3"/>';
function pieceSvg(code, x, y, size, extra) {         // code 'wN' / 'bp'
  const w = code[0] === 'w', t = code[1].toLowerCase();
  return `<g class="chp ${w ? 'w' : 'b'}" transform="translate(${x} ${y}) scale(${size / 100})" ${extra || ''}>${PIECE_SVG[t]}${BASE_SVG}</g>`;
}
const pieceIcon = (code, px) => `<svg width="${px}" height="${px}" viewBox="0 0 100 100" style="vertical-align:middle">${pieceSvg(code, 0, 0, 100)}</svg>`;

// ---- geometry ----
const flip = () => V && V.myColour === 'b';
const fileOf = s => s.charCodeAt(0) - 97, rankOf = s => +s[1] - 1;
const sqXY = s => flip() ? [(7 - fileOf(s)) * CS, rankOf(s) * CS] : [fileOf(s) * CS, (7 - rankOf(s)) * CS];
const sqAt = (bx, by) => { let f = Math.floor(bx / CS), r = 7 - Math.floor(by / CS); if (flip()) { f = 7 - f; r = 7 - r; } return f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null; };
const idxOf = s => rankOf(s) * 8 + fileOf(s);
const myMoves = () => (isMine() && V.moves) || [];
const movesFrom = s => myMoves().filter(m => m.from === s);
const opp = c => c === 'w' ? 'b' : 'w';
const colourName = c => c === 'w' ? 'White' : 'Black';

// ---- clocks ----
function clockMs(c) {
  if (!V || !V.clock) return null;
  let t = V.clock[c];
  if (V.clock.running === c && V.phase === 'play') t -= performance.now() - chRecv;
  return Math.max(0, t);
}
function fmtClock(ms) {
  if (ms === null) return '';
  const s = ms < 10000 ? ms / 1000 : Math.ceil(ms / 1000);
  if (ms < 10000) return '0:' + s.toFixed(1).padStart(4, '0');
  return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
}
setInterval(() => {
  if (!V || !V.clock || V.phase === 'lobby') return;
  document.querySelectorAll('[data-clock]').forEach(e => { const c = e.dataset.clock, ms = clockMs(c); e.textContent = fmtClock(ms); e.classList.toggle('low', ms !== null && ms < 20000); });
  // the host ends the game when the side to move has run out of time
  if (NET.role === 'host' && G && G.phase === 'play' && G.clock && G.seq !== chFlagSeq) {
    const turn = G.fen.split(' ')[1];
    if (Engine.timeLeft(G, turn, Date.now()) <= 0) { chFlagSeq = G.seq; send({ type: 'flag' }); }
  }
}, 200);

// ---- moving ----
function tryMove(from, to) {
  const ms = myMoves().filter(m => m.from === from && m.to === to);
  if (!ms.length) return false;
  if (ms.length > 1) { chPromo = { from, to }; openPromo(); return true; }
  chSel = null; send({ type: 'move', from, to });
  return true;
}
function openPromo() {
  const c = V.myColour;
  openModal('promo', `<h2>Promote to…</h2><div class="chpromo">${['q', 'r', 'b', 'n'].map(t => `<button data-promo="${t}" title="${{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[t]}">${pieceIcon(c + t.toUpperCase(), 48)}<span>${{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[t]}</span></button>`).join('')}</div>
    <button id="chPromoCancel" style="width:100%;margin-top:10px">Cancel</button>`);
  document.querySelectorAll('[data-promo]').forEach(b => b.onclick = () => { const p = chPromo; chPromo = null; chSel = null; closeModal(); if (p && isMine()) send({ type: 'move', from: p.from, to: p.to, promo: b.dataset.promo }); });
  $('chPromoCancel').onclick = () => { chPromo = null; closeModal(); render(); };
}
function clickSq(s) {
  if (!isMine() || chDrag) return;
  if (chSel && chSel !== s && tryMove(chSel, s)) return;
  if (movesFrom(s).length && s !== chSel) chSel = s;
  else { if (V.board[idxOf(s)] && V.board[idxOf(s)][0] === V.myColour && s !== chSel) toast('That piece has no legal move', true); chSel = null; }
  render();
}
// drag: pointer events on my movable pieces (stopPropagation keeps PanZoom from panning)
function startDrag(ev, s, el, B) {
  ev.stopPropagation(); ev.preventDefault();
  const p0 = B.pz.toBoard(ev.clientX, ev.clientY), [x, y] = sqXY(s);
  chDrag = { s, el, B, x0: ev.clientX, y0: ev.clientY, moved: false, off: [p0.x - x, p0.y - y] };
  el.parentNode.appendChild(el);   // on top
  const move = e => {
    if (!chDrag) return;
    if (!chDrag.moved && Math.hypot(e.clientX - chDrag.x0, e.clientY - chDrag.y0) > 5) { chDrag.moved = true; chSel = s; el.classList.add('dragging'); showTargets(B, s); }
    if (chDrag.moved) { const p = B.pz.toBoard(e.clientX, e.clientY); el.setAttribute('transform', `translate(${p.x - CS * 0.55} ${p.y - CS * 0.6}) scale(${CS * 1.1 / 100})`); }
  };
  const up = e => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    const d = chDrag; chDrag = null; if (!d) return;
    if (!d.moved) { clickSq(s); return; }
    const p = B.pz.toBoard(e.clientX, e.clientY), to = sqAt(p.x, p.y);
    if (!(to && to !== s && tryMove(s, to))) render();
  };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}
function showTargets(B, s) {
  B.layer.querySelectorAll('.chdot').forEach(e => e.remove());
  B.layer.querySelector('.chdots').innerHTML = targetDots(s);
}
function targetDots(s) {
  const seen = new Set();
  return movesFrom(s).filter(m => !seen.has(m.to) && seen.add(m.to)).map(m => {
    const [x, y] = sqXY(m.to), cap = V.board[idxOf(m.to)] || (V.board[idxOf(m.from)][1] === 'P' && m.from[0] !== m.to[0]);
    return cap ? `<circle class="chdot" cx="${x + CS / 2}" cy="${y + CS / 2}" r="${CS / 2 - 4}" fill="none" stroke="#14551f88" stroke-width="6"/>`
      : `<circle class="chdot" cx="${x + CS / 2}" cy="${y + CS / 2}" r="${CS * 0.15}" fill="#14551f80"/>`;
  }).join('');
}

// ---- the board ----
// a player's strip above / below the board: [clock] name, captured pieces, material lead (clock on the left: the zoom
// buttons sit top right and the legend bottom left)
function stripSvg(c, y) {
  const p = V.players.find(q => q.colour === c); if (!p) return '';
  const caps = (V.captured[c] || []).slice().sort((a, b) => PIECE_ORDER.indexOf(a) - PIECE_ORDER.indexOf(b));
  const diff = V.material[c] - V.material[opp(c)];
  const toMove = V.phase === 'play' && V.turn === c, run = toMove && V.clock && V.clock.running;
  let h = '<g class="chstrip">', x = 0;
  if (V.clock) {
    h += `<rect x="0" y="${y + 2}" width="116" height="42" rx="8" fill="${run ? '#f2f2ea' : '#0008'}" stroke="${toMove ? '#ffd36b' : 'none'}" stroke-width="2"/><text data-clock="${c}" class="chclock" x="58" y="${y + 32}" text-anchor="middle" font-size="25" font-weight="700" fill="${run ? '#111' : '#e8e8e0'}">${fmtClock(clockMs(c))}</text>`;
    x = 128;
  }
  h += `<circle cx="${x + 8}" cy="${y + 16}" r="7" fill="${c === 'w' ? '#f4efe4' : '#26221f'}" stroke="#000" stroke-width="1.5"/>`
    + `<text x="${x + 22}" y="${y + 22}" font-size="19" font-weight="700" fill="${toMove ? '#ffd36b' : '#eef1e8'}">${esc(p.name)}${p.id === V.me ? ' (you)' : ''}${p.bot ? ' 🤖' : ''}</text>`;
  if (caps.length) h += `<rect x="${x}" y="${y + 27}" width="${caps.length * 15 + 12}" height="24" rx="6" fill="#d9c7a5" opacity=".9"/>`;
  caps.forEach((t, k) => { h += pieceSvg(opp(c) + t.toUpperCase(), x + 4 + k * 15, y + 28, 21); });
  if (diff > 0) h += `<text x="${x + (caps.length ? caps.length * 15 + 20 : 0)}" y="${y + 45}" font-size="15" font-weight="700" fill="#c9cdd0">+${diff}</text>`;
  return h + '</g>';
}
function boardSvg() {
  const last = V.last ? [V.last.from, V.last.to] : [];
  let h = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const s = 'abcdefgh'[f] + (r + 1), [x, y] = sqXY(s), light = (f + r) % 2 === 1;
    h += `<rect x="${x}" y="${y}" width="${CS}" height="${CS}" fill="${light ? '#f0d9b5' : '#b58863'}" data-sq="${s}"/>`;
    if (last.includes(s)) h += `<rect x="${x}" y="${y}" width="${CS}" height="${CS}" fill="#cdd26a" opacity=".55" pointer-events="none"/>`;
    if (s === chSel) h += `<rect x="${x}" y="${y}" width="${CS}" height="${CS}" fill="#6a9f4a" opacity=".6" pointer-events="none"/>`;
    if (s === V.check) h += `<rect x="${x}" y="${y}" width="${CS}" height="${CS}" fill="url(#chcheck)" pointer-events="none"/>`;
    // coordinates on the edge squares, lichess-style
    const showFile = flip() ? r === 7 : r === 0, showRank = flip() ? f === 7 : f === 0;
    if (showFile) h += `<text x="${x + CS - 5}" y="${y + CS - 5}" text-anchor="end" font-size="12" font-weight="700" fill="${light ? '#b58863' : '#f0d9b5'}" pointer-events="none">${'abcdefgh'[f]}</text>`;
    if (showRank) h += `<text x="${x + 4}" y="${y + 14}" font-size="12" font-weight="700" fill="${light ? '#b58863' : '#f0d9b5'}" pointer-events="none">${r + 1}</text>`;
  }
  const movable = new Set(myMoves().map(m => m.from));
  for (let i = 0; i < 64; i++) {
    const v = V.board[i]; if (!v) continue;
    const s = 'abcdefgh'[i % 8] + (Math.floor(i / 8) + 1), [x, y] = sqXY(s);
    h += pieceSvg(v, x + CS * 0.05, y + CS * 0.03, CS * 0.9, movable.has(s) ? `data-pc="${s}" style="cursor:grab"` : 'pointer-events="none"');
  }
  h += `<g class="chdots" pointer-events="none">${chSel ? targetDots(chSel) : ''}</g>`;
  const bottom = flip() ? 'b' : 'w';
  h += stripSvg(opp(bottom), -56) + stripSvg(bottom, 8 * CS + 8);
  return `<defs><radialGradient id="chcheck"><stop offset="0" stop-color="#ff2a2a"/><stop offset=".45" stop-color="#e4141488"/><stop offset="1" stop-color="#e4141400"/></radialGradient></defs>` + h;
}

// ---- PGN ----
function pgnText() {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  return Engine.pgn(V, { date: `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`, site: location.host || 'local', event: 'Casual game' });
}
document.addEventListener('click', e => {
  if (!e.target.closest || !e.target.closest('#pgnDl') || !V) return;
  const a = document.createElement('a'), names = V.players.map(p => p.name.replace(/[^\w-]+/g, '')).join('-vs-');
  a.href = URL.createObjectURL(new Blob([pgnText()], { type: 'application/x-chess-pgn' }));
  a.download = `chess-${names || 'game'}-${new Date().toISOString().slice(0, 10)}.pgn`;
  document.body.appendChild(a); a.click(); a.remove();
});

const REASON = { checkmate: 'checkmate', resign: 'resignation', timeout: 'running out of time', stalemate: 'stalemate', insufficient: 'insufficient material', repetition: 'threefold repetition', fifty: '50-move rule', agreement: 'agreement', timeoutDraw: 'timeout vs insufficient material' };
const GAME = {
  sandboxBots: 1,
  botMs: 600,
  sheets: ['promo'],
  rules: `<p><b>Chess</b> with the complete FIDE laws. White moves first; who is White is drawn at random.</p>
  <p><b>Special moves:</b> <b>castling</b> (king and rook not moved yet, nothing between them, the king not in check and not passing through or landing on an attacked square); <b>en passant</b> (only straight after the two-square pawn move); <b>promotion</b> to a queen, rook, bishop or knight (you choose).</p>
  <p>No move may leave your own king in check. <b>Checkmate</b> wins.</p>
  <p><b>Draws:</b> stalemate; not enough material to mate (king v king, a lone bishop or knight, bishops all on one colour); the same position three times (same side to move, castling and en passant rights); 50 moves each without a pawn move or capture — these end the game automatically; or agree to a draw (offer it with the button).</p>
  <p><b>Clocks</b> (if the host chose one): your time runs while it is your move and starts with White's first move; some clocks add seconds after each move. Out of time loses — unless your opponent has only a king, or a king and one bishop or knight: then it's a draw.</p>
  <p><b>How to move here:</b> click a piece and then a square, or drag it. Dots show where it can go; a ring means a capture. You can resign or offer a draw at any time. After the game you can download it as PGN.</p>`,
  resultCols: [['Colour', r => esc(r.detail || '')], ['Result', r => r.score === 0.5 ? '½' : r.score]],
  resultsNote: V => `<div class="note">${V.reason ? 'Ended by ' + esc(REASON[V.reason] || V.reason) + ' · ' : ''}${V.hist.length ? Math.ceil(V.hist.length / 2) + ' moves' : 'no moves'}.</div><div class="row"><button id="pgnDl" type="button" style="flex:1">⬇ Download PGN</button></div>`,
  playerScore: p => V.clock && p.colour ? `<span data-clock="${p.colour}" class="chclock-side">${fmtClock(clockMs(p.colour))}</span>` : '',
  playerStats(p) { return `<span class="badge">${p.colour === 'w' ? '♙ white' : '♟ black'}</span>${V.phase === 'play' && V.turn === p.colour ? '<span class="badge hl">to move</span>' : ''}${V.drawOffer === p.colour ? '<span class="badge">offers a draw</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    const offer = V.drawOffer && V.drawOffer !== V.myColour && V.myColour ? ` — ${colourName(V.drawOffer)} offers a draw` : '';
    if (isMine()) return { text: (chPromo ? 'Choose a piece to promote to' : V.check ? 'Check! Your move' : 'Your move') + offer, mine: true };
    return { text: `${pname(V.actors[0])} is thinking…${V.check ? ' (in check)' : ''}${offer}` };
  },
  table(V, el) {
    if (V !== chV) { chV = V; chRecv = performance.now(); }
    const B = BoardUI.mount(el, { x: -12, y: -62, w: 8 * CS + 24, h: 8 * CS + 62 + 64 + 120 }, 'chess');   // room for the strips and the legend
    if (!isMine()) { chSel = null; if (chPromo) { chPromo = null; if (modalKind === 'promo') closeModal(); } }
    if (chSel && !movesFrom(chSel).length) chSel = null;
    if (chDrag) return;                                   // don't redraw under a piece being dragged
    B.layer.innerHTML = boardSvg();
    BoardUI.onClick(B.layer, 'rect[data-sq]', e => clickSq(e.dataset.sq));
    B.layer.querySelectorAll('[data-pc]').forEach(g => g.addEventListener('pointerdown', ev => { if (ev.button === 0 || ev.pointerType !== 'mouse') startDrag(ev, g.dataset.pc, g, B); }));
    B.legend('<div><span class="sw" style="background:#14551f80"></span>move · ring = capture</div><div><span class="sw" style="background:#cdd26a"></span>last move · <span class="sw" style="background:#e41414"></span>check</div>');
    B.info('');
  },
  hand(V, el) {
    const h = V.hist;
    let s = '';
    for (let k = 0; k < h.length; k += 2) {
      const cell = j => h[j] ? `<span class="chmv ${j === h.length - 1 ? 'last' : ''}">${esc(h[j].san)}${h[j].ep ? ' e.p.' : ''}</span>` : '';
      s += `<span class="chpair"><span class="chno">${k / 2 + 1}.</span>${cell(k)}${cell(k + 1)}</span>`;
    }
    const tc = V.options && V.options.clock && V.options.clock !== 'none' ? ' · ⏱ ' + V.options.clock.replace('+', ' + ') : '';
    el.innerHTML = `<div class="chmoves"><h4>Moves${tc}${V.drawOffer && V.phase === 'play' ? ' · ' + colourName(V.drawOffer) + ' offers a draw' : ''}</h4><div class="chlist">${s || '<span class="chno">No moves yet — White starts.</span>'}${V.phase === 'over' ? `<span class="chpair"><b>${esc(V.pgnResult)}</b></span>` : ''}</div></div>`;
    const list = el.querySelector('.chlist'); list.scrollLeft = list.scrollWidth; list.scrollTop = list.scrollHeight;
  },
  actions(V, el) {
    const me = V.myColour;
    if (!me) { el.innerHTML = '<div class="note" style="margin:0">Watching.</div>'; return; }
    let h = isMine() ? '' : `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`;
    if (V.drawOffer === opp(me)) h += `<div class="note" style="margin:0;color:var(--text)"><b>${esc(pname(V.players.find(p => p.colour === opp(me)).id))}</b> offers a draw.</div><div class="btns2"><button id="chAccept" class="primary">Accept draw</button><button id="chDecline">Decline</button></div>`;
    else h += `<button id="chDraw" ${V.drawOffer === me ? 'disabled' : ''}>${V.drawOffer === me ? 'Draw offered…' : '½ Offer a draw'}</button>`;
    h += `<button id="chResign">🏳 Resign</button>`;
    if (chSel) h += `<button id="chCancel">Cancel selection</button>`;
    el.innerHTML = h;
    if ($('chAccept')) { $('chAccept').onclick = () => send({ type: 'acceptDraw' }); $('chDecline').onclick = () => send({ type: 'declineDraw' }); }
    if ($('chDraw')) $('chDraw').onclick = () => send({ type: 'offerDraw' });
    if ($('chCancel')) $('chCancel').onclick = () => { chSel = null; render(); };
    $('chResign').onclick = () => {
      const b = $('chResign');
      if (b.dataset.sure) send({ type: 'resign' });
      else { b.dataset.sure = 1; b.textContent = 'Really resign? Click again'; b.classList.add('danger'); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '🏳 Resign'; b.classList.remove('danger'); } }, 4000); }
    };
  },
};
