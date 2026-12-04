// Builds the games under games/ into one self-contained page each: <folder>/index.html.
//   node shared/build-game.js            all games whose folder is under games/
//   node shared/build-game.js durak go   just these
// A game folder holds src/engine.js, src/bot.js, src/ui.js (defines GAME), optional src/data.js and src/style.css.
// The page = shared/shell/page.html + shared/core.js + shared/cards.js + shared/board.js + shared/cardui.js + shared/diceui.js
//            + shared/boardui.js + shared/drag.js + engine + bot + ui
//            + shared/shell/shell.js, with PeerJS, shared/net.js and shared/ui.js inlined by shared/build-net.js.
'use strict';
const fs = require('fs'), path = require('path');
const { games, ROOT } = require('./games.js');
const { inlineNet } = require('./build-net.js');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const opt = p => fs.existsSync(path.join(ROOT, p)) ? read(p) : '';
const shellGames = () => games.filter(g => g.folder.startsWith('games/'));

function build(g) {
  const dir = g.folder, src = dir + '/src/';
  let h = read('shared/shell/page.html');
  // split/join: no special meaning for '$' in the inserted code; small values first, code last
  const put = (k, v) => { if (!h.includes(k)) throw new Error('page.html has no ' + k); h = h.split(k).join(v); };
  put('__TITLE__', g.title); put('__BLURB__', g.blurb); put('__PLAYERS__', g.players);
  put('__GAME_CSS__', opt(src + 'style.css'));
  put('__CORE__', read('shared/core.js')); put('__CARDS__', read('shared/cards.js') + '\n' + read('shared/board.js'));
  put('__ENGINE__', opt(src + 'data.js') + '\n' + read(src + 'engine.js'));   // optional src/data.js (static game data) first
  put('__BOT__', read(src + 'bot.js'));
  put('__CARDUI__', read('shared/cardui.js') + '\n' + read('shared/diceui.js') + '\n' + read('shared/boardui.js') + '\n' + read('shared/drag.js')); put('__GAME_UI__', read(src + 'ui.js')); put('__SHELL__', read('shared/shell/shell.js'));
  h = inlineNet(h, g.id);
  fs.writeFileSync(path.join(ROOT, dir, 'index.html'), h);
  return h.length;
}
module.exports = { build, shellGames };
if (require.main === module) {
  const want = process.argv.slice(2);
  for (const g of shellGames()) if (!want.length || want.includes(g.id)) console.log(g.id, 'bytes', build(g));
}
