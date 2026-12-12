// Go page (uses shared/shell, shared/boardui with pan/zoom). Click an empty point to play; after two passes
// click groups to mark them dead, then accept (or resume play).
const GS = 40;
const STARS = { 9: [2, 4, 6], 13: [3, 6, 9], 19: [3, 9, 15] };
function gobanSvg(V) {
  const n = V.n, L = (n - 1) * GS, mine = isMine() && V.phase === 'play', scoring = V.phase === 'score';
  let h = `<rect x="${-GS}" y="${-GS}" width="${L + 2 * GS}" height="${L + 2 * GS}" rx="8" fill="#dcb46a"/>`;
  for (let k = 0; k < n; k++) h += `<line x1="0" y1="${k * GS}" x2="${L}" y2="${k * GS}" stroke="#4a3418" stroke-width="1.4"/><line x1="${k * GS}" y1="0" x2="${k * GS}" y2="${L}" stroke="#4a3418" stroke-width="1.4"/>`;
  const st = STARS[n] || [];
  st.forEach(x => st.forEach(y => { if (n !== 9 || (x !== 4) === (y !== 4)) h += `<circle cx="${x * GS}" cy="${y * GS}" r="4" fill="#4a3418"/>`; }));
  for (let k = 0; k < n; k++) h += `<text x="${k * GS}" y="${L + GS * 0.75}" text-anchor="middle" font-size="13" fill="#6a4a20">${'ABCDEFGHJKLMNOPQRST'[k]}</text><text x="${-GS * 0.7}" y="${k * GS + 5}" text-anchor="middle" font-size="13" fill="#6a4a20">${n - k}</text>`;
  const dead = new Set(V.dead || []), terr = scoring && V.score ? V.score.territory : {};
  for (let i = 0; i < n * n; i++) {
    const x = (i % n) * GS, y = Math.floor(i / n) * GS, v = V.cells[i];
    if (v) h += `<g ${scoring ? `data-at="${i}" class="gstone"` : ''} opacity="${dead.has(i) ? 0.35 : 1}"><circle cx="${x + 1.5}" cy="${y + 2}" r="${GS * 0.46}" fill="#0005"/><circle cx="${x}" cy="${y}" r="${GS * 0.46}" fill="${v === 'b' ? '#1d1d1d' : '#f6f3ea'}" stroke="${v === 'b' ? '#000' : '#b7b0a0'}" stroke-width="1"/></g>`;
    else if (mine) h += `<circle class="gpt g${V.turn}" data-at="${i}" cx="${x}" cy="${y}" r="${GS * 0.45}"/>`;
    if (terr[i] && (!v || dead.has(i))) h += `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="${terr[i] === 'b' ? '#1d1d1d' : '#f6f3ea'}" stroke="#0006" pointer-events="none"/>`;
  }
  if (V.last && !V.last.pass && V.cells[V.last.at]) { const i = V.last.at; h += `<circle cx="${(i % n) * GS}" cy="${Math.floor(i / n) * GS}" r="${GS * 0.18}" fill="none" stroke="${V.cells[i] === 'b' ? '#fff' : '#000'}" stroke-width="2.5" pointer-events="none"/>`; }
  return h;
}
const GAME = {
  sandboxBots: 1,
  botMs: 500,
  rules: `<p><b>Go</b> on a 9 × 9, 13 × 13 or 19 × 19 board (lobby option). Black plays first; then take turns placing one stone on an empty point — or pass.</p>
  <p><b>Capture:</b> a group of stones with no empty neighbouring point (no <b>liberty</b>) is removed. You may not play a stone that leaves your own group without liberties, unless it captures (no suicide).</p>
  <p><b>Ko:</b> you may not play a move that brings back the position as it was before your opponent's last move — play elsewhere first.</p>
  <p><b>End:</b> two passes in a row. Then both players click groups that are <b>dead</b> (can't escape capture) to mark them, and accept the count — or resume play if you disagree.</p>
  <p><b>Area scoring:</b> your stones on the board plus the empty points surrounded only by your stones (dead stones are removed first). White gets <b>komi</b> (7.5 by default) for moving second. More points wins.</p>`,
  resultCols: [['Place', r => r.place], ['Points', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => V.score ? V.score[p.colour] : `${V.caps[p.colour]} cap.`,
  playerStats(p) { return `<span class="badge">${p.colour === 'b' ? '⚫ black' : '⚪ white'}</span>${V.actors.includes(p.id) ? `<span class="badge hl">${V.phase === 'score' ? 'counting' : 'to play'}</span>` : ''}${V.accepted && V.accepted[p.id] ? '<span class="badge">accepted</span>' : ''}`; },
  banner(V) {
    if (V.phase === 'score') return isMine() ? { text: `Score: black ${V.score.b} — white ${V.score.w}. Click dead groups, then accept`, mine: true } : { text: 'Waiting for the other player to accept the score…' };
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: V.last && V.last.pass ? 'Your opponent passed — play, or pass to end the game' : 'Your move: click an empty point', mine: true };
    return { text: `${pname(V.actors[0])} is thinking…` };
  },
  table(V, el) {
    const L = (V.n - 1) * GS, pad = GS * 1.5;
    const B = BoardUI.mount(el, { x: -pad - 220, y: -pad, w: L + 2 * pad + 440, h: L + 2 * pad }, 'go' + V.n, { zoom: V.n > 9 && matchMedia('(max-width: 860px)').matches });   // fixed, except pinch-zoom for 13×13 / 19×19 on phones
    B.layer.innerHTML = gobanSvg(V);
    BoardUI.onClick(B.layer, '[data-at]', e => {
      const at = +e.dataset.at;
      if (V.phase === 'play' && isMine()) {
        const r = Engine.play(V.cells, V.n, at, V.turn, V.prev);
        if (typeof r === 'string') { toast(r, true); return; }
        send({ type: 'play', at });
      } else if (V.phase === 'score' && V.cells[at]) send({ type: 'toggle', at });
    });
    const me = V.players.find(p => p.id === V.me);
    B.legend(`<div>⚫ black · ⚪ white · komi ${V.options.komi}</div>${me ? `<div>You play <b>${me.colour === 'b' ? 'black' : 'white'}</b></div>` : ''}<div style="opacity:.85">${V.phase === 'score' ? '■ territory · faded = marked dead' : 'Area scoring · no suicide · ko'}</div>`);
    B.info(`Captures: ⚫ ${V.caps.b} · ⚪ ${V.caps.w}`);
  },
  hand(V, el) { el.innerHTML = `<div class="note" style="margin:0">${V.n} × ${V.n} · ${V.phase === 'score' ? `count: black ${V.score.b}, white ${V.score.w}` : `${V.turn === 'b' ? 'black' : 'white'} to play`}</div>`; },
  actions(V, el) {
    if (V.phase === 'score') {
      el.innerHTML = isMine() ? `<button class="primary" id="goAccept">Accept: black ${V.score.b} — white ${V.score.w}</button><button id="goResume">Resume play</button>` : `<div class="note" style="margin:0">${esc($('banner').textContent)}</div><button id="goResume">Resume play</button>`;
      if ($('goAccept')) $('goAccept').onclick = () => send({ type: 'accept' });
      $('goResume').onclick = () => send({ type: 'resume' });
      return;
    }
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    el.innerHTML = `<button id="goPass">Pass</button><button id="goResign">Resign</button>`;
    $('goPass').onclick = () => send({ type: 'pass' });
    $('goResign').onclick = () => { if ($('goResign').dataset.sure) send({ type: 'resign' }); else { $('goResign').dataset.sure = 1; $('goResign').textContent = 'Click again to resign'; } };
  },
};
