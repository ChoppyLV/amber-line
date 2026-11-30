// Build helper: inlines PeerJS, shared/net.js and (if the page asks for it) shared/ui.js (configured from games.json) into a game's app.html.
// The app.html must contain the PeerJS <script src> tag and the /*__NET__*/ placeholder inside its main <script>.
'use strict';
const fs = require('fs');
const path = require('path');
const { byId } = require('./games.js');
const PEER_TAG = '<script src="https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"></script>';
function inlineNet(html, gameId) {
  const g = byId(gameId);
  if (!html.includes(PEER_TAG) || !html.includes('/*__NET__*/')) throw new Error(gameId + ': app.html needs the PeerJS tag and /*__NET__*/');
  const peer = fs.readFileSync(require.resolve('peerjs/dist/peerjs.min.js'), 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '');
  // home: the game picker, relative to the game's folder ('' → home/, 'driftholm' → ../home/, 'games/x' → ../../home/),
  // so the same page works at /home/ (self-hosted) and /amber-line/home/ (GitHub Pages)
  const home = '../'.repeat(g.folder ? g.folder.split('/').length : 0) + 'home/';
  const cfg = { id: g.id, prefix: g.prefix, storage: g.storage, sandboxNoSave: !!g.sandboxNoSave, home };
  const net = '// ---- shared/net.js ----\nconst NET_CFG = ' + JSON.stringify(cfg) + ';\n' + fs.readFileSync(path.join(__dirname, 'net.js'), 'utf8') + '// ---- end shared/net.js ----';
  html = html.replace(PEER_TAG, () => '<script>' + peer + '</script>').replace('/*__NET__*/', () => net);
  // optional shared board helpers (pan/zoom, sheets): shared/ui.js at /*__UI__*/
  if (html.includes('/*__UI__*/')) html = html.replace('/*__UI__*/', () => '// ---- shared/ui.js ----\n' + fs.readFileSync(path.join(__dirname, 'ui.js'), 'utf8') + '// ---- end shared/ui.js ----');
  return html;
}
module.exports = { inlineNet };
