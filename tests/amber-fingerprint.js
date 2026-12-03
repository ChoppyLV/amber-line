// Fingerprint of Amber Line bot games (seeded engine + seeded Math.random for the bot): every action and the results.
// Used to prove that a rules option left off changes nothing. fingerprint(N, options) → { hash, games }
'use strict';
const crypto = require('crypto');
const R = require('../shared/records.js');
function seededRandom(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function fingerprint(N, options) {
  const h = crypto.createHash('sha256'), real = Math.random, games = [];
  try {
    for (let k = 0; k < N; k++) {
      const seed = 5000 + k * 104729, size = 2 + (k % 4);
      Math.random = seededRandom(seed ^ 0x9e3779b9);
      const { rec, g } = R.simulate('amberline', size, { seed, strict: true, options });
      h.update(JSON.stringify(rec.actions.map(x => [x.p, x.a])) + JSON.stringify(rec.results));
      games.push(g);
    }
  } finally { Math.random = real; }
  return { hash: h.digest('hex'), games };
}
module.exports = { fingerprint, seededRandom };
if (require.main === module) { const t = Date.now(); const f = fingerprint(+(process.argv[2] || 320)); console.log(f.hash, f.games.length, 'games', Date.now() - t, 'ms'); }
