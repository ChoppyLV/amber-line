// Backgammon page (uses shared/shell, shared/boardui with pan/zoom, shared/diceui). Click a point (or the bar)
// with your checkers, then a highlighted point or the "off" tray. Undo takes back the moves of this turn.
const PW = 52, BARW = 56, H = 560, R = 23;
let bgFrom = null;
const pointX = p => { const col = p <= 12 ? 12 - p : p - 13; return col * PW + (col >= 6 ? BARW : 0); };
const isTop = p => p >= 13;
const offX = 12 * PW + BARW + 14;
const mineNow = () => isMine() && !V.offered && V.dice.length;
function remainingDice(V) { const r = V.dice.slice(); V.played.forEach(m => { const k = r.indexOf(m.die); if (k >= 0) r.splice(k, 1); }); return r; }
function stack(x, top, n, col, label) {
  let h = ''; const shown = Math.min(n, 5);
  for (let k = 0; k < shown; k++) { const cy = top ? R + k * 2 * R + 4 : H - R - k * 2 * R - 4; h += `<circle cx="${x + PW / 2}" cy="${cy}" r="${R - 1}" fill="${col === 'w' ? '#f4efe4' : '#2a2420'}" stroke="${col === 'w' ? '#9c917c' : '#000'}" stroke-width="2"/>`; }
  if (n > 5) { const cy = top ? R + 4 * 2 * R + 4 : H - R - 4 * 2 * R - 4; h += `<text x="${x + PW / 2}" y="${cy + 6}" text-anchor="middle" font-size="18" font-weight="700" fill="${col === 'w' ? '#222' : '#eee'}">${n}</text>`; }
  return h;
}
function boardSvg(V) {
  const c = V.myColour, next = mineNow() ? V.next : [], froms = new Set(next.map(m => m.from));
  const targets = bgFrom !== null ? next.filter(m => m.from === bgFrom) : [];
  let h = `<rect x="-6" y="-6" width="${12 * PW + BARW + 12}" height="${H + 12}" rx="10" fill="#4a2e1a"/><rect x="0" y="0" width="${12 * PW + BARW}" height="${H}" fill="#c9a874"/>`;
  h += `<rect x="${6 * PW}" y="0" width="${BARW}" height="${H}" fill="#4a2e1a"/>`;
  for (let p = 1; p <= 24; p++) {
    const x = pointX(p), top = isTop(p), col = p % 2 ? '#8b2f22' : '#efe2c3';
    h += `<polygon points="${x},${top ? 0 : H} ${x + PW},${top ? 0 : H} ${x + PW / 2},${top ? H * 0.42 : H * 0.58}" fill="${col}" data-pt="${p}"/>`;
    h += `<text x="${x + PW / 2}" y="${top ? -12 : H + 22}" text-anchor="middle" font-size="13" fill="#cbb">${p}</text>`;
    const n = Math.abs(V.pts[p]);
    if (n) h += `<g data-pt="${p}">${stack(x, top, n, V.pts[p] > 0 ? 'w' : 'b')}</g>`;
    if (froms.has(p) && bgFrom === null) h += `<rect x="${x + 2}" y="${top ? 2 : H * 0.55}" width="${PW - 4}" height="${H * 0.43}" fill="none" stroke="#ffd36b" stroke-width="3" rx="6" data-pt="${p}" class="bgsel"/>`;
    if (bgFrom === p) h += `<rect x="${x + 2}" y="${top ? 2 : H * 0.55}" width="${PW - 4}" height="${H * 0.43}" fill="#7fe08a22" stroke="#7fe08a" stroke-width="4" rx="6" data-pt="${p}"/>`;
  }
  // bar: white checkers on the upper half (they enter on 25 − die = 19–24, top right), black on the lower half (enter on 1–6)
  const bx = 6 * PW + (BARW - PW) / 2;
  if (V.bar.w) h += `<g data-pt="25">${stack(bx, true, V.bar.w, 'w')}</g>`;
  if (V.bar.b) h += `<g data-pt="0">${stack(bx, false, V.bar.b, 'b')}</g>`;
  const barFrom = c === 'w' ? 25 : 0;
  if (froms.has(barFrom) && bgFrom === null) h += `<rect x="${6 * PW + 2}" y="${c === 'w' ? 2 : H / 2}" width="${BARW - 4}" height="${H / 2 - 4}" fill="none" stroke="#ffd36b" stroke-width="3" rx="6" data-pt="${barFrom}" class="bgsel"/>`;
  // off tray
  h += `<rect x="${offX}" y="0" width="64" height="${H}" rx="8" fill="#3a2414"/>`;
  for (const col of ['b', 'w']) { const n = V.off[col], top = col === 'b'; for (let k = 0; k < n; k++) h += `<rect x="${offX + 8}" y="${top ? 8 + k * 14 : H - 20 - k * 14}" width="48" height="11" rx="3" fill="${col === 'w' ? '#f4efe4' : '#2a2420'}" stroke="#000" stroke-width="1"/>`; }
  h += `<text x="${offX + 32}" y="${H / 2 + 5}" text-anchor="middle" font-size="13" fill="#cbb">off</text>`;
  // targets
  targets.forEach(m => {
    if (m.to === 0 || m.to === 25) { if ((c === 'w' && m.to === 0) || (c === 'b' && m.to === 25)) h += `<rect x="${offX - 2}" y="-2" width="68" height="${H + 4}" rx="8" fill="#7fe08a22" stroke="#7fe08a" stroke-width="4" data-to="${m.to}" data-die="${m.die}"/>`; return; }
    const x = pointX(m.to), top = isTop(m.to), n = Math.abs(V.pts[m.to]) && !m.hit ? Math.abs(V.pts[m.to]) : 0, k = Math.min(n, 4);
    h += `<circle cx="${x + PW / 2}" cy="${top ? R + k * 2 * R + 4 : H - R - k * 2 * R - 4}" r="${R - 2}" fill="#7fe08a55" stroke="#7fe08a" stroke-width="3" stroke-dasharray="5 4" data-to="${m.to}" data-die="${m.die}"/>`;
  });
  // the cube
  if (V.options.cube === 'on') { const cy = V.cube.owner === 'w' ? H - 60 : V.cube.owner === 'b' ? 30 : H / 2 - 22; h += `<g><rect x="${-62}" y="${cy}" width="44" height="44" rx="6" fill="#f4efe4" stroke="#222" stroke-width="2"/><text x="-40" y="${cy + 30}" text-anchor="middle" font-size="20" font-weight="700" fill="#222">${V.cube.value === 1 ? 64 : V.cube.value}</text></g>`; }
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 700,
  rules: `<p><b>Goal:</b> bring all 15 checkers into your home board and bear them off first.</p>
  <p><b>Direction:</b> white moves from 24 down to 1 (home board 1–6, bottom right), black from 1 up to 24 (home 19–24, top right).</p>
  <p><b>Turn:</b> roll two dice and move checkers by each number (a double = four moves). You may not land on a point held by two or more enemy checkers; landing on a single enemy checker <b>hits</b> it to the bar. Checkers on the bar must enter first, in the opponent's home board.</p>
  <p><b>Use your dice:</b> both if you can (all four on a double, else as many as possible); if only one of them can be played, it must be the larger one when possible.</p>
  <p><b>Bearing off:</b> once all your checkers are home, take one off with the exact number — or with a larger number from your highest point.</p>
  <p><b>Winning:</b> 1 point; a <b>gammon</b> (the loser bore off none) 2; a <b>backgammon</b> (and the loser still has a checker on the bar or in your home board) 3.</p>
  <p><b>Doubling cube</b> (lobby option): before rolling, double the stake; your opponent takes (and owns the cube, so only they can redouble) or drops and loses at the current stake.</p>`,
  resultCols: [['Place', r => r.place], ['Points', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => `${p.off}/15`,
  playerStats(p) { return `<span class="badge">${p.colour === 'w' ? '⚪ white' : '⚫ black'} · pips ${V.pip[p.colour]}</span>${V.actors.includes(p.id) ? '<span class="badge hl">to play</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (V.offered) return isMine() ? { text: `Double to ${V.cube.value * 2}: take or drop?`, mine: true } : { text: 'Waiting for the answer to the double…' };
    if (isMine()) return { text: !V.dice.length ? 'Roll the dice' + (V.options.cube === 'on' ? ' — or double' : '') : bgFrom !== null ? 'Click where to move' : 'Click a point with a glowing frame', mine: true };
    return { text: `${pname(V.actors[0])} is playing…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -240, y: -40, w: 12 * PW + BARW + 520, h: H + 80 }, 'bg');
    if (!mineNow()) bgFrom = null;
    if (bgFrom !== null && !V.next.some(m => m.from === bgFrom)) bgFrom = null;
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-to]', e => { const from = bgFrom; bgFrom = null; send({ type: 'move', from, to: +e.dataset.to, die: +e.dataset.die }); });   // clear first: the host re-renders inside send
    BoardUI.onClick(B.layer, '[data-pt]', e => {
      if (!mineNow()) return;
      const p = +e.dataset.pt;
      if (V.next.some(m => m.from === p)) { bgFrom = bgFrom === p ? null : p; render(); }
      else if (bgFrom !== null) { bgFrom = null; render(); }
      else toast(V.bar[V.myColour] ? 'Enter from the bar first' : 'No legal move from there', true);
    });
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div>⚪ white: 24 → 1 · ⚫ black: 1 → 24</div>${me ? `<div>You are <b>${me.colour === 'w' ? 'white' : 'black'}</b> · home ${me.colour === 'w' ? '1–6' : '19–24'}</div>` : ''}<div style="opacity:.85">2+ enemy checkers block a point · a lone one can be hit</div>`);
    const rem = remainingDice(V);
    B.info(V.dice.length ? `<span style="display:inline-flex;gap:6px;align-items:center">${V.dice.map((d, k) => DiceUI.die(d, { size: 28, cls: k < V.dice.length - rem.length ? 'dim' : '' })).join('')}</span>` : V.options.cube === 'on' ? `Cube: ${V.cube.value}${V.cube.owner ? ` (${V.cube.owner === 'w' ? 'white' : 'black'})` : ''}` : '');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">Pips: white ${V.pip.w} · black ${V.pip.b} · borne off: white ${V.off.w}, black ${V.off.b}${V.options.cube === 'on' ? ` · cube ${V.cube.value}` : ''}</div>`; },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    if (V.offered) { el.innerHTML = `<div class="row2"><button class="primary" id="bgTake">Take (cube ${V.cube.value * 2})</button><button id="bgDrop">Drop (lose ${V.cube.value})</button></div>`; $('bgTake').onclick = () => send({ type: 'take' }); $('bgDrop').onclick = () => send({ type: 'drop' }); return; }
    if (!V.dice.length) {
      const canDouble = V.options.cube === 'on' && (!V.cube.owner || V.cube.owner === V.myColour) && V.cube.value < 64;
      el.innerHTML = `<button class="primary" id="bgRoll">🎲 Roll</button>${canDouble ? `<button id="bgDouble">Double to ${V.cube.value * 2}</button>` : ''}`;
      $('bgRoll').onclick = () => send({ type: 'roll' }); if ($('bgDouble')) $('bgDouble').onclick = () => send({ type: 'double' });
      return;
    }
    el.innerHTML = `<div style="display:flex;gap:6px">${remainingDice(V).map(d => DiceUI.die(d, { size: 34 })).join('')}</div>${V.played.length ? '<button id="bgUndo">↶ Undo this turn\'s moves</button>' : ''}`;
    if ($('bgUndo')) $('bgUndo').onclick = () => { bgFrom = null; send({ type: 'undo' }); };
  },
};
