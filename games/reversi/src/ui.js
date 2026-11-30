// Reversi page (uses shared/shell, shared/boardui with pan/zoom). Legal squares show a dot; hovering one shows
// how many discs it would flip; click to play.
const RS = 64;
function boardSvg(V) {
  const mine = isMine() && V.phase === 'play', legal = new Set(mine ? V.moves : []);
  let h = `<rect x="-8" y="-8" width="${8 * RS + 16}" height="${8 * RS + 16}" rx="10" fill="#1d4a2c"/>`;
  for (let i = 0; i < 64; i++) {
    const x = (i % 8) * RS, y = Math.floor(i / 8) * RS;
    h += `<rect x="${x}" y="${y}" width="${RS}" height="${RS}" fill="#2e7d4a" stroke="#174026" stroke-width="2"/>`;
    const v = V.cells[i];
    if (v) h += `<circle cx="${x + RS / 2 + 1.5}" cy="${y + RS / 2 + 2.5}" r="${RS * 0.4}" fill="#0006"/><circle cx="${x + RS / 2}" cy="${y + RS / 2}" r="${RS * 0.4}" fill="${v === 'b' ? '#1b1b1b' : '#f4f1e8'}" stroke="${v === 'b' ? '#000' : '#bdb6a5'}" stroke-width="1.5" class="${V.last && V.last.flipped.includes(i) ? 'rflip' : ''}"/>`;
    else if (legal.has(i)) { const n = Engine.flips(V.cells, i, V.turn).length; h += `<g class="rmove" data-at="${i}"><rect x="${x}" y="${y}" width="${RS}" height="${RS}" fill="transparent"/><circle cx="${x + RS / 2}" cy="${y + RS / 2}" r="7" fill="${V.turn === 'b' ? '#1b1b1b88' : '#f4f1e888'}"/><text x="${x + RS / 2}" y="${y + RS / 2 + 6}" text-anchor="middle" font-size="16" font-weight="700" fill="#fff" class="rn">+${n}</text></g>`; }
    if (V.last && V.last.at === i) h += `<circle cx="${x + RS / 2}" cy="${y + RS / 2}" r="6" fill="#ff5a4a" pointer-events="none"/>`;
  }
  for (let k = 0; k < 8; k++) h += `<text x="${k * RS + RS / 2}" y="-16" text-anchor="middle" font-size="14" fill="#cfe3d5">${'abcdefgh'[k]}</text><text x="-22" y="${k * RS + RS / 2 + 5}" text-anchor="middle" font-size="14" fill="#cfe3d5">${k + 1}</text>`;
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 700,
  rules: `<p><b>Goal:</b> have more discs of your colour on the board at the end.</p>
  <p><b>Start:</b> two black and two white discs in the centre. Black moves first.</p>
  <p><b>Move:</b> place a disc so that one or more straight lines (across, down or diagonal) of your opponent's discs are closed in between your new disc and another of yours. All those discs flip to your colour. A move must flip at least one disc — legal squares show a dot and how many discs they would flip.</p>
  <p><b>Pass:</b> if you have no legal move, you pass automatically. When neither player can move, the game ends.</p>`,
  resultCols: [['Place', r => r.place], ['Discs', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.discs,
  playerStats(p) { return `<span class="badge">${p.colour === 'b' ? '⚫ black' : '⚪ white'}</span>${V.actors.includes(p.id) ? '<span class="badge hl">to move</span>' : ''}`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: V.passed && V.passed !== V.myColour ? 'Your opponent has no move — you go again' : 'Your move: click a square with a dot', mine: true };
    return { text: `${pname(V.actors[0])} is thinking…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -240, y: -50, w: 8 * RS + 480, h: 8 * RS + 90 }, 'reversi');
    B.layer.innerHTML = boardSvg(V);
    BoardUI.onClick(B.layer, '[data-at]', e => send({ type: 'play', at: +e.dataset.at }));
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div>⚫ black ${V.cells.filter(v => v === 'b').length} · ⚪ white ${V.cells.filter(v => v === 'w').length}</div>${me ? `<div>You play <b>${me.colour === 'b' ? 'black' : 'white'}</b></div>` : ''}<div style="opacity:.85">• legal square (+ discs it flips) · red dot = last move</div>`);
    B.info(V.passed ? `${esc(pname(V.players.find(p => p.colour === V.passed).id))} had to pass` : '');
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">${V.players.map(p => `${esc(p.name)} (${p.colour === 'b' ? 'black' : 'white'}): ${p.discs}`).join(' · ')}</div>`; },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    el.innerHTML = '<button id="rResign">Resign</button>';
    $('rResign').onclick = () => { if ($('rResign').dataset.sure) send({ type: 'resign' }); else { $('rResign').dataset.sure = 1; $('rResign').textContent = 'Click again to resign'; } };
  },
};
