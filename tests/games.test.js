// Runs every game's tests under games/<id>/tests/test.js (each in its own process). Part of npm test.
//   node tests/games.test.js            all games
//   node tests/games.test.js durak      just these
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const want = process.argv.slice(2);
const ids = fs.readdirSync(path.join(ROOT, 'games')).filter(id => fs.existsSync(path.join(ROOT, 'games', id, 'tests', 'test.js')) && (!want.length || want.includes(id)));
let bad = 0;
for (const id of ids) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'games', id, 'tests', 'test.js')], { encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const fails = out.split('\n').filter(l => /^(FAIL|GAME ERROR|END CHECK)|Error/.test(l));
  console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'} ${id.padEnd(12)} ${((Date.now() - t0) / 1000).toFixed(1)}s  ${out.trim().split('\n').pop()}`);
  if (r.status !== 0) { bad++; fails.slice(0, 8).forEach(l => console.log('       ' + l)); }
}
console.log(bad ? `\n${bad} game test file(s) FAILED` : `\nall ${ids.length} games passed`);
process.exit(bad ? 1 : 0);
