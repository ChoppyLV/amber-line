// Sea Battle page (uses shared/shell, shared/boardui with pan/zoom). Left: your sea (your ships + enemy shots).
// Right: the enemy's sea (click to fire). Setup: Shuffle, or click a ship then a square to move it, Rotate, Ready.
const SC = 36, GAP = 90, COLS = 'ABCDEFGHIK';
let sbFleet = null, sbSel = -1;
// keep a ship inside the sea (moving or rotating near an edge slides it back in)
const inSea = s => Object.assign({}, s, { x: Math.min(s.x, s.dir === 'h' ? 10 - s.len : 9), y: Math.min(s.y, s.dir === 'v' ? 10 - s.len : 9) });
const meIdxB = () => V.players.findIndex(p => p.id === V.me);
function gridSvg(ox, title) {
  let h = `<text x="${ox + 5 * SC}" y="-34" text-anchor="middle" font-size="18" font-weight="700" fill="#dbe8f5">${title}</text>`;
  h += `<rect x="${ox}" y="0" width="${10 * SC}" height="${10 * SC}" fill="#1f5f8f"/>`;
  for (let k = 0; k <= 10; k++) h += `<line x1="${ox + k * SC}" y1="0" x2="${ox + k * SC}" y2="${10 * SC}" stroke="#8fc0e8" stroke-width="1" opacity=".5"/><line x1="${ox}" y1="${k * SC}" x2="${ox + 10 * SC}" y2="${k * SC}" stroke="#8fc0e8" stroke-width="1" opacity=".5"/>`;
  for (let k = 0; k < 10; k++) h += `<text x="${ox + k * SC + SC / 2}" y="-8" text-anchor="middle" font-size="13" fill="#b8d3ea">${COLS[k]}</text><text x="${ox - 14}" y="${k * SC + SC / 2 + 5}" text-anchor="middle" font-size="13" fill="#b8d3ea">${k + 1}</text>`;
  return h;
}
const cellXY = (ox, i) => [ox + (i % 10) * SC, Math.floor(i / 10) * SC];
function shipRect(ox, cells, cls, extra) {
  const xs = cells.map(i => i % 10), ys = cells.map(i => Math.floor(i / 10));
  const x = ox + Math.min(...xs) * SC + 3, y = Math.min(...ys) * SC + 3, w = (Math.max(...xs) - Math.min(...xs) + 1) * SC - 6, hh = (Math.max(...ys) - Math.min(...ys) + 1) * SC - 6;
  return `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="9" class="${cls}" ${extra || ''}/>`;
}
function shotsSvg(ox, shots) {
  let h = '';
  for (const [k, v] of Object.entries(shots || {})) {
    const [x, y] = cellXY(ox, +k);
    if (v === 'miss') h += `<circle cx="${x + SC / 2}" cy="${y + SC / 2}" r="4" fill="#cfe3f5" pointer-events="none"/>`;
    else h += `<g pointer-events="none"><line x1="${x + 8}" y1="${y + 8}" x2="${x + SC - 8}" y2="${y + SC - 8}" stroke="${v === 'sunk' ? '#ffb84d' : '#ff4a3a'}" stroke-width="4"/><line x1="${x + SC - 8}" y1="${y + 8}" x2="${x + 8}" y2="${y + SC - 8}" stroke="${v === 'sunk' ? '#ffb84d' : '#ff4a3a'}" stroke-width="4"/></g>`;
  }
  return h;
}
function setupSvg() {
  let h = gridSvg(0, 'Your fleet');
  for (let i = 0; i < 100; i++) { const [x, y] = cellXY(0, i); h += `<rect x="${x}" y="${y}" width="${SC}" height="${SC}" fill="transparent" data-cell="${i}"/>`; }
  sbFleet.forEach((s, k) => { const cells = Engine.shipCells(s); if (cells) h += shipRect(0, cells, 'sbship' + (k === sbSel ? ' sel' : ''), `data-ship="${k}"`); });
  return h;
}
function playSvg(V) {
  const me = meIdxB(), op = 1 - me, P = V.players;
  let h = gridSvg(0, 'Your sea') + gridSvg(10 * SC + GAP, 'Enemy sea');
  (P[me].fleet || []).forEach(f => h += shipRect(0, f.cells, 'sbship' + (f.sunk ? ' sunk' : '')));
  h += shotsSvg(0, P[op].shots);
  const ox = 10 * SC + GAP, mine = isMine() && V.phase === 'play';
  (P[op].fleet || []).forEach(f => h += shipRect(ox, f.cells, 'sbship sunk'));
  h += shotsSvg(ox, P[me].shots);
  if (mine) for (let i = 0; i < 100; i++) if (!P[me].shots[i]) { const [x, y] = cellXY(ox, i); h += `<rect x="${x}" y="${y}" width="${SC}" height="${SC}" class="sbaim" data-shoot="${i}"/>`; }
  if (V.last) { const ox2 = V.last.by === me ? ox : 0, [x, y] = cellXY(ox2, V.last.at); h += `<rect x="${x + 1}" y="${y + 1}" width="${SC - 2}" height="${SC - 2}" fill="none" stroke="#ffd36b" stroke-width="3" pointer-events="none"/>`; }
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 700,
  rules: `<p><b>Fleet:</b> one 4-decker, two 3-deckers, three 2-deckers and four 1-deckers on a 10 × 10 sea. Ships are straight and may not touch each other — not even at the corners.</p>
  <p><b>Setup:</b> press <b>Shuffle</b> for a random fleet, or click a ship and then a square to move it there (its top/left end goes to that square); <b>Rotate</b> turns the selected ship. Press <b>Ready</b> when you are happy.</p>
  <p><b>Battle:</b> take turns firing at a square of the enemy sea. ✕ = hit — fire again. • = miss — your turn ends. When a ship is <b>sunk</b> its whole outline is shown and the squares around it are marked: no ship can be there.</p>
  <p><b>Win</b> by sinking the whole enemy fleet.</p>`,
  resultCols: [['Place', r => r.place], ['', r => esc(r.detail || '')]],
  playerScore: p => p.afloat,
  playerStats(p) { const i = V.players.indexOf(p); return V.phase === 'place' ? `<span class="badge ${V.ready[i] ? '' : 'hl'}">${V.ready[i] ? 'ready' : 'setting up'}</span>` : `<span class="badge">${p.afloat} afloat</span>${V.actors.includes(p.id) ? '<span class="badge hl">firing</span>' : ''}`; },
  banner(V) {
    if (V.phase === 'place') return V.ready[meIdxB()] ? { text: 'Waiting for the other fleet…' } : { text: 'Set up your fleet, then press Ready', mine: true };
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: V.last && V.last.by === meIdxB() && V.last.result !== 'miss' ? (V.last.result === 'sunk' ? 'Sunk! Fire again' : 'Hit! Fire again') : 'Your shot: click a square of the enemy sea', mine: true };
    return { text: `${pname(V.actors[0])} is aiming…` };
  },
  table(V, el) {
    const setup = V.phase === 'place' && !V.ready[meIdxB()];
    const B = BoardUI.mount(el, { x: -200, y: -70, w: 20 * SC + GAP + 400, h: 10 * SC + 110 }, 'sea');
    if (setup) {
      if (!sbFleet) sbFleet = Engine.randomFleet(Math.random);
      B.layer.innerHTML = setupSvg();
      BoardUI.onClick(B.layer, '[data-ship]', e => { sbSel = +e.dataset.ship === sbSel ? -1 : +e.dataset.ship; render(); });
      BoardUI.onClick(B.layer, '[data-cell]', e => { if (sbSel < 0) return; const i = +e.dataset.cell; sbFleet[sbSel] = inSea(Object.assign({}, sbFleet[sbSel], { x: i % 10, y: Math.floor(i / 10) })); render(); });
    } else {
      sbFleet = null; sbSel = -1;
      B.layer.innerHTML = playSvg(V);
      BoardUI.onClick(B.layer, '[data-shoot]', e => send({ type: 'shoot', at: +e.dataset.shoot }));
    }
    B.legend('<div>✕ hit · • miss · <span style="color:#ffb84d">✕</span> sunk</div><div style="opacity:.85">Fleet: 1×4, 2×3, 3×2, 4×1 · ships never touch</div>');
    B.info('');
  },
  hand(V, el) { el.innerHTML = V.phase === 'place' ? '' : `<div class="note" style="margin:0">${V.players.map(p => `${esc(p.name)}: ${p.afloat} ship${p.afloat === 1 ? '' : 's'} afloat`).join(' · ')}</div>`; },
  actions(V, el) {
    if (V.phase === 'place' && !V.ready[meIdxB()] && sbFleet) {
      const err = Engine.checkFleet(sbFleet);
      el.innerHTML = `<button id="sbShuffle">🔀 Shuffle</button>${sbSel >= 0 ? '<button id="sbRotate">⟳ Rotate selected ship</button>' : ''}<button class="primary" id="sbReady" ${err ? 'disabled' : ''}>⚓ Ready</button>${err ? `<div class="note" style="margin:0;color:#ff8a7a">${esc(err)}</div>` : '<div class="note" style="margin:0">Click a ship, then a square to move it.</div>'}`;
      $('sbShuffle').onclick = () => { sbFleet = Engine.randomFleet(Math.random); sbSel = -1; render(); };
      if ($('sbRotate')) $('sbRotate').onclick = () => { const s = sbFleet[sbSel]; sbFleet[sbSel] = inSea(Object.assign({}, s, { dir: s.dir === 'h' ? 'v' : 'h' })); render(); };
      $('sbReady').onclick = () => { const ships = sbFleet; sbSel = -1; send({ type: 'place', ships }); };
      return;
    }
    el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`;
  },
};
