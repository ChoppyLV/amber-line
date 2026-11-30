// Baltic Tycoon page (uses shared/shell, shared/boardui with pan/zoom, shared/diceui). A square board of 40
// squares: colour band, owner stripe and houses on every property; click any square for its property card (docked
// sheet). Actions in the side panel; your portfolio grouped by colour at the bottom.
const TD = Engine.D, TSQ = TD.SQUARES, CORNER = 120, CELL = 80, BSZ = 2 * CORNER + 9 * CELL;
const ICON = { go: '➜', jail: '⛓', park: '🅿', gojail: '👮', tax: '💰', harbour: '⚓', utility: '⚡', card: '?' };
let seenDice = '';
function sqRect(i) {
  const side = Math.floor(i / 10), k = i % 10;
  if (k === 0) return [[BSZ - CORNER, BSZ - CORNER], [0, BSZ - CORNER], [0, 0], [BSZ - CORNER, 0]][side].concat([CORNER, CORNER, 'c']);
  if (side === 0) return [BSZ - CORNER - k * CELL, BSZ - CORNER, CELL, CORNER, 'b'];
  if (side === 1) return [0, BSZ - CORNER - k * CELL, CORNER, CELL, 'l'];
  if (side === 2) return [CORNER + (k - 1) * CELL, 0, CELL, CORNER, 't'];
  return [BSZ - CORNER, CORNER + (k - 1) * CELL, CORNER, CELL, 'r'];
}
const pcol = pi => pcolor(V.players[pi].id);
function nameLines(n, max) {
  const w = TD.short(n).split(' '), out = []; let cur = '';
  w.forEach(x => { if ((cur + ' ' + x).trim().length > max) { if (cur) out.push(cur); cur = x; } else cur = (cur + ' ' + x).trim(); });
  if (cur) out.push(cur); return out.slice(0, 3);
}
function squareSvg(i) {
  const [x, y, w, h, side] = sqRect(i), s = TSQ[i], pr = V.props[i];
  let o = `<g data-sq="${i}" class="tsq"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${pr && pr.mortgaged ? '#d9d2c3' : '#f4ecd8'}" stroke="#5a4a32" stroke-width="1.5"/>`;
  // colour band towards the centre
  if (s.kind === 'street') {
    const band = 24, col = TD.GROUPS[s.group].colour;
    const [bx, by, bw, bh] = side === 'b' ? [x, y, w, band] : side === 't' ? [x, y + h - band, w, band] : side === 'l' ? [x + w - band, y, band, h] : [x, y, band, h];
    o += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="${col}" stroke="#5a4a32" stroke-width="1"/>`;
    const n = pr ? pr.houses || 0 : 0;
    if (n === 5) o += `<rect x="${bx + bw / 2 - 14}" y="${by + bh / 2 - 7}" width="28" height="14" rx="3" fill="#c0281e" stroke="#fff" stroke-width="1.5"/>`;
    else for (let k = 0; k < n; k++) { const vert = side === 'l' || side === 'r'; o += `<rect x="${vert ? bx + 6 : bx + 5 + k * 18}" y="${vert ? by + 5 + k * 18 : by + 6}" width="12" height="12" rx="2" fill="#2e9e4f" stroke="#fff" stroke-width="1.5"/>`; }
  }
  // text
  const cx = x + w / 2, isCorner = side === 'c';
  const lines = nameLines(s.name, isCorner ? 12 : side === 'l' || side === 'r' ? 13 : 9);
  const ty = isCorner ? y + 46 : side === 'b' ? y + 42 : side === 't' ? y + 16 : y + 22;
  const tx = side === 'l' ? x + (w - 24) / 2 : side === 'r' ? x + 24 + (w - 24) / 2 : cx;
  o += lines.map((l, k) => `<text x="${tx}" y="${ty + k * 13}" text-anchor="middle" font-size="11" font-weight="600" fill="#2a2014">${esc(l)}</text>`).join('');
  if (ICON[s.kind]) o += `<text x="${tx}" y="${ty + lines.length * 13 + (isCorner ? 26 : 16)}" text-anchor="middle" font-size="${isCorner ? 30 : 18}">${ICON[s.kind]}</text>`;
  if (s.price) o += `<text x="${tx}" y="${side === 't' ? y + h - 30 : side === 'b' ? y + h - 8 : y + h - 8}" text-anchor="middle" font-size="11" fill="#5a4a32">${pr && pr.owner !== null ? '' : s.price}</text>`;
  if (s.kind === 'tax') o += `<text x="${tx}" y="${y + h - 10}" text-anchor="middle" font-size="11" fill="#5a4a32">pay ${s.amount}</text>`;
  // owner stripe on the outer edge
  if (pr && pr.owner !== null) {
    const c = pcol(pr.owner), t = 9;
    const [ox, oy, ow, oh] = side === 'b' ? [x, y + h - t, w, t] : side === 't' ? [x, y, w, t] : side === 'l' ? [x, y, t, h] : [x + w - t, y, t, h];
    o += `<rect x="${ox}" y="${oy}" width="${ow}" height="${oh}" fill="${c}" stroke="#0006" stroke-width="1"/>`;
    if (pr.mortgaged) o += `<text x="${tx}" y="${y + h / 2 + 6}" text-anchor="middle" font-size="18" fill="#a33" opacity=".8">M</text>`;
  }
  return o + '</g>';
}
function tokensSvg() {
  const at = {};
  return V.players.map((p, pi) => {
    if (p.bankrupt) return '';
    const [x, y, w, h] = sqRect(p.pos), k = (at[p.pos] = (at[p.pos] || 0) + 1) - 1;
    const cx = x + w / 2 + ((k % 3) - 1) * 20, cy = y + h / 2 + (Math.floor(k / 3) ? 18 : 2) + (p.inJail ? -16 : 0);
    return `<g class="ttok" pointer-events="none"><circle cx="${cx}" cy="${cy + 2}" r="11" fill="#0006"/><circle cx="${cx}" cy="${cy}" r="11" fill="${pcol(pi)}" stroke="#fff" stroke-width="3"/>${V.turn === pi && V.phase === 'play' ? `<circle cx="${cx}" cy="${cy}" r="16" fill="none" stroke="${pcol(pi)}" stroke-width="2" class="tturn"/>` : ''}</g>`;
  }).join('');
}
function centreSvg(fresh) {
  const c = BSZ / 2;
  let o = `<text x="${c}" y="${c - 150}" text-anchor="middle" font-size="44" font-weight="800" fill="#7a2b2b" font-family="Georgia,serif" opacity=".9">Baltic Tycoon</text>`;
  o += `<text x="${c}" y="${c - 118}" text-anchor="middle" font-size="15" fill="#5a4a32">Round ${V.round}${V.options.rounds ? ` of ${V.options.rounds}` : ''} · bank ${V.bank.toLocaleString('en')}${V.pot ? ` · parking pot ${V.pot}` : ''}</text>`;
  // the legend
  o += `<g font-size="14" fill="#3a2e1e"><text x="${c}" y="${c + 205}" text-anchor="middle">▮ owner stripe in the player's colour · M = mortgaged · click a square for its card</text>`
    + `<rect x="${c - 230}" y="${c + 221}" width="13" height="13" rx="2" fill="#2e9e4f"/><text x="${c - 212}" y="${c + 233}">house</text><rect x="${c - 160}" y="${c + 221}" width="22" height="13" rx="2" fill="#c0281e"/><text x="${c - 133}" y="${c + 233}">hotel</text>`
    + `<text x="${c - 80}" y="${c + 233}">⚓ 25 / 50 / 100 / 200 · ⚡ 4× / 10× dice</text></g>`;
  if (V.dice[0]) o += `<foreignObject x="${c - 120}" y="${c - 95}" width="240" height="110"><div xmlns="http://www.w3.org/1999/xhtml" class="tdice">${DiceUI.die(V.dice[0], { size: 56, roll: fresh })}${DiceUI.die(V.dice[1], { size: 56, roll: fresh })}<span>${esc(V.players[V.turn].name)}</span></div></foreignObject>`;
  if (V.card) o += `<foreignObject x="${c - 190}" y="${c + 40}" width="380" height="120"><div xmlns="http://www.w3.org/1999/xhtml" class="tcard ${V.card.deck}"><b>${V.card.deck === 'fortune' ? 'Fortune' : 'Town Hall'}</b> · ${esc(V.players[V.card.pi].name)}<br>${esc(V.card.text)}</div></foreignObject>`;
  return o;
}
function propCard(sq) {
  const s = TSQ[sq], pr = V.props[sq];
  if (!s.price) return `<h3>${esc(s.name)}</h3><p>${s.kind === 'tax' ? `Pay ${s.amount} to the bank.` : s.kind === 'card' ? `Draw a ${esc(s.name)} card.` : s.kind === 'gojail' ? 'Go straight to jail.' : s.kind === 'jail' ? 'Just visiting — or in jail.' : s.kind === 'go' ? 'Collect 200 every time you pass.' : 'Nothing happens here.'}</p>`;
  const own = pr.owner !== null ? `<p>Owner: <b style="color:${pcol(pr.owner)}">${esc(V.players[pr.owner].name)}</b>${pr.mortgaged ? ' · <b>mortgaged</b>' : ''}</p>` : '<p>Unowned</p>';
  let table = '';
  if (s.kind === 'street') {
    const g = TD.GROUPS[s.group];
    table = `<div class="tband" style="background:${g.colour}">${esc(s.name)}<small>${esc(g.name)}</small></div><table class="trent">
      <tr><td>Rent</td><td>${s.rent[0]}</td></tr><tr><td>With the full colour group</td><td>${s.rent[0] * 2}</td></tr>
      ${[1, 2, 3, 4].map(n => `<tr class="${pr.houses === n ? 'on' : ''}"><td>With ${n} house${n > 1 ? 's' : ''}</td><td>${s.rent[n]}</td></tr>`).join('')}
      <tr class="${pr.houses === 5 ? 'on' : ''}"><td>With a hotel</td><td>${s.rent[5]}</td></tr></table>
      <p class="note" style="margin:0">Price ${s.price} · house ${g.house} · mortgage ${s.price / 2}</p>`;
  } else if (s.kind === 'harbour') table = `<div class="tband" style="background:#334">⚓ ${esc(s.name)}</div><table class="trent">${[1, 2, 3, 4].map(n => `<tr><td>${n} harbour${n > 1 ? 's' : ''} owned</td><td>${TD.HARBOUR_RENT[n]}</td></tr>`).join('')}</table><p class="note" style="margin:0">Price ${s.price} · mortgage ${s.price / 2}</p>`;
  else table = `<div class="tband" style="background:#556">⚡ ${esc(s.name)}</div><table class="trent"><tr><td>One utility owned</td><td>4 × dice</td></tr><tr><td>Both utilities owned</td><td>10 × dice</td></tr></table><p class="note" style="margin:0">Price ${s.price} · mortgage ${s.price / 2}</p>`;
  return table + own;
}
function showProp(sq) { openModal('prop', `<div class="tprop">${propCard(sq)}</div><div class="row" style="margin-top:10px"><button onclick="closeModal()">Close</button></div>`); }
const GAME = {
  sandboxBots: 3,
  botMs: 700,
  sheets: ['prop'],
  rules: `<p><b>Goal:</b> be the richest when the round limit is reached — or the last player who isn't bankrupt.</p>
  <p><b>Your turn:</b> roll two dice and move. Passing <b>Start</b> pays 200. On an unowned street, harbour or utility you may <b>buy</b> it. On someone else's you pay <b>rent</b>: streets as on their card (double when one player owns the whole colour group), harbours 25 / 50 / 100 / 200 for 1–4 owned, utilities 4 × the dice (10 × with both). Taxes go to the bank. Fortune and Town Hall squares draw a card.</p>
  <p><b>Doubles:</b> roll again. A third double in a row sends you to jail.</p>
  <p><b>Jail:</b> via the Go-to-jail square, a card or three doubles. To get out pay 50, use a get-out card, or roll doubles (three tries, then you pay 50 and move).</p>
  <p><b>Bankrupt:</b> if you can't pay, your cash goes to whoever you owe and your property back to the bank — you're out.</p>
  <p>Click any square to see its card.</p>`,
  resultCols: [['Place', r => r.place], ['Net worth', r => r.score], ['', r => esc(r.detail || '')]],
  playerScore: p => p.bankrupt ? '✗' : p.cash,
  playerStats(p) {
    const max = Math.max(1, ...V.players.map(q => q.worth)), pi = V.players.indexOf(p);
    return `<div class="tworth" title="net worth ${p.worth}"><i style="width:${(p.worth / max) * 100}%;background:${pcol(pi)}"></i></div><span class="badge">worth ${p.worth}</span>${p.inJail ? '<span class="badge off">in jail</span>' : ''}${p.jailCards ? `<span class="badge">🗝 ×${p.jailCards}</span>` : ''}${p.bankrupt ? '<span class="badge off">bankrupt</span>' : ''}`;
  },
  banner(V) {
    if (V.phase !== 'play') return { text: '' };
    const me = V.players[V.turn];
    if (isMine()) {
      if (V.step === 'buy') return { text: `Buy ${TSQ[V.buySq].name} for ${TSQ[V.buySq].price}?`, mine: true };
      if (V.step === 'roll') return { text: me.inJail ? 'You are in jail: pay 50, use a card or try for doubles' : V.doubles ? 'Doubles — roll again!' : 'Your turn: roll the dice', mine: true };
      return { text: 'End your turn when you are ready', mine: true };
    }
    return { text: `${me.name} is playing…` };
  },
  table(V, el) {
    const B = BoardUI.mount(el, { x: -20, y: -20, w: BSZ + 40, h: BSZ + 40 }, 'tycoon');
    const key = V.seq + ':' + V.dice.join(''), fresh = key !== seenDice; seenDice = key;
    B.layer.innerHTML = `<rect x="0" y="0" width="${BSZ}" height="${BSZ}" fill="#cfe3c8" stroke="#5a4a32" stroke-width="4"/>` + TSQ.map((s, i) => squareSvg(i)).join('') + centreSvg(fresh) + tokensSvg();
    BoardUI.onClick(B.layer, '[data-sq]', e => showProp(+e.dataset.sq));
    B.legend('');   // the legend is drawn in the middle of the board (centreSvg), where it never covers a square
    B.info('');
  },
  hand(V, el) {
    const mi = V.players.findIndex(p => p.id === V.me); if (mi < 0) { el.innerHTML = ''; return; }
    const mine = Engine.ownedBy(V, mi);
    const groups = {};
    mine.forEach(sq => { const s = TSQ[sq], k = s.group || s.kind; (groups[k] = groups[k] || []).push(sq); });
    const chip = sq => { const s = TSQ[sq], pr = V.props[sq], col = s.group ? TD.GROUPS[s.group].colour : '#445'; return `<span class="tchip ${pr.mortgaged ? 'mort' : ''}" data-chip="${sq}" style="border-color:${col}"><i style="background:${col}"></i>${esc(TD.short(s.name))}${pr.houses ? ` ${pr.houses === 5 ? '🏨' : '⌂'.repeat(pr.houses)}` : ''}</span>`; };
    el.innerHTML = `<div class="tport"><h4>Your cash: ${V.players[mi].cash} · net worth ${V.players[mi].worth}</h4><div class="tgroups">${Object.values(groups).map(sqs => `<div class="tgrp">${sqs.map(chip).join('')}</div>`).join('') || '<span class="note" style="margin:0">No property yet.</span>'}</div></div>`;
    el.querySelectorAll('[data-chip]').forEach(e => e.onclick = () => showProp(+e.dataset.chip));
  },
  actions(V, el) {
    if (!isMine()) { el.innerHTML = `<div class="note" style="margin:0">${esc($('banner').textContent)}</div>`; return; }
    const me = V.players[V.turn];
    let h = '';
    if (V.step === 'roll') {
      h += `<button class="primary" id="tRoll">🎲 ${me.inJail ? `Roll for doubles (try ${me.jailTries + 1} of 3)` : 'Roll'}</button>`;
      if (me.inJail) h += `<button id="tPay" ${me.cash >= Engine.JAIL_FEE ? '' : 'disabled'}>Pay ${Engine.JAIL_FEE} and leave</button>${me.jailCards ? '<button id="tCard">Use a get-out-of-jail card</button>' : ''}`;
    } else if (V.step === 'buy') {
      const s = TSQ[V.buySq];
      h += `<div class="tbuy">${propCard(V.buySq)}</div><div class="row2"><button class="primary" id="tBuy" ${me.cash >= s.price ? '' : 'disabled'}>Buy for ${s.price}</button><button id="tDecline">Leave it</button></div>`;
    } else h += '<button class="primary" id="tEnd">End turn</button>';
    el.innerHTML = h;
    const on = (id, a) => { if ($(id)) $(id).onclick = () => send(a); };
    on('tRoll', { type: 'roll' }); on('tPay', { type: 'payJail' }); on('tCard', { type: 'useCard' }); on('tBuy', { type: 'buy' }); on('tDecline', { type: 'decline' }); on('tEnd', { type: 'end' });
  },
};
