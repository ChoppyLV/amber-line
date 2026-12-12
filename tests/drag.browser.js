// Browser test for drag-and-drop moves (shared/drag.js) in chess, checkers, backgammon and morris: real mouse drags and
// touch drags (touch emulation) through the Chrome DevTools protocol — no extra packages. Also: small boards are fixed
// (wheel/drag/pinch never move them), a piece is picked up anywhere on its square, chess bot levels in the page.
//   node tests/drag.browser.js            (part of npm test; skipped with a note when no Chrome/Edge is installed)
//   CHROME=/path/to/chrome  SHOTS=dir      (a browser to use; save desktop + phone screenshots of each game into dir)
// Pages are the built games/<id>/index.html opened as files with ?sandbox; the bots are switched off and positions
// are set up directly in the host's game state.
'use strict';
const fs = require('fs'), path = require('path');
const K = require('./browserkit.js')('drag.browser');
const { ROOT, check, sleep, launch, openPage, centre, mouseDrag, touchDrag, click, touchMode, viewport, shot } = K;

// open a game in sandbox mode with the bots switched off and the host seated as White
async function game(port, id, query) {
  const url = 'file:///' + path.join(ROOT, 'games', id, 'index.html').replace(/\\/g, '/') + (query === undefined ? '?sandbox' : query);
  const P = await openPage(port, url);
  await viewport(P, false);
  for (let k = 0; k < 100; k++) { if (await P.ev(`typeof G !== 'undefined' && !!G && G.phase === 'play'`).catch(() => false)) break; await sleep(100); }
  await P.ev(`Bot.next = () => null; true`);   // the bots stay (with their levels) but never move
  return P;
}
const state = (P, expr) => P.ev(`(() => { ${expr} })()`);
const held = P => P.ev(`({ lifted: !!document.querySelector('.dm-lift'), targets: document.querySelectorAll('.dm-targets > *').length, vb: document.querySelector('svg.board').getAttribute('viewBox') })`);
const toastShown = P => P.ev(`!$('toast').classList.contains('hidden') && $('toast').className !== 'hidden' && $('toast').textContent !== ''`);

// ---------------- the tests ----------------
// the board's viewBox, its size and place in the page, and the board area's own scroll
const boardBox = P => P.ev(`(() => { const s = document.querySelector('svg.board'), r = s.getBoundingClientRect(); return JSON.stringify([s.getAttribute('viewBox'), Math.round(r.left + scrollX), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height), document.querySelector('#table').scrollTop, document.querySelector('#table').scrollLeft]); })()`);
async function pinch(P, c) {
  await P.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x - 30, y: c.y, id: 1 }, { x: c.x + 30, y: c.y, id: 2 }] });
  for (let k = 1; k <= 6; k++) await P.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: c.x - 30 - k * 15, y: c.y - k * 5, id: 1 }, { x: c.x + 30 + k * 15, y: c.y + k * 5, id: 2 }] });
  await P.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(80);
}
// wheel, a drag on an empty square and a pinch must leave the board exactly where it was
async function fixedBoard(P, label, phone) {
  const before = await boardBox(P), c = await centre(P, 'rect[data-sq="e4"]');
  if (!phone) {
  await P.cmd('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: -400 });
  await P.cmd('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: 400 });
  await sleep(80);
  const aw = await boardBox(P); if (aw !== before) console.log('   ', before, '→', aw);
  check(aw === before, `${label}: the wheel neither zooms nor scrolls the board`);
  await mouseDrag(P, c, { x: c.x + 120, y: c.y + 90 });
  check(await boardBox(P) === before, `${label}: dragging an empty square doesn't pan the board`);
  }
  await touchMode(P, true); await pinch(P, c);
  await touchDrag(P, c, { x: c.x - 80, y: c.y - 60 }); await touchMode(P, false);
  check(await boardBox(P) === before, `${label}: pinch and touch drag don't zoom or pan the board`);
  check(await P.ev(`!document.querySelector('.pz-buttons')`), `${label}: no zoom buttons`);
}

async function chess(port) {
  console.log('chess');
  const P = await game(port, 'chess');
  await state(P, `G.white = 0; hostBroadcast(); return true;`);
  await fixedBoard(P, 'chess desktop');
  // the bot's level is shown next to its name (sandbox default: Casual)
  check(await P.ev(`$('players').textContent.includes('(≈600)')`), 'chess: sandbox bot shown as (≈600)');
  // press: lifts at once with its targets; mouse drag e2 → e4
  let during = null;
  await mouseDrag(P, await centre(P, '[data-pc="e2"]'), await centre(P, 'rect[data-sq="e4"]'), { whileDown: async () => { during = await held(P); } });
  check(during && during.lifted && during.targets === 2, `chess: the pawn lifts and shows 2 targets on press (${JSON.stringify(during)})`);
  check(await P.ev(`G.hist.length === 1 && G.hist[0].san === 'e4'`), 'chess: mouse drag e2-e4 plays e4');
  // opponent's turn now: my pieces don't lift
  check(await P.ev(`document.querySelectorAll('[data-pc]').length === 0`), 'chess: nothing draggable on the opponent\'s turn');
  await state(P, `Engine.act(G, G.players[1].id, { type: 'move', from: 'e7', to: 'e5' }); hostBroadcast(); return true;`);
  await sleep(50);
  // illegal drop: snaps back, state unchanged, no message
  const before = await P.ev(`G.fen`), vb0 = (await held(P)).vb;
  await mouseDrag(P, await centre(P, '[data-pc="d2"]'), await centre(P, 'rect[data-sq="d5"]'), { wait: 400 });
  check(await P.ev(`G.fen`) === before, 'chess: illegal drop d2-d5 changes nothing');
  check(!(await toastShown(P)), 'chess: illegal drop shows no message');
  check(await P.ev(`!document.querySelector('.dm-lift') && !!document.querySelector('[data-pc="d2"]')`), 'chess: the pawn is back on d2');
  check((await held(P)).vb === vb0, 'chess: a piece drag never pans the board');
  // a click only shows the moves
  await click(P, await centre(P, '[data-pc="g1"]'));
  check(await P.ev(`G.fen`) === before && await P.ev(`document.querySelectorAll('.chdots circle').length === 3`), 'chess: clicking a knight only shows its 3 moves');
  await click(P, await centre(P, 'rect[data-sq="f3"]'));
  check(await P.ev(`G.fen`) === before, 'chess: clicking a target square does not move');
  check(await P.ev(`chSel === null`), 'chess: a quick click on the board right after a tap clears the selection');
  // touch drag g1 → f3 (piece drawn above the finger)
  await touchMode(P, true);
  let tDuring = null;
  await touchDrag(P, await centre(P, '[data-pc="g1"]'), await centre(P, 'rect[data-sq="f3"]'), { whileDown: async () => { tDuring = await held(P); }, midway: () => shot(P, 'chess-touch-dragging') });
  check(tDuring && tDuring.lifted && tDuring.targets === 3, `chess: touch press lifts the knight with 3 targets (${JSON.stringify(tDuring)})`);
  check(await P.ev(`G.hist.length === 3 && G.hist[2].san === 'Nf3'`), 'chess: touch drag g1-f3 plays Nf3');
  check((await held(P)).vb === vb0, 'chess: touch drag never pans the board');
  // illegal touch drop
  await state(P, `Engine.act(G, G.players[1].id, { type: 'move', from: 'b8', to: 'c6' }); hostBroadcast(); return true;`);
  const b2 = await P.ev(`G.fen`);
  await touchDrag(P, await centre(P, '[data-pc="f1"]'), await centre(P, 'rect[data-sq="f5"]'), { wait: 400 });
  check(await P.ev(`G.fen`) === b2 && !(await toastShown(P)), 'chess: illegal touch drop changes nothing, no message');
  await shot(P, 'chess-desktop');
  // pick up near the corner of the square (off the drawn piece), drop with the piece near the edge of a legal square
  await state(P, `G.fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'; G.keys = []; G.hist = []; G.last = null; hostBroadcast(); return true;`); await sleep(50);
  const sq = await P.ev(`document.querySelector('rect[data-sq="e2"]').getBoundingClientRect().width`), e2 = await centre(P, 'rect[data-sq="e2"]'), e4 = await centre(P, 'rect[data-sq="e4"]');
  const corner = { x: e2.x - 0.44 * sq, y: e2.y - 0.44 * sq };
  check(await P.ev(`document.elementFromPoint(${corner.x}, ${corner.y}).closest('[data-pc]') !== null && !document.elementFromPoint(${corner.x}, ${corner.y}).closest('.chp')`), 'chess: the corner of the e2 square is part of the pawn\'s hit area, not its drawing');
  await mouseDrag(P, corner, { x: corner.x + (e4.x - e2.x) + 0.42 * sq, y: corner.y + (e4.y - e2.y) - 0.4 * sq });
  check(await P.ev(`G.hist.length === 1 && G.hist[0].san === 'e4'`), 'chess: picked up at the corner, dropped near the corner of e4 → e4');
  await state(P, `Engine.act(G, G.players[1].id, { type: 'move', from: 'e7', to: 'e5' }); hostBroadcast(); return true;`); await sleep(50);
  await touchMode(P, true);
  const g1 = await centre(P, 'rect[data-sq="g1"]'), f3 = await centre(P, 'rect[data-sq="f3"]'), tc = { x: g1.x + 0.43 * sq, y: g1.y + 0.43 * sq };
  await touchDrag(P, tc, { x: tc.x + (f3.x - g1.x) - 0.45 * sq, y: tc.y + (f3.y - g1.y) });
  check(await P.ev(`G.hist.length === 3 && G.hist[2].san === 'Nf3'`), 'chess: touch pick-up at the corner, piece dropped near the left edge of f3 → Nf3');
  await touchMode(P, false);
  // promotion: the choice appears right after the drop
  await touchMode(P, false);
  await state(P, `G.fen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1'; G.keys = []; G.hist = []; G.last = null; hostBroadcast(); return true;`);
  await mouseDrag(P, await centre(P, '[data-pc="a7"]'), await centre(P, 'rect[data-sq="a8"]'), { wait: 150 });
  check(await P.ev(`modalKind === 'promo' && !!document.querySelector('[data-promo="n"]')`), 'chess: promotion choice opens after the drop');
  await shot(P, 'chess-promotion-desktop');
  await click(P, await centre(P, '[data-promo="n"]'));
  check(await P.ev(`G.fen.startsWith('N3k3/')`), 'chess: promoted to a knight');
  await P.close();
}

// landing page: one practice link per bot level; ?sandbox&level=club plays a Club bot
async function chessLevels(port) {
  console.log('chess levels');
  let P = await openPage(port, 'file:///' + path.join(ROOT, 'games', 'chess', 'index.html').replace(/\\/g, '/'));
  await sleep(400);
  check(await P.ev(`[...document.querySelectorAll('#landing a')].filter(a => /level=/.test(a.href)).map(a => a.textContent).join('|')`) === 'Beginner ≈300|Casual ≈600|Club ≈1000|Strong ≈1400', 'chess: landing has a practice link per level');
  await P.close();
  P = await game(port, 'chess', '?sandbox&level=club');
  check(await P.ev(`G.players[1].level === 'club' && $('players').textContent.includes('(≈1000)')`), 'chess: ?sandbox&level=club → a Club bot shown as (≈1000)');
  // phone size: the board fits the width and doesn't move
  await state(P, `G.white = 0; hostBroadcast(); return true;`);
  await viewport(P, true); await sleep(250);
  await shot(P, 'chess-phone');
  await fixedBoard(P, 'chess phone', true);
  await P.close();
}

// every other small board is fixed too (no zoom buttons, the wheel changes nothing); Tycoon keeps pan/zoom
async function fixedOthers(port) {
  console.log('fixed boards');
  for (const id of ['checkers', 'backgammon', 'morris', 'mancala', 'reversi', 'fourinarow', 'seabattle', 'ludo', 'go', 'tycoon']) {
    const P = await game(port, id);
    await sleep(150);
    const before = await boardBox(P), c = await P.ev(`(() => { const r = document.querySelector('svg.board').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await P.cmd('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: -300 }); await sleep(60);
    const zoomable = await P.ev(`!!document.querySelector('.pz-buttons')`), moved = (await boardBox(P)) !== before;
    if (id === 'tycoon') check(zoomable && moved, 'tycoon: still pans/zooms');
    else check(!zoomable && !moved, `${id}: fixed board (no zoom buttons, the wheel changes nothing)`);
    await P.close();
  }
}

async function checkers(port) {
  console.log('checkers');
  const P = await game(port, 'checkers');
  // white man on 42 (c3) jumps 35 then 21: 42 → 28 → 14; black also has a man on 1 so the game goes on
  const ok = await state(P, `G.white = 0; G.turn = 'w'; const c = Array(64).fill(null); c[42] = 'w'; c[35] = 'b'; c[21] = 'b'; c[1] = 'b'; c[58] = 'w'; G.cells = c;
    G.moves = Engine.legalMoves(c, 'w'); hostBroadcast(); return G.moves.map(m => m.path.join('-'));`);
  check(ok.includes('42-28-14'), 'checkers: test position has the double jump 42-28-14 (' + ok + ')');
  await touchMode(P, true);
  await touchDrag(P, await centre(P, '[data-ck="42"]'), await centre(P, 'rect[data-sq="28"]'));
  check(await P.ev(`ckPath.join('-') === '42-28' && G.cells[42] === 'w'`), 'checkers: first jump dropped — piece waits on 28, nothing sent yet');
  check(await P.ev(`!!document.querySelector('[data-ck="42"]')`), 'checkers: the piece stays picked for the next jump');
  await shot(P, 'checkers-midjump-desktop');
  // illegal drop mid-capture: snaps back to 28, path kept
  await touchDrag(P, await centre(P, '[data-ck="42"]'), await centre(P, 'rect[data-sq="44"]'), { wait: 400 });
  check(await P.ev(`ckPath.join('-') === '42-28' && G.cells[42] === 'w'`) && !(await toastShown(P)), 'checkers: illegal drop mid-capture changes nothing');
  await touchDrag(P, await centre(P, '[data-ck="42"]'), await centre(P, 'rect[data-sq="14"]'), { midway: () => shot(P, 'checkers-second-jump-dragging') });
  check(await P.ev(`G.cells[14] === 'w' && !G.cells[35] && !G.cells[21] && !G.cells[42] && ckPath.length === 0`), 'checkers: second jump completes the double capture');
  await touchMode(P, false);
  await viewport(P, true); await state(P, `Engine.act(G, G.players[1].id, { type: 'move', path: G.moves[0].path }); hostBroadcast(); return true;`); await sleep(200);
  await shot(P, 'checkers-phone');
  await P.close();
}

async function backgammon(port) {
  console.log('backgammon');
  const P = await game(port, 'backgammon');
  // white bearing off: 2 on the 6-point, 2 on the 3-point, the rest off; dice 6-2
  await state(P, `G.white = 0; G.turn = 'w'; const p = Array(26).fill(0); p[6] = 2; p[3] = 2; p[20] = -3; G.pts = p; G.bar = { w: 0, b: 0 }; G.off = { w: 11, b: 12 };
    G.dice = [6, 2]; G.seqs = Engine.sequences({ pts: p.slice(), bar: { ...G.bar }, off: { ...G.off } }, 'w', G.dice); G.played = []; G.undo = { pts: p.slice(), bar: { ...G.bar }, off: { ...G.off } }; hostBroadcast(); return true;`);
  let during = null;
  // illegal: from 6 to 5 (no die of 1)
  await mouseDrag(P, await centre(P, '[data-bg="6"]'), await centre(P, 'polygon[data-pt="5"]'), { wait: 400, whileDown: async () => { during = await held(P); } });
  check(during && during.lifted && during.targets >= 2, `backgammon: the checker lifts with its targets (${JSON.stringify(during)})`);
  check(await P.ev(`G.pts[6] === 2 && G.played.length === 0`) && !(await toastShown(P)), 'backgammon: illegal drop changes nothing');
  // bear off from 6 with the 6 (mouse), then from 3 with the 2 to the 1-point… and a touch bear-off
  await mouseDrag(P, await centre(P, '[data-bg="6"]'), await offTray(P));
  check(await P.ev(`G.off.w === 12 && G.pts[6] === 1 && G.played.length === 1 && G.played[0].die === 6`), 'backgammon: mouse drag to the off tray bears off with the 6');
  await touchMode(P, true);
  await touchDrag(P, await centre(P, '[data-bg="3"]'), await centre(P, 'polygon[data-pt="1"]'));
  check(await P.ev(`G.pts[1] === 1 && G.pts[3] === 1`), 'backgammon: touch drag 3 → 1 with the 2');
  // a combined move: one drag 6 → 1 with 4-1 (both orders possible: larger die first, no hit on the way)
  await state(P, `G.turn = 'w'; const p = Array(26).fill(0); p[6] = 1; p[2] = 1; p[20] = -3; G.pts = p; G.off = { w: 13, b: 12 }; G.dice = [4, 1];
    G.seqs = Engine.sequences({ pts: p.slice(), bar: { ...G.bar }, off: { ...G.off } }, 'w', G.dice); G.played = []; G.undo = { pts: p.slice(), bar: { ...G.bar }, off: { ...G.off } }; hostBroadcast(); return true;`);
  await touchDrag(P, await centre(P, '[data-bg="6"]'), await centre(P, 'polygon[data-pt="1"]'));
  check(await P.ev(`G.pts[1] === 1 && G.pts[2] === 1 && G.pts[6] === 0 && G.log[G.log.length - 1].endsWith('moves 6/2 2/1.')`), 'backgammon: one drag 6 → 1 plays 4 then 1 (larger die first, no hit)');
  await touchMode(P, false);
  await state(P, `G.turn = 'w'; const p = Array(26).fill(0); p[6] = 3; p[4] = 2; p[2] = 4; p[20] = -3; G.pts = p; G.off = { w: 6, b: 12 }; G.dice = [6, 4];
    G.seqs = Engine.sequences({ pts: p.slice(), bar: { ...G.bar }, off: { ...G.off } }, 'w', G.dice); G.played = []; hostBroadcast(); return true;`);
  // touch bear-off to the tray
  await touchMode(P, true);
  await touchDrag(P, await centre(P, '[data-bg="6"]'), await offTray(P));
  check(await P.ev(`G.off.w === 7 && G.pts[6] === 2`), 'backgammon: touch drag to the off tray bears off');
  await touchMode(P, false);
  await shot(P, 'backgammon-desktop');
  await viewport(P, true); await sleep(200); await shot(P, 'backgammon-phone');
  await P.close();
}
// the middle of the "off" tray on screen
const offTray = P => P.ev(`(() => { const t = [...document.querySelectorAll('svg.board text')].find(e => e.textContent === 'off'); const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top - 60 }; })()`);

async function morris(port) {
  console.log('morris');
  const P = await game(port, 'morris');
  await state(P, `G.white = 0; G.turn = 'w'; hostBroadcast(); return true;`);
  const pt = i => P.ev(`(() => { const e = [...document.querySelectorAll('circle[data-pt="${i}"]')][0]; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await mouseDrag(P, await centre(P, '[data-mm="pile"]'), await pt(0));
  check(await P.ev(`G.cells[0] === 'w' && G.hand.w === 8`), 'morris: dragging from the pile places a man');
  await state(P, `Engine.act(G, G.players[1].id, { type: 'place', at: 23 }); hostBroadcast(); return true;`);
  await mouseDrag(P, await centre(P, '[data-mm="pile"]'), { x: (await pt(0)).x + 3, y: (await pt(0)).y + 2 }, { wait: 400 });
  check(await P.ev(`G.hand.w === 8 && G.cells.filter(Boolean).length === 2`) && !(await toastShown(P)), 'morris: dropping on a taken point changes nothing');
  await touchMode(P, true);
  await touchDrag(P, await centre(P, '[data-mm="pile"]'), await pt(1));
  check(await P.ev(`G.cells[1] === 'w' && G.hand.w === 7`), 'morris: touch drag from the pile places a man');
  await touchMode(P, false);
  await shot(P, 'morris-desktop');
  await viewport(P, true); await sleep(200); await shot(P, 'morris-phone');
  await P.close();
}

(async () => {
  const B = await launch();
  try {
    await chess(B.port);
    await chessLevels(B.port);
    await fixedOthers(B.port);
    await checkers(B.port);
    await backgammon(B.port);
    await morris(B.port);
  } catch (e) { check(false, 'ERROR ' + (e.stack || e.message)); }
  finally {
    B.proc.kill();
    await sleep(300); try { fs.rmSync(B.dir, { recursive: true, force: true }); } catch (e) { /* the browser may still hold files */ }
  }
  K.done();
})();
