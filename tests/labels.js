// Amber Line: city labels must not cover another city's dot or another label.
// Approximates each label box from the LABEL offsets in src/app.html (21px Georgia). Used by tests/test.js.
'use strict';
const fs = require('fs'), path = require('path');
function labelProblems(MAP) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.html'), 'utf8');
  const m = html.match(/const LABEL = \{[^]*?\n\};/); if (!m) return ['LABEL table not found'];
  const LABEL = Function('return ' + m[0].slice('const LABEL = '.length).replace(/;$/, ''))();
  const W = s => s.length * 10.5, H = 20;   // ~0.5em per character at 21px
  const box = id => { const c = MAP.cities[id], [dx, dy, an] = LABEL[id] || [0, -16, 'middle'], w = W(c.name), x = c.x + dx, y = c.y + dy;
    const x0 = an === 'end' ? x - w : an === 'middle' ? x - w / 2 : x; return { x0, x1: x0 + w, y0: y - H + 4, y1: y + 4 }; };
  const out = [], ids = Object.keys(MAP.cities), B = {}; ids.forEach(id => B[id] = box(id));
  const hitDot = (b, c) => { const nx = Math.max(b.x0, Math.min(c.x, b.x1)), ny = Math.max(b.y0, Math.min(c.y, b.y1)); return Math.hypot(nx - c.x, ny - c.y) < 13; };
  const hitBox = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  for (const a of ids) for (const b of ids) if (a !== b) {
    if (hitDot(B[a], MAP.cities[b])) out.push(`${MAP.cities[a].name} label covers the ${MAP.cities[b].name} dot`);
    if (a < b && hitBox(B[a], B[b])) out.push(`${MAP.cities[a].name} and ${MAP.cities[b].name} labels overlap`);
  }
  return out;
}
module.exports = { labelProblems };
if (require.main === module) { const p = labelProblems(require('../src/map.json')); console.log(p.length ? p.join('\n') : 'no label problems'); }
