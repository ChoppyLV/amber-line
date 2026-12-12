// Drag and drop for moving a piece from A to B on a BoardUI board (chess, checkers, backgammon, morris).
// Not a module: inlined by shared/build-game.js after shared/boardui.js.
//
//   DragMove.bind(B, '[data-pc]', {
//     lift(el)      → markup (svg) for the legal targets, or null/false = this piece can't be picked up (not your turn,
//                     not your piece, no legal move): it doesn't lift and the press is left to PanZoom (pans the board)
//     drop(el, pt)  → pt = board point under the piece; return true when that made a move (or a step of one), else the
//                     piece glides back to where it was and nothing happens (no message)
//     click(el)     → pressed and released without moving: show the piece's moves (never move it)
//     cancel(el)    → optional, after a piece glided back
//     square(el)    → the piece's square {x, y, w, h} in board units: a press anywhere in it picks the piece up (an
//                     invisible hit area is added to el, so el itself must have no transform), and the drop point is
//                     the centre of that square carried along with the pointer — wherever you grabbed, the piece lands
//                     on the square its centre is over. Without square(), the grab point is used.
//   })
//   DragMove.busy() → true while a piece is held: don't redraw the board under it.
//
// Press = the piece lifts (scale + shadow) and its targets light up at once; it follows the mouse or finger; on touch
// it is drawn a little above the finger so you can see where it lands (the drop point is the piece, not the finger).
// Pointer events only; the press never reaches the board (PanZoom on big maps), so a drag never pans/zooms or scrolls
// (the board wrapper has touch-action:none). The native click after a handled press is swallowed (click() replaces it).
const DragMove = (function () {
  'use strict';
  const css = `
.dm-lift{filter:drop-shadow(0 8px 7px #000a);cursor:grabbing}
svg.dm-active,svg.dm-active *{cursor:grabbing!important}
.dm-targets{pointer-events:none}
[data-dm]{cursor:grab}
`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  let cur = null;
  const LIFT_PX = { touch: 46, pen: 18, mouse: 0 };   // how far above the pointer the piece is drawn, in screen px
  const START_PX = 4;                                 // movement before a press counts as a drag

  function bind(B, sel, h) {
    B.layer.querySelectorAll(sel).forEach(el => {
      el.setAttribute('data-dm', '');
      const q = h.square && h.square(el);
      if (q) {
        const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        [['x', q.x], ['y', q.y], ['width', q.w], ['height', q.h], ['fill', '#000'], ['fill-opacity', 0], ['class', 'dm-hit']].forEach(([k, v]) => r.setAttribute(k, v));
        el.insertBefore(r, el.firstChild);
        el._dmSq = q;
      }
      el.addEventListener('pointerdown', ev => press(ev, el, B, h));
    });
  }

  function press(ev, el, B, h) {
    if (cur || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    const marks = h.lift(el);
    if (!marks) return;                                // not liftable: let PanZoom have it
    ev.stopPropagation(); ev.preventDefault();
    const svg = B.svg, p0 = B.pz.toBoard(ev.clientX, ev.clientY), q = el._dmSq;
    const c0 = q ? { x: q.x + q.w / 2, y: q.y + q.h / 2 } : { x: p0.x, y: p0.y };   // the point that is dropped
    const tg = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    tg.setAttribute('class', 'dm-targets'); tg.innerHTML = marks === true ? '' : marks;
    el.parentNode.appendChild(tg); el.parentNode.appendChild(el);   // targets, then the piece on top
    const orig = el.getAttribute('transform') || '';
    el.classList.add('dm-lift'); svg.classList.add('dm-active');
    cur = { el, B, h, id: ev.pointerId, type: ev.pointerType, x0: ev.clientX, y0: ev.clientY, p0, c0, orig, tg, moved: false, lift: 0, pt: c0 };
    place(ev.clientX, ev.clientY);
    // a second finger while holding a piece must not start a pinch/pan
    svg.addEventListener('pointerdown', block, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancelEv, true);
  }
  function block(e) { if (cur && e.pointerId !== cur.id) { e.stopPropagation(); e.preventDefault(); } }

  // draw the held piece: scaled 1.12 around its centre, moved with the pointer (and lifted above the finger on touch)
  function place(cx, cy) {
    const c = cur, p = c.B.pz.toBoard(cx, cy);
    c.lift = c.moved ? (LIFT_PX[c.type] || 0) * p.sc : 0;
    c.pt = { x: c.c0.x + p.x - c.p0.x, y: c.c0.y + p.y - c.p0.y - c.lift };
    c.el.setAttribute('transform', `translate(${c.pt.x} ${c.pt.y}) scale(1.12) translate(${-c.c0.x} ${-c.c0.y}) ${c.orig}`);
  }
  function move(e) {
    if (!cur || e.pointerId !== cur.id) return;
    e.preventDefault();
    if (!cur.moved && Math.hypot(e.clientX - cur.x0, e.clientY - cur.y0) > START_PX) cur.moved = true;
    if (cur.moved) place(e.clientX, e.clientY);
  }
  function finish() {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancelEv, true);
    cur.B.svg.removeEventListener('pointerdown', block, true);
    cur.B.svg.classList.remove('dm-active');
    const c = cur; cur = null; return c;
  }
  function up(e) {
    if (!cur || e.pointerId !== cur.id) return;
    e.preventDefault();
    const c = finish();
    swallowClick(c.B.svg);                            // the game gets click() below, never a native click as well
    if (!c.moved) { reset(c); c.h.click && c.h.click(c.el); return; }
    let ok = false;
    try { ok = c.h.drop(c.el, c.pt); } catch (err) { console.warn('drop', err); }
    if (!ok) glideBack(c);
    else c.tg.remove();
  }
  function cancelEv(e) { if (!cur || e.pointerId !== cur.id) return; glideBack(finish()); }
  function reset(c) { c.el.classList.remove('dm-lift'); c.el.setAttribute('transform', c.orig); c.tg.remove(); }
  // smooth snap back (~160 ms), then the game redraws
  function glideBack(c) {
    const from = c.pt, to = c.c0, t0 = performance.now(), T = 160;
    const step = now => {
      const k = Math.min(1, (now - t0) / T), e = 1 - Math.pow(1 - k, 3);
      const x = from.x + (to.x - from.x) * e, y = from.y + (to.y - from.y) * e, sc = 1.12 - 0.12 * e;
      c.el.setAttribute('transform', `translate(${x} ${y}) scale(${sc}) translate(${-c.c0.x} ${-c.c0.y}) ${c.orig}`);
      if (k < 1 && c.el.isConnected) requestAnimationFrame(step);
      else { reset(c); c.h.cancel && c.h.cancel(c.el); }
    };
    requestAnimationFrame(step);
  }
  // only a click on the board (or on a piece the redraw removed) — a quick click on a panel button must still work
  function swallowClick(svg) {
    const f = e => { if (e.target.isConnected && !svg.contains(e.target)) return; e.stopPropagation(); e.preventDefault(); off(); };
    const off = () => { window.removeEventListener('click', f, true); window.removeEventListener('pointerdown', off, true); };
    window.addEventListener('click', f, true);
    window.addEventListener('pointerdown', off, true);   // a new press owns the next click
    setTimeout(off, 400);
  }
  return { bind, busy: () => !!cur };
})();
