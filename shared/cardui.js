// Card table UI (browser) for every card game: card faces/backs, a hand you can select from, piles,
// a table area, and simple animations (cards that are new since the last render slide in).
// Uses shared/cards.js. Not a module: inlined by shared/build-game.js.
const CardUI = (function () {
  'use strict';
  const css = `
.card{position:relative;width:var(--cw,64px);height:calc(var(--cw,64px)*1.42);border-radius:8px;background:#fdfbf5;border:1px solid #0005;box-shadow:0 2px 6px #0006;
  color:#1b1b1b;font:700 calc(var(--cw,64px)*.27)/1 Georgia,serif;flex:none;user-select:none;-webkit-user-select:none;transition:transform .15s,box-shadow .15s}
.card.red{color:#c0281e}
.card .tl{position:absolute;left:6%;top:5%;text-align:center;line-height:.95}
.card .tl small{display:block;font-size:.85em}
.card .mid{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:calc(var(--cw,64px)*.5)}
.card .br{position:absolute;right:6%;bottom:5%;transform:rotate(180deg);text-align:center;line-height:.95}
.card .br small{display:block;font-size:.85em}
.card.back{background:repeating-linear-gradient(45deg,#2a4f7a,#2a4f7a 5px,#335f91 5px,#335f91 10px);border:3px solid #f2ead6}
.card.back *{display:none}
.card.trumpcard{box-shadow:0 0 0 3px #ffb84d,0 2px 6px #0006}
.card.click{cursor:pointer}.card.click:hover{transform:translateY(-6px)}
.card.sel{transform:translateY(-14px);box-shadow:0 0 0 3px #ffb84d,0 8px 14px #0008}
.card.dim{opacity:.45}
.card.hint{box-shadow:0 0 0 3px #7fe08a,0 2px 6px #0006}
.card.target{cursor:pointer;box-shadow:0 0 0 3px #7fe08a,0 0 14px #7fe08a}
.card.new{animation:cardIn .35s ease-out}
@keyframes cardIn{from{transform:translateY(-30px) scale(.9);opacity:0}to{transform:none;opacity:1}}
.cards-row{display:flex;gap:6px;flex-wrap:wrap;align-items:flex-end}
.hand-fan{display:flex;align-items:flex-end;padding-top:16px;min-height:calc(var(--cw,64px)*1.42 + 18px)}
.hand-fan .card{margin-right:6px}
.hand-fan.tight .card{margin-right:calc(var(--cw,64px)*-.38)}
.hand-fan .card:last-child{margin-right:0}
.pile{display:flex;flex-direction:column;align-items:center;gap:4px;font:600 12px system-ui;color:var(--muted,#aaa)}
.backs{display:flex}.backs .card{--cw:22px;margin-right:-14px;border-width:2px}
/* trick table: seats around a centre where each seat's card lands in front of it */
.tt{display:grid;grid-template-columns:1fr auto 1fr;grid-template-rows:auto auto auto;gap:10px 18px;align-items:center;justify-items:center;width:100%;max-width:820px}
.tt>.N{grid-area:1/2}.tt>.W{grid-area:2/1;justify-self:end}.tt>.E{grid-area:2/3;justify-self:start}.tt>.S{grid-area:3/2}
.ttc{grid-area:2/2;position:relative;--cw:62px;width:calc(var(--cw)*3.4);height:calc(var(--cw)*3.3)}
.ttc .card{position:absolute}
.ttc .pS{left:calc(50% - var(--cw)/2);bottom:0}.ttc .pN{left:calc(50% - var(--cw)/2);top:0}
.ttc .pW{left:0;top:calc(50% - var(--cw)*.71)}.ttc .pE{right:0;top:calc(50% - var(--cw)*.71)}
.ttc .win{box-shadow:0 0 0 3px #ffb84d,0 2px 8px #0008}
`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  const seen = new Set();   // cards shown before: a card not seen yet gets the slide-in animation
  // one card as HTML. opts: { back, cls, data (attributes object), size (px) }
  function card(c, opts) {
    opts = opts || {};
    const attrs = Object.entries(opts.data || {}).map(([k, v]) => ` data-${k}="${v}"`).join('') + (opts.size ? ` style="--cw:${opts.size}px"` : '');
    if (opts.back || !c) return `<div class="card back ${opts.cls || ''}"${attrs}></div>`;
    const key = (opts.key || '') + c, fresh = !seen.has(key); seen.add(key);
    const r = Cards.rankLabel(c[0]), sy = Cards.SYM[c[1]];
    return `<div class="card ${Cards.isRed(c) ? 'red' : ''} ${fresh && opts.animate !== false ? 'new' : ''} ${opts.cls || ''}" title="${Cards.label(c)}"${attrs}><span class="tl">${r}<small>${sy}</small></span><span class="mid">${sy}</span><span class="br">${r}<small>${sy}</small></span></div>`;
  }
  // a row of face-down cards (another player's hand)
  function backs(n, max) { n = Math.min(n, max || 12); return `<span class="backs">${Array(n).fill('<div class="card back"></div>').join('')}</span>`; }
  // a hand. opts: { selected: Set, clickable: card => bool, dim: card => bool, hint: card => bool, size, key }
  function hand(cards, opts) {
    opts = opts || {};
    return `<div class="hand-fan ${cards.length > (opts.spread || 9) ? 'tight' : ''}">${cards.map(c => card(c, { size: opts.size, key: opts.key || 'h', data: { card: c },
      cls: [opts.clickable && opts.clickable(c) ? 'click' : '', opts.selected && opts.selected.has(c) ? 'sel' : '', opts.dim && opts.dim(c) ? 'dim' : '', opts.hint && opts.hint(c) ? 'hint' : ''].join(' ') })).join('')}</div>`;
  }
  // wire clicks on [data-card] elements inside root
  function onCard(root, fn) { root.querySelectorAll('[data-card]').forEach(e => e.onclick = ev => { ev.stopPropagation(); fn(e.dataset.card, e); }); }
  // seat position of the player `offset` seats after me (play goes clockwise: the next player sits on my left)
  const seatPos = (offset, n) => (n === 4 ? ['S', 'W', 'N', 'E'] : n === 3 ? ['S', 'W', 'E'] : ['S', 'N'])[offset];
  // seats: [{ pos, html }]; plays: [{ pos, card, win }] → the trick table
  function trickTable(seats, plays, key) {
    return `<div class="tt">${seats.map(s => `<div class="${s.pos}">${s.html}</div>`).join('')}<div class="ttc">${plays.map(x => card(x.card, { cls: 'p' + x.pos + (x.win ? ' win' : ''), key: key || 't' })).join('')}</div></div>`;
  }
  function pile(label, inner) { return `<div class="pile">${inner}<span>${label}</span></div>`; }
  return { card, backs, hand, onCard, pile, seatPos, trickTable };
})();
