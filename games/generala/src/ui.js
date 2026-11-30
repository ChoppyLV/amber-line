// Generala / Yacht page (uses shared/shell, shared/diceui). Dice + the shared score sheet on the table:
// click dice to keep them, Roll in the side panel, click a box in your column to score it.
let hold = [false, false, false, false, false], seenRoll = '';
const turnP = () => V.players.find(p => p.id === V.turn);
const preview = (p, cat) => Engine.scoreFor(V, p.sheet, cat, V.dice, V.rolls === 1);
function scoreBox(cat) {
  const c = V.cats.find(x => x.id === cat), pts = preview(turnP(), cat);
  send({ type: 'score', cat });
  hold = [false, false, false, false, false];
  if (!pts) toast(`${c.name} scratched (0)`);
}
const GAME = {
  sandboxBots: 2,
  botMs: 900,
  get rules() {
    return `<p><b>Goal:</b> the highest total when every box of every score sheet is filled.</p>
  <p><b>Your turn:</b> roll all five dice. Then up to two more times, re-roll any of them: click dice to <b>keep</b> them (they lift and glow), then Roll. After your last roll — or earlier — score the dice in one empty box of your column. If nothing fits, score 0 in a box ("scratch").</p>
  <p><b>Generala sheet</b> (default): Ones–Sixes = sum of that face; Straight (1-2-3-4-5 or 2-3-4-5-6) 20; Full house (three + two) 30; Four of a kind 40; Generala (five of a kind) 50; Double Generala (a second five of a kind once the Generala box holds 50) 100. Straight, full house and four of a kind made on the <b>first roll</b> ("served") score 5 more. Lobby option: a served Generala wins the game at once.</p>
  <p><b>Yacht sheet</b> (lobby option): Ones–Sixes; Full house = sum of the dice; Four of a kind = sum of the four; Little straight 1-5 = 30; Big straight 2-6 = 30; Choice = sum of the dice; Yacht (five of a kind) = 50.</p>`;
  },
  resultCols: [['Place', r => r.place], ['Points', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.total,
  playerStats(p) { return V.phase === 'play' && p.id === V.turn ? '<span class="badge hl">rolling</span>' : `${Object.keys(p.sheet).length}/${V.cats.length} boxes`; },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    if (isMine()) return { text: !V.rolls ? 'Your turn: roll the dice' : V.rolls < V.rollsMax ? `Click dice to keep, roll again (${V.rollsMax - V.rolls} left) — or score a box` : 'Score your dice: click a box in your column', mine: true };
    return { text: `${pname(V.turn)} is rolling (${V.rolls}/${V.rollsMax})…` };
  },
  table(V, el) {
    if (!isMine() || !V.rolls) hold = [false, false, false, false, false];   // keeps carry over between my own rolls only
    const key = V.turn + ':' + V.rolls + ':' + V.dice.join(''), fresh = key !== seenRoll; seenRoll = key;
    const canHold = isMine() && V.rolls > 0 && V.rolls < V.rollsMax;
    const shown = isMine() ? hold : V.held;
    const dice = V.rolls ? DiceUI.row(V.dice, (v, k) => ({ size: 56, roll: fresh && !(V.held[k] && V.rolls > 1), cls: (shown[k] && V.rolls ? 'held ' : '') + (canHold ? 'click' : ''), data: { k } }))
      : `<span class="gnwait">${esc(pname(V.turn))} has not rolled yet</span>`;
    const tp = turnP(), mineTurn = isMine() && V.rolls > 0;
    const cell = (p, c) => {
      const v = p.sheet[c.id];
      if (v !== undefined) return `<td class="${v === 0 ? 'zero' : ''}">${v === 0 ? '–' : v}</td>`;
      if (p.id === V.turn && V.rolls) { const s = preview(p, c.id); return `<td class="pv ${mineTurn ? 'pick' : ''} ${s ? '' : 'zero'}" ${mineTurn ? `data-cat="${c.id}"` : ''} title="${mineTurn ? (s ? 'Score ' + s : 'Scratch (0)') : ''}">${s}</td>`; }
      return '<td></td>';
    };
    const sheet = `<table class="gnsheet"><thead><tr><th></th>${V.players.map(p => `<th class="${p.id === V.turn ? 'cur' : ''}" style="border-bottom:3px solid ${pcolor(p.id)}">${p.bot ? '🤖 ' : ''}${esc(p.name)}${p.id === V.me ? ' (you)' : ''}</th>`).join('')}</tr></thead>
      <tbody>${V.cats.map((c, k) => `<tr class="${k === 6 ? 'gnsep' : ''}"><th title="${esc(c.help)}">${esc(c.name)}<small>${esc(c.help)}</small></th>${V.players.map(p => cell(p, c)).join('')}</tr>`).join('')}
      <tr class="tot"><th>Total</th>${V.players.map(p => `<td>${p.total}</td>`).join('')}</tr></tbody></table>`;
    el.innerHTML = `<div class="gndice">${dice}<div class="gnrolls">${V.rolls ? `roll ${V.rolls} of ${V.rollsMax}${V.rolls === 1 && V.options.sheet !== 'yacht' ? ' · served!' : ''}` : ''}</div></div>${sheet}`;
    if (canHold) el.querySelectorAll('.gndice [data-k]').forEach(e => e.onclick = () => { hold[+e.dataset.k] = !hold[+e.dataset.k]; render(); });
    el.querySelectorAll('[data-cat]').forEach(e => e.onclick = () => scoreBox(e.dataset.cat));
  },
  hand(V, el) {
    const me = V.players.find(p => p.id === V.me);
    el.innerHTML = me ? `<div class="note" style="margin:0">Your total: <b>${me.total}</b> · ${V.cats.length - Object.keys(me.sheet).length} boxes to fill${V.options.sheet === 'yacht' ? ' · Yacht sheet' : ' · Generala sheet'}${V.options.served === 'wins' && V.options.sheet !== 'yacht' ? ' · served Generala wins' : ''}</div>` : '';
  },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    const left = V.rollsMax - V.rolls, allKept = V.rolls && hold.every(Boolean);
    el.innerHTML = (left ? `<button class="primary" id="gnRoll" ${allKept ? 'disabled' : ''}>🎲 ${V.rolls ? `Roll ${hold.filter(h => !h).length} again (${left} left)` : 'Roll the dice'}</button>` : '')
      + (V.rolls ? `<div class="note" style="margin:0">${left ? 'Click dice to keep them. ' : ''}Click a box in your column to score it.</div>` : '');
    if ($('gnRoll')) $('gnRoll').onclick = () => { const h = V.rolls ? hold.slice() : []; send({ type: 'roll', hold: h }); };
  },
};
