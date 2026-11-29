// Build helper: inlines PeerJS and shared/net.js (configured from games.json) into a game's app.html.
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
  const cfg = { prefix: g.prefix, storage: g.storage, sandboxNoSave: !!g.sandboxNoSave };
  const net = '// ---- shared/net.js ----\nconst NET_CFG = ' + JSON.stringify(cfg) + ';\n' + fs.readFileSync(path.join(__dirname, 'net.js'), 'utf8') + '// ---- end shared/net.js ----';
  return html.replace(PEER_TAG, () => '<script>' + peer + '</script>').replace('/*__NET__*/', () => net);
}
module.exports = { inlineNet };
