// The one list of games (games.json), used by the builds, server/server.js and tests/server.test.js.
// Each entry: id, folder ('' = repo root), title, blurb, players, prefix (room id prefix, '<id>-v<N>-'),
// storage (localStorage key prefix), optional sandboxNoSave, card {bg, accent} for the home page.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const games = JSON.parse(fs.readFileSync(path.join(ROOT, 'games.json'), 'utf8'));
for (const g of games) {
  if (!/^[a-z0-9]+-v\d+-$/.test(g.prefix)) throw new Error(`games.json: bad prefix for ${g.id}: ${g.prefix}`);
  if (typeof g.folder !== 'string' || /^\/|\.\.|\/$/.test(g.folder)) throw new Error(`games.json: bad folder for ${g.id}`);
}
// URL of a game's page: '/' for the root game, '/<folder>/' otherwise (same layout as GitHub Pages).
const urlOf = g => g.folder ? '/' + g.folder + '/' : '/';
const pageOf = g => path.posix.join(g.folder, 'index.html');
const byId = id => { const g = games.find(g => g.id === id); if (!g) throw new Error('games.json has no game ' + id); return g; };
module.exports = { games, urlOf, pageOf, byId, ROOT };
