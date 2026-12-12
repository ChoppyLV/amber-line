// Board UI (browser) for the board games under games/: one SVG that survives re-renders; an always-visible legend.
// Not a module: inlined by shared/build-game.js next to shared/cardui.js.
//   const B = BoardUI.mount($('table'), { x, y, w, h }, key);  B.layer.innerHTML = '…svg…';  B.legend('…html…');
//   BoardUI.onClick(B.layer, '[data-cell]', el => …)
// Small fixed boards (the default): the home view always fits the space, centred, and never pans, zooms or scrolls —
// it only resizes with the window. Big maps pass { zoom: true } (PanZoom from shared/ui.js: wheel, drag, pinch,
// +/−/fit buttons; a drag never counts as a click). B.pz.toBoard(clientX, clientY) works in both modes.
const BoardUI = (function () {
  'use strict';
  const css = `
.bwrap{position:relative;touch-action:none;width:100%;height:100%;min-height:340px;flex:1;display:flex}
.bwrap svg.board{width:100%;height:100%;display:block;user-select:none;-webkit-user-select:none}
.blegend{position:absolute;left:10px;bottom:10px;background:#000b;color:#eee;border-radius:10px;padding:6px 9px;font:11.5px/1.45 system-ui;max-width:190px;pointer-events:none;z-index:4}
.blegend .sw{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:5px;vertical-align:-1px;border:1px solid #0008}
.binfo{position:absolute;left:10px;top:10px;background:#000b;color:#eee;border-radius:10px;padding:6px 10px;font:12.5px system-ui;z-index:4;pointer-events:none}
.binfo:empty{display:none}
#table.boardtable{padding:0;overflow:hidden}
/* narrow fixed board: info above, board, legend below — nothing covers the board */
.bwrap.tight{flex-direction:column}
.bwrap.tight svg.board{flex:1 1 0;min-height:0;height:auto}
.bwrap.tight .binfo{position:static;order:-1;margin:8px 10px 0;align-self:flex-start}
.bwrap.tight .blegend{position:static;order:2;margin:0 10px 10px;max-width:none;align-self:flex-start}
`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  let cur = null;
  // the fixed view: same toBoard() as PanZoom, nothing else. The home view has side margins for the legend; when the
  // width is what limits the board (phones), those margins go: the view is cut to the drawing's own width (measured
  // once, on the first drawing), so the board fills the width, with the info box above it and the legend below it.
  function FixedView(svg, home, wrap, layer) {
    let vb = home, tight = null;
    const apply = () => {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const scale = v => Math.min(r.width / v.w, r.height / v.h);
      const next = tight && scale(tight) > scale(home) * 1.04 ? tight : home;
      if (next !== vb || !svg.getAttribute('viewBox')) { vb = next; svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); wrap.classList.toggle('tight', vb === tight); }
    };
    svg.setAttribute('viewBox', `${home.x} ${home.y} ${home.w} ${home.h}`);
    const measure = () => {
      if (tight || !layer.firstChild) return;
      let b; try { b = layer.getBBox(); } catch (e) { return; }
      if (!b.width) return;
      const pad = Math.max(8, b.width * 0.02), x = Math.max(home.x, b.x - pad), x2 = Math.min(home.x + home.w, b.x + b.width + pad);
      tight = { x, y: home.y, w: x2 - x, h: home.h };
      apply();
    };
    new MutationObserver(measure).observe(layer, { childList: true });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (!(typeof DragMove !== 'undefined' && DragMove.busy())) apply(); }).observe(wrap);
    function toBoard(cx, cy) {
      const r = svg.getBoundingClientRect(), sc = Math.max(vb.w / r.width, vb.h / r.height);
      const ox = (r.width - vb.w / sc) / 2, oy = (r.height - vb.h / sc) / 2;
      return { x: vb.x + ((cx ?? r.left + r.width / 2) - r.left - ox) * sc, y: vb.y + ((cy ?? r.top + r.height / 2) - r.top - oy) * sc, sc };
    }
    // no wheel/drag/pinch handling at all; stop the browser's own double-tap zoom and wheel-scroll on the board
    svg.addEventListener('wheel', e => e.preventDefault(), { passive: false });
    return { fit() {}, zoom() {}, moved: () => false, toBoard, fixed: true };
  }
  function mount(el, home, key, opts) {
    opts = opts || {};
    key = (key || 'board') + (opts.zoom ? ':zoom' : '');
    if (cur && cur.key === key && el.contains(cur.wrap)) return cur;
    el.classList.add('boardtable');
    el.innerHTML = `<div class="bwrap"><svg class="board" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><g class="layer"></g></svg><div class="binfo"></div><div class="blegend"></div></div>`;
    const wrap = el.querySelector('.bwrap'), svg = wrap.querySelector('svg');
    const pz = opts.zoom ? PanZoom(svg, home, { wrap }) : FixedView(svg, home, wrap, svg.querySelector('.layer'));
    cur = { key, wrap, svg, pz, layer: svg.querySelector('.layer'), legend: h => { wrap.querySelector('.blegend').innerHTML = h; }, info: h => { wrap.querySelector('.binfo').innerHTML = h; } };
    return cur;
  }
  function onClick(root, sel, fn) { root.querySelectorAll(sel).forEach(e => e.addEventListener('click', ev => { ev.stopPropagation(); fn(e, ev); })); }
  return { mount, onClick };
})();
