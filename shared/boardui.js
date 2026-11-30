// Board UI (browser) for the board games under games/: one SVG that survives re-renders, so pan/zoom state
// (PanZoom from shared/ui.js: wheel, drag, pinch, +/−/fit buttons) is kept; an always-visible legend on the board.
// Not a module: inlined by shared/build-game.js next to shared/cardui.js.
//   const B = BoardUI.mount($('table'), { x, y, w, h });  B.layer.innerHTML = '…svg…';  B.legend('…html…');
//   BoardUI.onClick(B.layer, '[data-cell]', el => …)   — a drag never counts as a click (PanZoom swallows it)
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
`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  let cur = null;
  function mount(el, home, key) {
    key = key || 'board';
    if (cur && cur.key === key && el.contains(cur.wrap)) return cur;
    el.classList.add('boardtable');
    el.innerHTML = `<div class="bwrap"><svg class="board" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><g class="layer"></g></svg><div class="binfo"></div><div class="blegend"></div></div>`;
    const wrap = el.querySelector('.bwrap'), svg = wrap.querySelector('svg');
    const pz = PanZoom(svg, home, { wrap });
    cur = { key, wrap, svg, pz, layer: svg.querySelector('.layer'), legend: h => { wrap.querySelector('.blegend').innerHTML = h; }, info: h => { wrap.querySelector('.binfo').innerHTML = h; } };
    return cur;
  }
  function onClick(root, sel, fn) { root.querySelectorAll(sel).forEach(e => e.addEventListener('click', ev => { ev.stopPropagation(); fn(e, ev); })); }
  return { mount, onClick };
})();
