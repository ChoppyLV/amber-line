// Game shell (browser) for the games under games/: everything that isn't the game itself.
// Lobby (bots, options), players panel, banner, log, results, rules, sounds, the bot driver, ?sandbox.
// The game's src/ui.js defines GAME = {
//   table(V, el)   main area (cards on the table / the board)      hand(V, el)    bottom: my private cards/info
//   actions(V, el) side panel buttons                               banner(V) → { text, mine }
//   playerStats(p, V) → html (optional)   rules: html              sandboxBots: n
//   resultCols: [[title, r => value]] (optional)   resultsNote(V) → html (optional)   sheets: [modal kinds docked as side sheets]
// }
// The engine provides: OPTIONS (schema), MIN_PLAYERS, MAX_PLAYERS, newGame, addPlayer, start, act, view, actors(g), rematch.
// View fields the shell uses: phase, me, players [{id,name,bot,online}], actors [ids who must act], log, results, winner, options, seq.
let modalKind = null;
const SHEETS = GAME.sheets || [];
function openModal(kind, html) { modalKind = kind; $('modalBox').innerHTML = html; $('modal').classList.toggle('sheet', SHEETS.includes(kind)); $('modal').classList.remove('hidden'); }
function closeModal() { modalKind = null; $('modal').classList.add('hidden'); }
$('modal').addEventListener('click', e => { if (e.target.id === 'modal' && ['rules', 'results'].includes(modalKind)) closeModal(); });
const meP = () => V && V.players.find(p => p.id === V.me);
const isMine = () => !!(V && V.actors && V.actors.includes(V.me));
// bot difficulty (games whose engine has BOT_LEVELS): "Bot Ada (≈600)"
const LEVELS = Engine.BOT_LEVELS || null;
const levelOf = p => LEVELS && p && p.bot && LEVELS.find(l => l.id === p.level);
const botTag = p => { const l = levelOf(p); return l ? ` <span class="lvl" title="${esc(l.label)} bot">(≈${l.elo})</span>` : ''; };
const pname = id => { const p = V && V.players.find(q => q.id === id); return p ? p.name : '?'; };
const PCOLORS = ['#d8413a', '#2d6ad3', '#f1ece0', '#e08a1a', '#3aa55a', '#9a4fd0', '#22b5b5', '#d64fa0'];
const pcolor = id => PCOLORS[Math.max(0, V.players.findIndex(p => p.id === id)) % PCOLORS.length];

let lastSeq = -1;
function render() {
  if (!V) return;
  if (V.phase === 'lobby') { if (modalKind) closeModal(); lastSeq = -1; renderLobby(); return; }
  if ($('game').classList.contains('hidden')) show('game');
  $('roomCode').textContent = NET.code && NET.code !== 'TEST' ? 'Room ' + NET.code : '';
  const b = $('banner'), bn = (GAME.banner && GAME.banner(V)) || { text: '' };
  b.classList.toggle('mine', !!bn.mine && V.phase !== 'over');
  b.textContent = V.phase === 'over' ? 'Game over — ' + (V.resultText || (V.winner ? (V.winner === V.me ? 'you win!' : pname(V.winner) + ' wins!') : 'see the results')) : bn.text;
  $('players').innerHTML = V.players.map(p => `<div class="pl ${V.actors.includes(p.id) && V.phase !== 'over' ? 'turn' : ''}"><div class="bar" style="background:${pcolor(p.id)}"></div>
    <div class="nm">${p.bot ? '🤖 ' : ''}${esc(p.name)}${botTag(p)}${p.id === V.me ? '<span class="badge">you</span>' : ''}${!p.online ? '<span class="badge off">offline</span>' : ''}</div>
    <div class="sc">${GAME.playerScore ? GAME.playerScore(p, V) : ''}</div><div class="st">${GAME.playerStats ? GAME.playerStats(p, V) : ''}</div></div>`).join('');
  netSafe('table', () => GAME.table(V, $('table')));
  netSafe('hand', () => GAME.hand(V, $('hand')));
  netSafe('actions', () => { if (V.phase === 'over') $('actions').innerHTML = '<div class="note" style="margin:0">The game is over.</div>'; else GAME.actions(V, $('actions')); });
  const lg = $('log'); lg.innerHTML = V.log.map(l => `<div>${esc(l)}</div>`).join(''); lg.scrollTop = lg.scrollHeight;
  $('btnAgain').classList.toggle('hidden', !(V.phase === 'over' && NET.role === 'host'));
  if (V.phase === 'over') showResults();
  playCues();
  lastSeq = V.seq;
}

function showResults() {
  if (modalKind === 'results' || modalKind === 'resultsClosed') return;
  const R = V.results || [], cols = GAME.resultCols || [['Points', r => r.score]];
  const head = V.resultText || (V.winner ? (V.winner === V.me ? 'You win!' : esc(pname(V.winner)) + ' wins!') : 'Game over');
  openModal('results', `<h2>🏆 ${head}</h2>
    <table class="res"><tr><th>Player</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr>
    ${R.map(r => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${pcolor(r.id)};margin-right:6px"></span>${esc(r.name)}</td>${cols.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('')}</table>
    ${GAME.resultsNote ? GAME.resultsNote(V) : ''}
    ${netRecordHTML()}
    <div class="row" style="margin-top:16px"><button id="rClose" style="flex:1">Look at the table</button>${NET.role === 'host' ? '<button class="primary" id="rAgain" style="flex:1">Play again</button>' : '<button id="rMenu" style="flex:1">Back to menu</button>'}</div>`);
  $('rClose').onclick = () => { closeModal(); modalKind = 'resultsClosed'; };
  netWireRecord();
  if ($('rMenu')) $('rMenu').onclick = () => location.reload();
  if ($('rAgain')) $('rAgain').onclick = hostRematch;
}
function hostRematch() { try { Engine.rematch(G); closeModal(); hostBroadcast(); } catch (e) { toast(e.message); } }
$('btnAgain').onclick = hostRematch;

// the level for the next bot: the lobby choice (remembered), else the game's default
function botLevelPick() { const v = store.get(NET_CFG.storage + '-botlevel'); return LEVELS && LEVELS.some(l => l.id === v) ? v : Engine.BOT_DEFAULT; }
function renderLobby() {
  show('lobby');
  $('lobbyCode').textContent = NET.code || '····';
  const host = NET.role === 'host', n = V.players.length, min = Engine.MIN_PLAYERS, max = Engine.MAX_PLAYERS;
  $('lobbyPlayers').innerHTML = V.players.map((p, i) => `<li><span style="width:12px;height:12px;border-radius:50%;background:${pcolor(p.id)}"></span>${p.bot ? '🤖 ' : ''}${esc(p.name)}${botTag(p)}${p.id === V.me ? '<span class="badge">you</span>' : ''}${i === 0 ? '<span class="badge">host</span>' : ''}</li>`).join('');
  $('btnStart').classList.toggle('hidden', !host);
  $('btnStart').disabled = n < min;
  $('lobbyNote').textContent = host ? (n < min ? `Waiting for players… (${n}/${min} needed; or add bots)` : `${n} players ready (${min}–${max}). Start when everyone is in.`) : 'Waiting for the host to start the game…';
  $('btnCopy').classList.toggle('hidden', !/^https?:/.test(location.protocol));
  const nb = V.players.filter(p => p.bot).length;
  const lvlSel = LEVELS ? `<select id="lBotLevel" title="Bot strength">${LEVELS.map(l => `<option value="${l.id}" ${l.id === botLevelPick() ? 'selected' : ''}>${esc(l.label)} (≈${l.elo})</option>`).join('')}</select>` : '';
  let h = host ? `<div class="sep">bots</div>${lvlSel}<div class="btns2"><button id="lAddBot" ${n >= max ? 'disabled' : ''}>🤖 Add a bot</button><button id="lRemBot" ${nb ? '' : 'disabled'}>Remove a bot</button></div>` : '';
  (Engine.OPTIONS || []).forEach(o => {
    const cur = V.options[o.key];
    if (host) h += `<div class="sep">${esc(o.label)}</div><div class="opt2">${o.values.map(([v, l, d]) => `<button data-ok="${o.key}" data-ov="${esc(JSON.stringify(v))}" class="${cur === v ? 'on' : ''}">${esc(l)}${d ? `<small>${esc(d)}</small>` : ''}</button>`).join('')}</div>`;
    else { const c = o.values.find(x => x[0] === cur); h += `<div class="note">${esc(o.label)}: <b>${esc(c ? c[1] : String(cur))}</b></div>`; }
  });
  $('lobbyOpts').innerHTML = h;
  if ($('lBotLevel')) $('lBotLevel').onchange = e => store.set(NET_CFG.storage + '-botlevel', e.target.value);
  if ($('lAddBot')) { $('lAddBot').onclick = () => send(LEVELS ? { type: 'addBot', level: botLevelPick() } : { type: 'addBot' }); $('lRemBot').onclick = () => send({ type: 'removeBot' }); }
  $('lobbyOpts').querySelectorAll('[data-ok]').forEach(b => b.onclick = () => send({ type: 'setOption', key: b.dataset.ok, value: JSON.parse(b.dataset.ov) }));
}

$('btnRules').onclick = () => openModal('rules', `<h2>How to play ${esc(document.title)}</h2><div style="margin-top:10px;line-height:1.55">${GAME.rules}</div>
  <button style="width:100%;margin-top:10px" onclick="closeModal()">Close</button>`);

// ---------------- sound: a ding when it becomes your move ----------------
let AC = null, soundOn = store.get(NET_CFG.storage + '-sound') !== 'off', prevMine = false;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (AC.state === 'suspended') AC.resume(); return AC; }
['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, () => audio(), { once: true, capture: true }));
function tone(freq, at, dur, vol, type) {
  const ac = AC; if (!ac || ac.state !== 'running' || !soundOn) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.05);
}
function playCues() { const mine = isMine() && V.phase !== 'over'; if (lastSeq >= 0 && mine && !prevMine) { tone(1318.5, 0, 0.6, 0.15); tone(2637, 0, 0.35, 0.04); } prevMine = mine; }
function soundBtn() { $('btnSound').textContent = soundOn ? '🔊' : '🔇'; }
$('btnSound').onclick = () => { soundOn = !soundOn; store.set(NET_CFG.storage + '-sound', soundOn ? 'on' : 'off'); soundBtn(); audio(); };
soundBtn();

// ---------------- bots: played in the host's page (lobby "Add a bot", ?sandbox) ----------------
const BOT_MS = GAME.botMs || 650;
setInterval(() => {
  if (NET.role !== 'host' || !G || G.phase === 'lobby' || G.phase === 'over') return;
  const pid = Engine.actors(G).find(id => { const p = G.players.find(q => q.id === id); return p && p.bot; });
  if (!pid) return;
  const a = Bot.next(G, pid); if (!a) return;
  try { Engine.act(G, pid, a); } catch (e) { console.warn('bot', pid, e.message, a); }
  hostBroadcast();
}, BOT_MS);

// ---------------- landing + ?sandbox ----------------
netInitLanding();
// landing: with bot levels, "play against bots" becomes one link per level
if (LEVELS) { const a = document.querySelector('#landing a[href="?sandbox"]'); if (a) a.outerHTML = 'play against a bot: ' + LEVELS.map(l => `<a href="?sandbox&level=${l.id}" style="color:var(--muted)">${esc(l.label)} ≈${l.elo}</a>`).join(' · '); }
if (/sandbox/.test(location.search)) {
  NET.role = 'host'; NET.code = 'TEST'; G = Engine.newGame();
  Engine.addPlayer(G, 'host', store.get(NET_CFG.storage + '-name') || 'Player', 'host');
  const qs = new URLSearchParams(location.search), lv = qs.get('level');   // ?sandbox&level=club, ?sandbox&bots=7
  const nb = Math.max(Engine.MIN_PLAYERS - 1, Math.min(Engine.MAX_PLAYERS - 1, +qs.get('bots') || GAME.sandboxBots || 1));
  for (let k = 0; k < nb; k++) Engine.act(G, 'host', LEVELS ? { type: 'addBot', level: LEVELS.some(l => l.id === lv) ? lv : Engine.BOT_DEFAULT } : { type: 'addBot' });
  Engine.start(G);
  hostBroadcast();
}
