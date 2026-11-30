// Ludo page (uses shared/shell, shared/boardui with pan/zoom, shared/diceui). The classic 11 × 11 cross board:
// 40 track squares, a coloured start square and a home lane per colour, yards in the corners.
const LC = ['#d8413a', '#2d6ad3', '#e8c22a', '#3aa55a'], LNAME = ['Red', 'Blue', 'Yellow', 'Green'];
const CELL = 60, cx = c => c * CELL + CELL / 2;
// the track, starting at red's start square, clockwise
const TRK = [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [4, 1], [4, 0], [5, 0], [6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 4], [8, 4], [9, 4], [10, 4], [10, 5],
  [10, 6], [9, 6], [8, 6], [7, 6], [6, 6], [6, 7], [6, 8], [6, 9], [6, 10], [5, 10], [4, 10], [4, 9], [4, 8], [4, 7], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], [0, 5]];
const LANES = [[[1, 5], [2, 5], [3, 5], [4, 5]], [[5, 1], [5, 2], [5, 3], [5, 4]], [[9, 5], [8, 5], [7, 5], [6, 5]], [[5, 9], [5, 8], [5, 7], [5, 6]]];
const YARDS = [[[0, 0], [1, 0], [0, 1], [1, 1]], [[9, 0], [10, 0], [9, 1], [10, 1]], [[9, 9], [10, 9], [9, 10], [10, 10]], [[0, 9], [1, 9], [0, 10], [1, 10]]];
function cellOf(colour, rel, k) {
  if (rel < 0) return YARDS[colour][k];
  if (rel < Engine.TRACK) return TRK[Engine.abs(colour, rel)];
  return LANES[colour][rel - Engine.TRACK];
}
let seenDie = '';
const meL2 = () => V.players.find(p => p.id === V.me);
function boardSvg(V) {
  let h = '';
  // yards
  YARDS.forEach((y, c) => { const x0 = Math.min(...y.map(q => q[0])), y0 = Math.min(...y.map(q => q[1]));
    h += `<rect x="${x0 * CELL + 3}" y="${y0 * CELL + 3}" width="${2 * CELL - 6}" height="${2 * CELL - 6}" rx="18" fill="${LC[c]}" opacity=".22"/>`;
    y.forEach(([a, b]) => h += `<circle cx="${cx(a)}" cy="${cx(b)}" r="22" fill="#00000030" stroke="${LC[c]}" stroke-width="3"/>`); });
  // track
  TRK.forEach(([a, b], i) => { const st = i % 10 === 0 ? i / 10 : -1;
    h += `<circle cx="${cx(a)}" cy="${cx(b)}" r="24" fill="${st >= 0 ? LC[st] : '#f3ecdc'}" stroke="#0006" stroke-width="2"/>`;
    if (st >= 0) h += `<text x="${cx(a)}" y="${cx(b) + 7}" text-anchor="middle" font-size="20" fill="#fff" opacity=".85">▶</text>`; });
  LANES.forEach((l, c) => l.forEach(([a, b]) => h += `<circle cx="${cx(a)}" cy="${cx(b)}" r="22" fill="${LC[c]}" opacity=".75" stroke="#0006" stroke-width="2"/>`));
  h += `<circle cx="${cx(5)}" cy="${cx(5)}" r="20" fill="#0000"/>`;
  // last move: a faint trail mark on the square it left
  if (V.lastMove && V.lastMove.from >= 0) { const [a, b] = cellOf(V.lastMove.colour, V.lastMove.from, 0); h += `<circle cx="${cx(a)}" cy="${cx(b)}" r="12" fill="${LC[V.lastMove.colour]}" opacity=".45"/>`; }
  // targets of my legal moves
  const mine = isMine() && V.rolled && V.moves, me = meL2();
  if (mine) V.moves.forEach(m => { const [a, b] = cellOf(me.colour, m.to, m.k); h += `<circle class="ltarget" data-pawn="${m.k}" cx="${cx(a)}" cy="${cx(b)}" r="27" fill="#ffffff22" stroke="${LC[me.colour]}" stroke-width="4" stroke-dasharray="6 5"/>`; });
  // pawns
  V.players.forEach(p => p.pawns.forEach((rel, k) => {
    const [a, b] = cellOf(p.colour, rel, k), can = mine && p.id === V.me && V.moves.some(m => m.k === k);
    h += `<g class="lpawn ${can ? 'can' : ''}" ${can ? `data-pawn="${k}"` : ''}><circle cx="${cx(a)}" cy="${cx(b)}" r="17" fill="${LC[p.colour]}" stroke="#fff" stroke-width="3"/><circle cx="${cx(a) - 5}" cy="${cx(b) - 6}" r="5" fill="#fff" opacity=".45"/></g>`;
  }));
  return h;
}
const GAME = {
  sandboxBots: 3,
  botMs: 700,
  rules: `<p><b>Goal:</b> be the first to bring all four pawns home.</p>
  <p><b>Your turn:</b> roll the die and move one pawn that many squares along the track (clockwise). A <b>6</b> brings a pawn out of your yard onto your start square (▶ in your colour), and after a 6 you roll again. While none of your pawns is on the track you get up to 3 rolls to throw a 6.</p>
  <p><b>Knocking out:</b> you can't land on your own pawn. Land on another player's pawn and it goes back to its yard — don't be angry!</p>
  <p><b>Home:</b> after a full lap a pawn turns into its home lane (the 4 coloured squares towards the centre). It needs the exact count, and it can't jump over pawns already in the lane.</p>
  <p><b>Musts:</b> on a 6 you must bring a pawn out if you can, and a pawn on your start square must move on while pawns wait in your yard. Lobby options: compulsory captures; play on for every place.</p>`,
  resultCols: [['Place', r => r.place], ['Home', r => r.score + '/4'], ['', r => esc(r.detail || '')]],
  playerScore: p => p.home + '/4',
  playerStats(p) {
    const b = [`<span class="badge" style="background:${LC[p.colour]};color:#111">${LNAME[p.colour]}</span>`];
    if (V.phase === 'play' && p.id === V.turn) b.push('<span class="badge hl">to play</span>');
    if (V.done.includes(p.id)) b.push('<span class="badge">all home</span>');
    return b.join('');
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: !V.rolled ? (V.tries ? 'Roll again' : 'Your turn: roll the die') : `You rolled ${V.die}: click a glowing pawn`, mine: true };
    return { text: `${pname(V.turn)} is playing…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -280, y: -70, w: 11 * CELL + 560, h: 11 * CELL + 140 }, 'ludo');   // room left/right of the board for the legend and info
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-pawn]', e => send({ type: 'move', pawn: +e.dataset.pawn }));
    B.legend(V.players.map(p => `<div><span class="sw" style="background:${LC[p.colour]}"></span>${esc(p.name)}${p.id === V.me ? ' (you)' : ''} · ${p.home}/4 home</div>`).join('')
      + '<div style="margin-top:4px;opacity:.85">▶ start · lane = home · 6 = come out, roll again</div>');
    const key = V.seq + ':' + V.die, roll = key !== seenDie && V.die; seenDie = key;
    const tp = V.players.find(p => p.id === V.turn);
    B.info(V.die && tp ? `<span style="display:inline-flex;align-items:center;gap:8px">${DiceUI.die(V.die, { size: 30, roll })} ${esc(V.lastMove && !V.rolled ? '' : tp.name + ' rolled ' + V.die)}</span>` : '');
  },
  hand(V, el) {
    const p = meL2(); if (!p) { el.innerHTML = ''; return; }
    const yard = p.pawns.filter(x => x < 0).length, track = p.pawns.filter(x => x >= 0 && x < Engine.TRACK).length;
    el.innerHTML = `<div class="note" style="margin:0"><span class="sw" style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${LC[p.colour]};vertical-align:-1px"></span> You are <b>${LNAME[p.colour]}</b> · ${yard} in the yard · ${track} on the track · ${p.home} home</div>`;
  },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    if (!V.rolled) { el.innerHTML = `<button class="primary" id="ldRoll">🎲 Roll${V.tries ? ` (try ${V.tries + 1} of 3)` : ''}</button>`; $('ldRoll').onclick = () => send({ type: 'roll' }); return; }
    el.innerHTML = `<div style="display:flex;align-items:center;gap:10px">${DiceUI.die(V.die, { size: 40 })}<span>Click a glowing pawn (or its dashed target) to move ${V.die}.</span></div>`;
  },
};
