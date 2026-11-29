// Builds index.html (repo root, served by GitHub Pages): app.html + PeerJS + shared/net.js + map + engine.
const fs = require('fs'); const path = require('path'); process.chdir(__dirname);
const { inlineNet } = require('../shared/build-net.js');
let h = inlineNet(fs.readFileSync('app.html', 'utf8'), 'amberline');
const map = fs.readFileSync('map.json', 'utf8').replace(/</g, '\u003c');
const eng = fs.readFileSync('engine.js', 'utf8');
h = h.replace('__MAP__', () => map).replace('__ENGINE__', () => eng);
fs.writeFileSync(path.join(__dirname, '..', 'index.html'), h); console.log('bytes', h.length);
