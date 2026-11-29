// Shared board UI helpers (see "UI rules" in CLAUDE.md). Not a module: the build inlines this file at /*__UI__*/.
//
// PanZoom(svg, home, opts): zoom and pan an <svg> board through its viewBox.
//   - mouse wheel zooms at the pointer, drag pans, two-finger pinch zooms (touch), and
//   - +/−/fit buttons are added to the board's wrapper (opts.wrap, default: the svg's parent; it must be position:relative).
//   - A drag never counts as a click: the click that ends a pan is swallowed, so click handlers on board elements stay simple.
//   home: {x, y, w, h} = the "fit" view. Returns { fit(), zoom(f, clientX, clientY), moved() }.
// The wrapper needs `touch-action:none` so the browser doesn't scroll the page while pinching the board.
function PanZoom(svg, home, opts) {
  opts = opts || {};
  const wrap = opts.wrap || svg.parentNode;
  const minW = opts.minW || home.w / 5, maxW = opts.maxW || home.w * 1.4;
  let vb = { ...home };
  const apply = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  const fit = () => { vb = { ...home }; apply(); };
  // screen point -> board point, honouring preserveAspectRatio="xMidYMid meet"
  function toBoard(cx, cy) {
    const r = svg.getBoundingClientRect(), sc = Math.max(vb.w / r.width, vb.h / r.height);
    const ox = (r.width - vb.w / sc) / 2, oy = (r.height - vb.h / sc) / 2;
    return { x: vb.x + ((cx ?? r.left + r.width / 2) - r.left - ox) * sc, y: vb.y + ((cy ?? r.top + r.height / 2) - r.top - oy) * sc, sc };
  }
  function zoom(f, cx, cy) {
    const p = toBoard(cx, cy);
    const nw = Math.min(maxW, Math.max(minW, vb.w * f)), k = nw / vb.w;
    vb = { x: p.x - (p.x - vb.x) * k, y: p.y - (p.y - vb.y) * k, w: vb.w * k, h: vb.h * k }; apply();
  }
  let pointers = new Map(), start = null, pinch = 0, dragged = false;
  svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
  svg.addEventListener('pointerdown', e => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { dragged = false; start = { x: e.clientX, y: e.clientY, vb: { ...vb } }; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  svg.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && d) zoom(pinch / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d; dragged = true; return;
    }
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!dragged && Math.hypot(dx, dy) > 6) { dragged = true; svg.classList.add('dragging'); try { svg.setPointerCapture(e.pointerId); } catch (err) {} }
    if (dragged) { const r = svg.getBoundingClientRect(), sc = Math.max(start.vb.w / r.width, start.vb.h / r.height); vb.x = start.vb.x - dx * sc; vb.y = start.vb.y - dy * sc; apply(); }
  });
  const up = e => {
    pointers.delete(e.pointerId); svg.classList.remove('dragging');
    if (pointers.size < 2) pinch = 0;
    if (pointers.size === 1) { const p = [...pointers.values()][0]; start = { x: p.x, y: p.y, vb: { ...vb } }; }
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  // swallow the click that ends a drag, before it reaches spots, paths or sites
  svg.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
  if (opts.buttons !== false) {
    const box = document.createElement('div'); box.className = 'pz-buttons';
    box.innerHTML = '<button type="button" title="Zoom in">+</button><button type="button" title="Zoom out">−</button><button type="button" title="Fit the board">⤢</button>';
    const [zi, zo, zf] = box.querySelectorAll('button');
    zi.onclick = () => zoom(1 / 1.3); zo.onclick = () => zoom(1.3); zf.onclick = fit;
    wrap.appendChild(box);
  }
  fit();
  return { fit, zoom, moved: () => dragged, toBoard };
}
// Styles for the zoom buttons and for decision panels ("sheets") that must not cover the board.
// A sheet is the game's #modal with class "sheet": docked over the side panel on desktop, a bottom sheet on phones.
(function () {
  const css = `.pz-buttons{position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:6px;z-index:5}
.pz-buttons button{width:36px;height:36px;padding:0;font-size:18px;background:#1d2328cc;color:#fff;border:0;border-radius:8px;cursor:pointer;backdrop-filter:blur(4px)}
svg.dragging{cursor:grabbing}
#modal.sheet{inset:auto 0 0 auto;width:var(--side-w,350px);height:auto;max-height:calc(100% - 50px);background:none;padding:0;display:flex;align-items:stretch;justify-content:stretch;pointer-events:none}
#modal.sheet .box{pointer-events:auto;width:100%;max-height:calc(100vh - 50px);border-radius:16px 0 0 0;box-shadow:-12px 0 40px #000a;overflow:auto;padding:18px}
@media (max-width:860px){ #modal.sheet{left:0;width:100%;max-height:45vh} #modal.sheet .box{border-radius:16px 16px 0 0;max-height:45vh;box-shadow:0 -12px 40px #000a} }`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
})();
