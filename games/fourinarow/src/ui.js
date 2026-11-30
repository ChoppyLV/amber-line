// Four in a Row page (uses shared/shell, shared/boardui with pan/zoom). Click anywhere in a column to drop a disc;
// hovering a column shows where the disc would land.
const FS = 80, FW = 7, FH = 6;
const COL = { r: '#d8413a', y: '#f2c12e' };
let seenLast = -1;
function boardSvg(V) {
  const mine = isMine() && V.phase === 'play', open = new Set(mine ? V.open : []), win = new Set(V.line || []);
  let h = `<rect x="-10" y="-10" width="${FW * FS + 20}" height="${FH * FS + 20}" rx="18" fill="#2456a8"/>`;
  const fresh = V.last && V.last.at !== seenLast; if (V.last) seenLast = V.last.at;
  for (let i = 0; i < FW * FH; i++) {
    const x = (i % FW) * FS, y = Math.floor(i / FW) * FS, v = V.cells[i];
    h += `<circle cx="${x + FS / 2}" cy="${y + FS / 2}" r="${FS * 0.38}" fill="${v ? COL[v] : '#0d1f3c'}" stroke="${win.has(i) ? '#fff' : '#163a74'}" stroke-width="${win.has(i) ? 6 : 3}" class="${fresh && V.last.at === i ? 'fdrop' : ''}"/>`;
  }
  // column hit areas with a ghost disc where it would land
  for (let x = 0; x < FW; x++) {
    if (!open.has(x)) continue;
    const at = Engine.landing(V.cells, x), gy = Math.floor(at / FW) * FS;
    h += `<g class="fcol" data-col="${x}"><rect x="${x * FS}" y="-10" width="${FS}" height="${FH * FS + 20}" fill="transparent"/><circle class="fghost" cx="${x * FS + FS / 2}" cy="${gy + FS / 2}" r="${FS * 0.38}" fill="${COL[V.turn]}"/></g>`;
  }
  for (let x = 0; x < FW; x++) h += `<text x="${x * FS + FS / 2}" y="${FH * FS + 34}" text-anchor="middle" font-size="16" fill="#cfe0ff">${x + 1}</text>`;
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 600,
  rules: `<p><b>Goal:</b> four of your discs in a line — across, down or diagonally.</p>
  <p><b>Turn:</b> drop one disc into a column; it falls to the lowest free square. Red moves first.</p>
  <p><b>End:</b> the first to connect four wins. If the board fills up first, it's a draw.</p>`,
  resultCols: [['Place', r => r.place], ['', r => esc(r.detail || '')]],
  playerScore: p => p.colour === 'r' ? '🔴' : '🟡',
  playerStats(p) { return `<span class="badge">${p.colour === 'r' ? 'red' : 'yellow'}</span>${V.actors.includes(p.id) ? '<span class="badge hl">to move</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: 'Your move: click a column', mine: true };
    return { text: `${pname(V.actors[0])} is thinking…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -240, y: -40, w: FW * FS + 480, h: FH * FS + 100 }, 'four');
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-col]', e => send({ type: 'drop', col: +e.dataset.col }));
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div><span class="sw" style="background:${COL.r}"></span>red · <span class="sw" style="background:${COL.y}"></span>yellow</div>${me ? `<div>You play <b>${me.colour === 'r' ? 'red' : 'yellow'}</b></div>` : ''}<div style="opacity:.85">Connect four in any direction</div>`);
    B.info('');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">${V.players.map(p => `${esc(p.name)}: ${p.colour === 'r' ? 'red' : 'yellow'}`).join(' · ')}</div>`; },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    el.innerHTML = '<button id="fResign">Resign</button>';
    $('fResign').onclick = () => { if ($('fResign').dataset.sure) send({ type: 'resign' }); else { $('fResign').dataset.sure = 1; $('fResign').textContent = 'Click again to resign'; } };
  },
};
