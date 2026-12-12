// Backgammon page (uses shared/shell, shared/boardui with pan/zoom, shared/diceui). Moves are drag and drop
// (shared/drag.js): drag the top checker of a point (or the bar) to a highlighted point or the "off" tray. The targets
// follow the dice, including moves that use several dice with one checker; when a target can be reached more than one
// way, the fewest dice are used (a single die first), then a way that doesn't hit on the way, then the larger die
// first. A click on a checker only shows its targets. Undo takes back the moves of this turn.
const PW = 52, BARW = 56, H = 560, R = 23;
let bgFrom = null;
const pointX = p => { const col = p <= 12 ? 12 - p : p - 13; return col * PW + (col >= 6 ? BARW : 0); };
const isTop = p => p >= 13;
const offX = 12 * PW + BARW + 14;
const mineNow = () => isMine() && !V.offered && V.dice.length;
function remainingDice(V) { const r = V.dice.slice(); V.played.forEach(m => { const k = r.indexOf(m.die); if (k >= 0) r.splice(k, 1); }); return r; }
const barOf = c => c === 'w' ? 25 : 0, offOf = c => c === 'w' ? 0 : 25;
// where a checker from point p can go this turn: { to → [steps] } with the preferred way for each target
function routes(p) {
  if (!mineNow() || !V.plans) return new Map();
  const best = new Map();
  const better = (a, b) => {
    if (a.length !== b.length) return a.length < b.length;
    const hitsA = a.slice(0, -1).filter(m => m.hit).length, hitsB = b.slice(0, -1).filter(m => m.hit).length;
    if (hitsA !== hitsB) return hitsA < hitsB;
    return a[0].die > b[0].die;
  };
  for (const q of V.plans) {
    let at = p;
    for (let k = 0; k < q.length && q[k].from === at; k++) {
      const route = q.slice(0, k + 1), to = q[k].to;
      if (!best.has(to) || better(route, best.get(to))) best.set(to, route);
      at = to;
      if (to === offOf(V.myColour)) break;
    }
  }
  return best;
}
// the point (or off tray) under a board position
function pointAt(x, y) {
  if (x >= offX - 4 && x <= offX + 68 && y >= -10 && y <= H + 10) return offOf(V.myColour);
  if (y < -10 || y > H + 10) return null;
  let col;
  if (x >= 0 && x < 6 * PW) col = Math.floor(x / PW);
  else if (x >= 6 * PW + BARW && x < 12 * PW + BARW) col = Math.floor((x - BARW) / PW);
  else return null;
  return y < H / 2 ? col + 13 : 12 - col;
}
const stackY = (top, k) => top ? R + k * 2 * R + 4 : H - R - k * 2 * R - 4;
function checker(x, cy, col, ring) { return `<circle cx="${x + PW / 2}" cy="${cy}" r="${R - (ring ? 2 : 1)}" fill="${col === 'w' ? '#f4efe4' : '#2a2420'}" stroke="${ring || (col === 'w' ? '#9c917c' : '#000')}" stroke-width="${ring ? 4 : 2}"/>`; }
// a stack; with drag set, its top checker is a separate, draggable group
function stack(x, top, n, col, drag, ring) {
  let h = ''; const shown = Math.min(n, 5);
  for (let k = 0; k < shown - (drag !== undefined ? 1 : 0); k++) h += checker(x, stackY(top, k), col);
  if (n > 5) h += `<text x="${x + PW / 2}" y="${stackY(top, 4) + 6}" text-anchor="middle" font-size="18" font-weight="700" fill="${col === 'w' ? '#222' : '#eee'}" pointer-events="none">${n}</text>`;
  if (drag !== undefined) {
    const cy = stackY(top, shown - 1);
    h += `<g data-bg="${drag}">${checker(x, cy, col, ring)}${n > 5 ? `<text x="${x + PW / 2}" y="${cy + 6}" text-anchor="middle" font-size="18" font-weight="700" fill="${col === 'w' ? '#222' : '#eee'}">${n}</text>` : ''}</g>`;
  }
  return h;
}
function targetsSvg(from) {
  const c = V.myColour; let h = '';
  for (const [to, route] of routes(from)) {
    if (to === offOf(c)) { h += `<rect x="${offX - 2}" y="-2" width="68" height="${H + 4}" rx="8" fill="#7fe08a22" stroke="#7fe08a" stroke-width="4"/>`; continue; }
    const x = pointX(to), top = isTop(to), last = route[route.length - 1], n = Math.abs(V.pts[to]) && !last.hit ? Math.abs(V.pts[to]) : 0, k = Math.min(n, 4);
    h += `<circle cx="${x + PW / 2}" cy="${stackY(top, k)}" r="${R - 2}" fill="#7fe08a55" stroke="#7fe08a" stroke-width="3" stroke-dasharray="5 4"/>`;
    if (route.length > 1) h += `<text x="${x + PW / 2}" y="${stackY(top, k) + 5}" text-anchor="middle" font-size="13" font-weight="700" fill="#14551f">${route.map(m => m.die).join('+')}</text>`;
  }
  return h;
}
function boardSvg(V) {
  const c = V.myColour, froms = new Set(mineNow() ? V.next.map(m => m.from) : []);
  let h = `<rect x="-6" y="-6" width="${12 * PW + BARW + 12}" height="${H + 12}" rx="10" fill="#4a2e1a"/><rect x="0" y="0" width="${12 * PW + BARW}" height="${H}" fill="#c9a874"/>`;
  h += `<rect x="${6 * PW}" y="0" width="${BARW}" height="${H}" fill="#4a2e1a"/>`;
  for (let p = 1; p <= 24; p++) {
    const x = pointX(p), top = isTop(p), col = p % 2 ? '#8b2f22' : '#efe2c3';
    h += `<polygon points="${x},${top ? 0 : H} ${x + PW},${top ? 0 : H} ${x + PW / 2},${top ? H * 0.42 : H * 0.58}" fill="${col}" data-pt="${p}"/>`;
    h += `<text x="${x + PW / 2}" y="${top ? -12 : H + 22}" text-anchor="middle" font-size="13" fill="#cbb">${p}</text>`;
    const n = Math.abs(V.pts[p]);
    if (n) h += `<g data-pt="${p}">${stack(x, top, n, V.pts[p] > 0 ? 'w' : 'b', froms.has(p) ? p : undefined, bgFrom === p ? '#7fe08a' : '#ffd36b')}</g>`;
  }
  // bar: white checkers on the upper half (they enter on 25 − die = 19–24, top right), black on the lower half (enter on 1–6)
  const bx = 6 * PW + (BARW - PW) / 2;
  for (const col of ['w', 'b']) if (V.bar[col]) h += `<g data-pt="${barOf(col)}">${stack(bx, col === 'w', V.bar[col], col, col === c && froms.has(barOf(col)) ? barOf(col) : undefined, bgFrom === barOf(col) ? '#7fe08a' : '#ffd36b')}</g>`;
  // off tray
  h += `<rect x="${offX}" y="0" width="64" height="${H}" rx="8" fill="#3a2414"/>`;
  for (const col of ['b', 'w']) { const n = V.off[col], top = col === 'b'; for (let k = 0; k < n; k++) h += `<rect x="${offX + 8}" y="${top ? 8 + k * 14 : H - 20 - k * 14}" width="48" height="11" rx="3" fill="${col === 'w' ? '#f4efe4' : '#2a2420'}" stroke="#000" stroke-width="1"/>`; }
  h += `<text x="${offX + 32}" y="${H / 2 + 5}" text-anchor="middle" font-size="13" fill="#cbb">off</text>`;
  if (bgFrom !== null) h += `<g pointer-events="none">${targetsSvg(bgFrom)}</g>`;
  // the cube
  if (V.options.cube === 'on') { const cy = V.cube.owner === 'w' ? H - 60 : V.cube.owner === 'b' ? 30 : H / 2 - 22; h += `<g><rect x="${-62}" y="${cy}" width="44" height="44" rx="6" fill="#f4efe4" stroke="#222" stroke-width="2"/><text x="-40" y="${cy + 30}" text-anchor="middle" font-size="20" font-weight="700" fill="#222">${V.cube.value === 1 ? 64 : V.cube.value}</text></g>`; }
  return h;
}
function dragHandlers() {
  return {
    lift: el => { const p = +el.dataset.bg; return routes(p).size ? targetsSvg(p) : null; },
    drop: (el, pt) => {
      const to = pointAt(pt.x, pt.y), route = to === null ? null : routes(+el.dataset.bg).get(to);
      if (!route) return false;
      bgFrom = null;
      route.forEach(m => send({ type: 'move', from: m.from, to: m.to, die: m.die }));   // one step per die, in order
      return true;
    },
    click: el => { const p = +el.dataset.bg; bgFrom = bgFrom === p ? null : p; render(); },
    cancel: () => render(),
    // grab anywhere on the point's half of the board (or the bar's half)
    square: el => { const p = +el.dataset.bg; if (p === 0 || p === 25) return { x: 6 * PW, y: p === 25 ? 0 : H / 2, w: BARW, h: H / 2 }; return { x: pointX(p), y: isTop(p) ? 0 : H / 2, w: PW, h: H / 2 }; },
  };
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
  <p><b>Doubling cube</b> (lobby option): before rolling, double the stake; your opponent takes (and owns the cube, so only they can redouble) or drops and loses at the current stake.</p>
  <p><b>How to move here:</b> roll, then drag a checker (glowing ring) to a highlighted point, or to the "off" tray when bearing off. A target marked like "3+5" uses both dice with that checker. Clicking a checker shows its targets. Undo takes back this turn's moves.</p>`,
  resultCols: [['Place', r => r.place], ['Points', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => `${p.off}/15`,
  playerStats(p) { return `<span class="badge">${p.colour === 'w' ? '⚪ white' : '⚫ black'} · pips ${V.pip[p.colour]}</span>${V.actors.includes(p.id) ? '<span class="badge hl">to play</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (V.offered) return isMine() ? { text: `Double to ${V.cube.value * 2}: take or drop?`, mine: true } : { text: 'Waiting for the answer to the double…' };
    if (isMine()) return { text: !V.dice.length ? 'Roll the dice' + (V.options.cube === 'on' ? ' — or double' : '') : 'Drag a checker with a glowing ring', mine: true };
    return { text: `${pname(V.actors[0])} is playing…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -240, y: -40, w: 12 * PW + BARW + 520, h: H + 80 }, 'bg');
    if (!mineNow()) bgFrom = null;
    if (bgFrom !== null && !V.next.some(m => m.from === bgFrom)) bgFrom = null;
    if (DragMove.busy()) return;                          // don't redraw under a checker being held
    B.layer.innerHTML = boardSvg(V);
    // a click on a point (not a movable top checker): clear the selection, or say why nothing moves from there
    BoardUI.onClick(B.layer, '[data-pt]', e => {
      if (!mineNow()) return;
      const p = +e.dataset.pt;
      if (bgFrom !== null) { bgFrom = null; render(); }
      else if (Math.abs(V.pts[p] || 0) && (V.pts[p] > 0) === (V.myColour === 'w') && !V.next.some(m => m.from === p)) toast(V.bar[V.myColour] ? 'Enter from the bar first' : 'No legal move from there', true);
    });
    DragMove.bind(B, '[data-bg]', dragHandlers());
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
