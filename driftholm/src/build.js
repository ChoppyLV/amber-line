// Builds driftholm/index.html: app.html + PeerJS + shared/net.js + engine + bot.
const fs = require('fs'); const path = require('path'); process.chdir(__dirname);
const { inlineNet } = require('../../shared/build-net.js');
let h = inlineNet(fs.readFileSync('app.html', 'utf8'), 'driftholm');
const eng = fs.readFileSync('engine.js', 'utf8');
const bot = fs.readFileSync('bot.js', 'utf8');
h = h.replace('__ENGINE__', () => eng).replace('__BOT__', () => bot);
fs.writeFileSync(path.join(__dirname, '..', 'index.html'), h); console.log('bytes', h.length);
