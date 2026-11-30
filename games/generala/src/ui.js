// Generala / Yacht page (uses shared/shell, shared/diceui). Dice + the shared score sheet on the table:
// click the dice you want to REROLL (they drop and fade), Reroll in the side panel, click a box in your column
// (it shows "+N", what the dice would score there) to score it.
let reroll = [false, false, false, false, false], seenRoll = '';
const NONE = () => [false, false, false, false, false];
const turnP = () => V.players.find(p => p.id === V.turn);
const preview = (p, cat) => Engine.scoreFor(V, p.sheet, cat, V.dice, V.rolls === 1);
const classic = () => V.options.sheet === 'classic' || !['generala', 'yacht'].includes(V.options.sheet);
function scoreBox(cat) {
  const c = V.cats.find(x => x.id === cat), pts = preview(turnP(), cat);
  reroll = NONE();
  send({ type: 'score', cat });
  if (!pts) toast(`${c.name} scratched (0)`);
}
const GAME = {
  sandboxBots: 2,
  botMs: 900,
  get rules() {
    return `<p><b>Goal:</b> the highest total when every box of every score sheet is filled.</p>
  <p><b>Your turn:</b> roll all five dice. Then up to two more times, click the dice you want to <b>reroll</b> (they drop and fade) and press Reroll — the others stay. After your last roll — or earlier — click an empty box in your column: it shows what your dice would score there (+N). If nothing fits, score 0 in a box ("scratch").</p>
  <p><b>Classic sheet</b> (default): Ones–Sixes = sum of that face; <b>bonus +35</b> when Ones–Sixes add up to 63 or more (the bonus row shows how much is still missing). Three of a kind and Four of a kind = sum of all dice; Full house (three + two) 25; Small straight (four in a row) 30; Large straight (five in a row) 40; Five of a kind 50 — and every further five of a kind adds a <b>100 bonus</b> if that box holds 50; once the Five of a kind box is filled, a five of a kind also counts as a full house or straight (score it in any box you like). Chance = sum of all dice.</p>
  <p><b>Generala sheet</b> (lobby option): Ones–Sixes; Straight (1-2-3-4-5 or 2-3-4-5-6) 20; Full house 30; Four of a kind 40; Generala (five of a kind) 50; Double Generala (a second five of a kind once the Generala box holds 50) 100. Straight, full house and four of a kind made on the <b>first roll</b> ("served") score 5 more. Option: a served Generala wins the game at once.</p>
  <p><b>Yacht sheet</b> (lobby option): Ones–Sixes; Full house = sum of the dice; Four of a kind = sum of the four; Little straight 1-5 = 30; Big straight 2-6 = 30; Choice = sum of the dice; Yacht (five of a kind) = 50.</p>`;
  },
  resultCols: [['Place', r => r.place], ['Points', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.total,
  playerStats(p) { return V.phase === 'play' && p.id === V.turn ? '<span class="badge hl">rolling</span>' : `${Object.keys(p.sheet).length}/${V.cats.length} boxes`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: !V.rolls ? 'Your turn: roll the dice' : V.rolls < V.rollsMax ? `Click dice to reroll (${V.rollsMax - V.rolls} reroll${V.rollsMax - V.rolls === 1 ? '' : 's'} left) — or score a box` : 'Score your dice: click a box in your column', mine: true };
    return { text: `${pname(V.turn)} is rolling (${V.rolls}/${V.rollsMax})…` };
  },
  table(V, el) {
    if (!isMine() || !V.rolls || V.rolls >= V.rollsMax) reroll = NONE();
    const key = V.turn + ':' + V.rolls + ':' + V.dice.join(''), fresh = key !== seenRoll; seenRoll = key;
    const canPick = isMine() && V.rolls > 0 && V.rolls < V.rollsMax;
    const dice = V.rolls ? DiceUI.row(V.dice, (v, k) => ({ size: 56, roll: fresh && !(V.held[k] && V.rolls > 1), cls: (canPick && reroll[k] ? 'reroll ' : '') + (canPick ? 'click' : ''), data: { k } }))
      : `<span class="gnwait">${esc(pname(V.turn))} has not rolled yet</span>`;
    const mineTurn = isMine() && V.rolls > 0;
    const cur = p => p.id === V.turn ? ' cur' : '';
    const cell = (p, c) => {
      const v = p.sheet[c.id];
      if (v !== undefined) return `<td class="${v === 0 ? 'zero' : ''}${cur(p)}">${v === 0 ? '–' : v}${c.id === 'five' && p.extra ? `<small class="gnx"> +${p.extra * Engine.EXTRA_FIVE}</small>` : ''}</td>`;
      if (p.id === V.turn && V.rolls) { const s = preview(p, c.id); return `<td class="pv${cur(p)} ${mineTurn ? 'pick' : ''} ${s ? '' : 'zero'}" ${mineTurn ? `data-cat="${c.id}"` : ''} title="${mineTurn ? (s ? 'Score ' + s : 'Scratch (0)') : ''}">+${s}</td>`; }
      return `<td class="${cur(p).trim()}"></td>`;
    };
    // the upper-section bonus: "(-x)" while x points are still missing for 63, then "+35"
    const bonusCell = p => {
      const u = p.upper, done = [1, 2, 3, 4, 5, 6].every(n => p.sheet['n' + n] !== undefined);
      return `<td class="gnbonus${cur(p)}">${u >= Engine.UPPER_NEED ? `+${Engine.UPPER_BONUS}` : done ? '0' : `(-${Engine.UPPER_NEED - u})`}</td>`;
    };
    const row = (c, extra) => `<tr class="${extra || ''}"><th title="${esc(c.help)}">${esc(c.name)}<small>${esc(c.help)}</small></th>${V.players.map(p => cell(p, c)).join('')}</tr>`;
    const upper = V.cats.slice(0, 6), lower = V.cats.slice(6);
    const body = upper.map(c => row(c)).join('')
      + (classic() ? `<tr class="gnbrow"><th>Bonus<small>${Engine.UPPER_BONUS} points if ${Engine.UPPER_NEED}+ in upper section</small></th>${V.players.map(bonusCell).join('')}</tr>` : '')
      + `<tr class="gngap"><td colspan="${V.players.length + 1}"></td></tr>`
      + lower.map(c => row(c)).join('');
    const sheet = `<table class="gnsheet"><thead><tr><th></th>${V.players.map(p => `<th class="${cur(p).trim()}" style="color:${pcolor(p.id)}">${p.bot ? '🤖 ' : ''}${esc(p.name)}${p.id === V.me ? ' (you)' : ''}</th>`).join('')}</tr></thead>
      <tbody>${body}<tr class="tot"><th>Total</th>${V.players.map(p => `<td class="${cur(p).trim()}">${p.total}</td>`).join('')}</tr></tbody></table>`;
    el.innerHTML = `<div class="gndice">${dice}<div class="gnrolls">${V.rolls ? `roll ${V.rolls} of ${V.rollsMax}${V.rolls === 1 && V.options.sheet === 'generala' ? ' · served!' : ''}` : ''}</div></div>${sheet}`;
    if (canPick) el.querySelectorAll('.gndice [data-k]').forEach(e => e.onclick = () => { reroll[+e.dataset.k] = !reroll[+e.dataset.k]; render(); });
    el.querySelectorAll('[data-cat]').forEach(e => e.onclick = () => scoreBox(e.dataset.cat));
  },
  hand(V, el) {
    const me = V.players.find(p => p.id === V.me), name = { classic: 'Classic', generala: 'Generala', yacht: 'Yacht' }[V.options.sheet] || 'Classic';
    el.innerHTML = me ? `<div class="note" style="margin:0">Your total: <b>${me.total}</b> · ${V.cats.length - Object.keys(me.sheet).length} boxes to fill · ${name} sheet${V.options.served === 'wins' && V.options.sheet === 'generala' ? ' · served Generala wins' : ''}</div>` : '';
  },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    const left = V.rollsMax - V.rolls, n = reroll.filter(Boolean).length;
    el.innerHTML = (!V.rolls ? `<button class="primary" id="gnRoll">🎲 Roll the dice</button>`
      : left ? `<button class="primary" id="gnRoll" ${n ? '' : 'disabled'}>🎲 ${n ? `Reroll ${n} ${n === 1 ? 'die' : 'dice'}` : 'Select dice to reroll'} (${left} left)</button>${n ? '<button id="gnClear">Clear selection</button>' : '<button id="gnAll">Select all five</button>'}` : '')
      + (V.rolls ? `<div class="note" style="margin:0">${left ? 'Click the dice you want to reroll. ' : ''}Click a box in your column to score it.</div>` : '');
    if ($('gnRoll')) $('gnRoll').onclick = () => { const hold = V.rolls ? reroll.map(r => !r) : []; reroll = NONE(); send({ type: 'roll', hold }); };
    if ($('gnClear')) $('gnClear').onclick = () => { reroll = NONE(); render(); };
    if ($('gnAll')) $('gnAll').onclick = () => { reroll = [true, true, true, true, true]; render(); };
  },
};
