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

// ---------------- side panel + log (every game; see "UI rules" in CLAUDE.md) ----------------
// SideLog.render(lines, fmt): the side panel never scrolls as a whole. On the first call it puts every section of #side
// except the log's into one top area (Players, Actions…: always visible, scrolls inside itself only when it gets taller
// than the panel minus the log (the log text keeps ~150 px)); the log section fills the rest and scrolls in its own box.
// The log stays pinned to the newest line. Scroll up to read and it stops following: a "↓ N new events" button jumps back.
// Lines are added/removed incrementally (the view sends the last 60), so your reading position doesn't jump.
// Phones (≤ 860 px): the log is a collapsible section, closed by default, with the last line as a one-line preview.
const SideLog = (function () {
  const MOBILE = '(max-width:860px)';
  const css = `
@media (min-width:861px){
  #side.sl{overflow:hidden!important;min-height:0}
  #side.sl>.sl-top{flex:0 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column}
  #side.sl>.sl-log{flex:1 1 196px;min-height:196px!important;display:flex;flex-direction:column;border-bottom:0;position:relative}
  #side.sl #log{flex:1 1 0;min-height:0!important;max-height:none!important;overflow-y:auto}
  .sl-head .sl-prev,.sl-head .sl-tog{display:none}
}
#side.sl .sl-head{display:flex;align-items:center;gap:8px}
#side.sl .sl-new{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);z-index:2;padding:5px 12px;border-radius:14px;font-size:12px;
  background:var(--accent,#e0a040);color:#1a1205;border:0;box-shadow:0 3px 10px #0008;cursor:pointer;white-space:nowrap}
#side.sl .sl-new.hidden{display:none}
@media (max-width:860px){
  #side.sl>.sl-log{position:relative}
  #side.sl .sl-head{cursor:pointer;margin-bottom:0!important;user-select:none}
  #side.sl .sl-log.open .sl-head{margin-bottom:8px!important}
  #side.sl .sl-prev{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-transform:none;letter-spacing:0;font-weight:400;font-size:12.5px;color:var(--text,#ddd)}
  #side.sl .sl-tog{transition:transform .2s}
  #side.sl .sl-log.open .sl-tog{transform:rotate(90deg)}
  #side.sl .sl-log:not(.open) #log,#side.sl .sl-log:not(.open) .sl-new{display:none}
  #side.sl .sl-log.open .sl-prev{visibility:hidden}
  #side.sl .sl-log.open #log{max-height:240px!important;min-height:0!important;overflow-y:auto}
}`;
  let el = null, sec = null, btn = null, prev = [], pinned = true, unread = 0, fmtOf = null;
  const atBottom = () => el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  const toBottom = () => { el.scrollTop = el.scrollHeight; pinned = true; unread = 0; showBtn(); };
  function showBtn() { btn.classList.toggle('hidden', pinned || !unread); btn.textContent = `↓ ${unread} new event${unread === 1 ? '' : 's'}`; }
  function init() {
    const side = document.getElementById('side'); el = document.getElementById('log');
    if (!side || !el) return false;
    sec = el.closest('section');
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const top = document.createElement('div'); top.className = 'sl-top';
    [...side.children].filter(c => c !== sec).forEach(c => top.appendChild(c));
    side.insertBefore(top, sec);
    side.classList.add('sl');
    sec.removeAttribute('style'); sec.classList.add('sl-log');
    const h = sec.querySelector('h3');
    if (h) { h.classList.add('sl-head'); h.innerHTML = `<span>${h.textContent}</span><span class="sl-prev"></span><span class="sl-tog">▸</span>`;
      h.onclick = () => { if (!matchMedia(MOBILE).matches) return; sec.classList.toggle('open'); if (sec.classList.contains('open')) toBottom(); }; }
    btn = document.createElement('button'); btn.className = 'sl-new hidden'; btn.type = 'button'; btn.onclick = toBottom; sec.appendChild(btn);
    el.addEventListener('scroll', () => { pinned = atBottom(); if (pinned) unread = 0; showBtn(); }, { passive: true });
    // the window or layout changed size: keep the newest line in view if we were following
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (pinned) el.scrollTop = el.scrollHeight; }).observe(el);
    return true;
  }
  const row = l => { const d = document.createElement('div'); d.innerHTML = fmtOf(l); return d; };
  function render(lines, fmt) {
    if (!el && !init()) return;
    fmtOf = fmt || (l => String(l).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
    lines = lines || [];
    const wasPinned = pinned && (el.clientHeight === 0 || atBottom() || pinned);
    // overlap: the old list without its first k lines is the start of the new one
    let k = -1;
    for (let s = 0; s <= prev.length; s++) { const m = prev.length - s; if (m > lines.length) continue; let ok = true; for (let j = 0; j < m; j++) if (prev[s + j] !== lines[j]) { ok = false; break; } if (ok) { k = s; break; } }
    if (k < 0 || el.children.length !== prev.length) {
      el.innerHTML = ''; lines.forEach(l => el.appendChild(row(l)));
      if (!wasPinned) unread += lines.length;
    } else {
      let gone = 0;
      for (let s = 0; s < k; s++) { gone += el.firstChild.offsetHeight; el.removeChild(el.firstChild); }
      const add = lines.slice(prev.length - k);
      add.forEach(l => el.appendChild(row(l)));
      if (!wasPinned) { el.scrollTop = Math.max(0, el.scrollTop - gone); unread += add.length; }
    }
    prev = lines.slice();
    if (wasPinned) el.scrollTop = el.scrollHeight;
    const pv = sec.querySelector('.sl-prev'); if (pv) pv.innerHTML = lines.length ? fmtOf(lines[lines.length - 1]) : '';
    showBtn();
  }
  return { render, state: () => ({ pinned, unread }) };
})();
