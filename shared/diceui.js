// Dice UI (browser) for the dice games: pip faces, hidden dice, held dice, a roll animation.
// Not a module: inlined by shared/build-game.js next to shared/cardui.js.
const DiceUI = (function () {
  'use strict';
  const css = `
.die{position:relative;width:var(--dw,40px);height:var(--dw,40px);aspect-ratio:1;min-width:var(--dw,40px);box-sizing:border-box;border-radius:22%;background:#fdfbf5;border:1px solid #0005;box-shadow:0 2px 5px #0006;flex:none;display:inline-block}
.die i{position:absolute;width:18%;height:18%;border-radius:50%;background:#1b1b1b;transform:translate(-50%,-50%)}
.die.red i{background:#c0281e}
.die.cup{background:repeating-linear-gradient(45deg,#7a2b2b,#7a2b2b 4px,#8f3535 4px,#8f3535 8px)}
.die.hl{box-shadow:0 0 0 3px #7fe08a,0 2px 5px #0006}
.die.dim{opacity:.35}
.die.held{box-shadow:0 0 0 3px #ffb84d,0 2px 5px #0006;transform:translateY(-4px)}
.die.click{cursor:pointer}
.die.roll{animation:dieRoll .45s ease-out}
@keyframes dieRoll{0%{transform:rotate(-200deg) scale(.6);opacity:.2}100%{transform:none;opacity:1}}
.dice-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
`;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
  const PIPS = { 1: [[50, 50]], 2: [[27, 27], [73, 73]], 3: [[25, 25], [50, 50], [75, 75]], 4: [[27, 27], [73, 27], [27, 73], [73, 73]],
    5: [[25, 25], [75, 25], [50, 50], [25, 75], [75, 75]], 6: [[27, 22], [73, 22], [27, 50], [73, 50], [27, 78], [73, 78]] };
  // one die. opts: { hidden, cls, size, data, roll }
  function die(v, opts) {
    opts = opts || {};
    const attrs = Object.entries(opts.data || {}).map(([k, x]) => ` data-${k}="${x}"`).join('') + (opts.size ? ` style="--dw:${opts.size}px"` : '');
    if (opts.hidden || !v) return `<span class="die cup ${opts.cls || ''}"${attrs}></span>`;
    return `<span class="die ${opts.roll ? 'roll' : ''} ${opts.cls || ''}" title="${v}"${attrs}>${PIPS[v].map(([x, y]) => `<i style="left:${x}%;top:${y}%"></i>`).join('')}</span>`;
  }
  const row = (vals, opts) => `<span class="dice-row">${vals.map((v, k) => die(v, typeof opts === 'function' ? opts(v, k) : opts)).join('')}</span>`;
  return { die, row };
})();
