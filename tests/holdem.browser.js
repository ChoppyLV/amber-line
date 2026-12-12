// Browser test for the Texas Hold'em table (games/holdem): typing a raise (valid, below the minimum, above the stack →
// all-in, Enter), quick sizes, fixed seats with 2/4/8 players (you bottom centre, the others clockwise in seat order,
// never moving), bets in front of the right seat, revealed cards at the right seat until the next deal, side pots, the
// automatic deal after the pause, and the phone layout (action bar fixed at the bottom, numeric keyboard, nothing off screen).
//   node tests/holdem.browser.js        (part of npm test; skipped with a note when no Chrome/Edge is installed)
//   SHOTS=dir                           (desktop + phone screenshots with 2, 6 and 8 players)
// The page is the built games/holdem/index.html opened as a file with ?sandbox&bots=N; the bots are switched off and the
// test plays their moves itself through the host's engine.
'use strict';
const path = require('path');
const K = require('./browserkit.js')('holdem.browser');
const { ROOT, check, sleep, launch, openPage, click, viewport, shot } = K;

async function table(port, n, phone) {
  const P = await openPage(port, 'file:///' + path.join(ROOT, 'games', 'holdem', 'index.html').replace(/\\/g, '/') + `?sandbox&bots=${n - 1}`);
  await viewport(P, !!phone);
  for (let k = 0; k < 100; k++) { if (await P.ev(`typeof G !== 'undefined' && !!G && G.phase === 'play'`).catch(() => false)) break; await sleep(100); }
  await P.ev(`Bot.next = () => null; PAUSE_MS.show = PAUSE_MS.fold = 1e9; hostBroadcast(); true`);   // the test moves for the bots and deals itself
  await sleep(150);
  return P;
}
const run = (P, body) => P.ev(`(() => { ${body}; hostBroadcast(); return true; })()`);
// play for the others until it is the host's turn (or the street changes when `street` is set)
const othersUntilMe = P => run(P, `for (let k = 0; k < 40; k++) { const a = Engine.actors(G)[0]; if (!a || a === 'host' || G.street === 'end') break; const v = Engine.view(G, a); Engine.act(G, a, v.you.toCall ? { type: 'call' } : { type: 'check' }); }`);
// everyone (host too) calls/checks until the pause between hands
const checkDown = P => run(P, `for (let k = 0; k < 200 && G.phase === 'play' && G.street !== 'end'; k++) { const a = Engine.actors(G)[0]; const v = Engine.view(G, a); Engine.act(G, a, v.you.toCall ? { type: 'call' } : { type: 'check' }); }`);
const seats = P => P.ev(`(() => { const t = document.querySelector('.hxt').getBoundingClientRect(); return { t: { x: t.left + t.width / 2, y: t.top + t.height / 2, w: t.width, h: t.height },
  s: Object.fromEntries([...document.querySelectorAll('.hxseat')].map(e => { const b = e.querySelector('.hxbox').getBoundingClientRect(); return [e.dataset.seat, { x: b.left + b.width / 2, y: b.top + b.height / 2, l: b.left, r: b.right }]; })),
  order: G.players.map(p => p.id) }; })()`);
async function typeAmount(P, text) {
  await P.ev(`(() => { const a = $('hAmt'); a.focus(); a.select(); return true; })()`);
  await P.cmd('Input.insertText', { text });
  await sleep(60);
}
const enter = async P => { await P.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await P.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sleep(150); };
const bar = P => P.ev(`({ btn: $('hRaise') && $('hRaise').textContent, dis: $('hRaise') && $('hRaise').disabled, hint: $('hHint') && $('hHint').textContent, val: $('hAmt') && $('hAmt').value, seq: G.seq, mine: isMine() })`);
const host = P => P.ev(`(() => { const p = G.players.find(q => q.id === 'host'); return { bet: p.bet, chips: p.chips, allIn: p.allIn, act: p.lastAct, total: p.total }; })()`);

// seats: you bottom centre, the others clockwise (screen: bottom → left → top → right) in seat order, never moving
async function seatLayout(port, n) {
  const P = await table(port, n);
  const A = await seats(P), me = A.s.host;
  check(Object.keys(A.s).length === n, `seats ${n}: one seat per player`);
  check(Math.abs(me.x - A.t.x) < 4 && Object.values(A.s).every(s => s.y <= me.y + 1), `seats ${n}: you are bottom centre`);
  const ang = s => { let a = Math.atan2((s.y - A.t.y) / A.t.h, (s.x - A.t.x) / A.t.w) * 180 / Math.PI; return (a - 90 + 720) % 360; };   // 0 = bottom, growing clockwise
  const angles = A.order.map(id => ang(A.s[id]));
  const ok = angles.every((a, k) => Math.abs(((a - k * 360 / n) + 540) % 360 - 180) < 14);
  check(ok, `seats ${n}: clockwise in seat order at even spacing ${angles.map(Math.round)}`);
  // play a hand and deal the next one: the seats stay where they were
  await checkDown(P); await run(P, `Engine.act(G, 'host', { type: 'deal' })`); await sleep(100);
  const B = await seats(P);
  check(A.order.every(id => Math.abs(A.s[id].x - B.s[id].x) < 1 && Math.abs(A.s[id].y - B.s[id].y) < 1), `seats ${n}: seats never move between hands ${JSON.stringify([A.s, B.s])}`);
  return P;
}

async function raiseBox(port) {
  const P = await table(port, 4);
  await othersUntilMe(P); await sleep(100);
  let b = await bar(P);
  check(b.mine && b.val !== '', 'raise: the action bar shows on your turn with the box filled');
  const y = await P.ev(`({ ...V.you, bet: V.bet, pot: V.pot })`);
  check(await P.ev(`$('hand').textContent.includes('To call') && $('hand').textContent.includes('Stack') && !!$('hCall') === V.you.toCall > 0`), 'raise: "to call" and your stack shown in the bar, Call shows the amount');
  check(await P.ev(`$('hCall') ? $('hCall').textContent === 'Call ' + V.you.toCall : true`), 'raise: the Call button shows the exact amount');
  // below the minimum: blocked with a hint, Enter does nothing
  await typeAmount(P, String(y.minTo - 1)); b = await bar(P);
  check(b.dis && /min (raise|bet) \d+/.test(b.hint) && b.hint.includes(String(y.minTo)), `raise: below the minimum is blocked ("${b.hint}")`);
  const seq0 = b.seq; await enter(P);
  check((await bar(P)).seq === seq0 && (await host(P)).bet < y.minTo, 'raise: Enter on a blocked amount sends nothing');
  // above the stack: becomes all-in
  await typeAmount(P, String(y.maxTo + 5000)); b = await bar(P);
  check(!b.dis && b.btn === 'All-in ' + y.maxTo && b.hint.includes('you have ' + y.maxTo), `raise: above the stack → all-in ("${b.btn}", "${b.hint}")`);
  // quick sizes fill the box, you still confirm
  await click(P, await P.ev(`(() => { const r = [...document.querySelectorAll('.hxq button')].find(e => e.textContent === 'Pot').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
  b = await bar(P);
  const pot = Math.max(y.minTo, Math.min(y.maxTo, Math.round(y.bet + y.pot + y.toCall)));
  check(+b.val === pot && b.seq === seq0 && (b.btn === 'Raise to ' + pot || b.btn === 'All-in ' + pot), `raise: Pot fills the box with ${pot} (got ${b.val}) and waits for confirmation`);
  check(+(await P.ev(`$('hRange').value`)) === pot, 'raise: the slider follows the box');
  await P.ev(`(() => { const r = $('hRange'); r.value = ${y.minTo + 10}; r.dispatchEvent(new Event('input')); return true; })()`);
  check(+(await bar(P)).val === y.minTo + 10, 'raise: the box follows the slider');
  // a valid amount + Enter
  const to = y.minTo + 20;
  await typeAmount(P, String(to)); b = await bar(P);
  check(!b.dis && b.btn === (y.bet ? 'Raise to ' : 'Bet ') + to && b.hint === '', `raise: a valid amount ("${b.btn}")`);
  await enter(P);
  const h = await host(P);
  check(h.bet === to && h.act && h.act.n === to, `raise: Enter confirms — you raised to ${to} (bet ${h.bet})`);
  check(!(await P.ev(`isMine()`)) && !(await P.ev(`!!$('hAmt')`)), 'raise: the bar goes away after acting');
  // the bet sits in front of your seat, the others' in front of theirs
  await sleep(100);
  const bets = await P.ev(`(() => { const S = Object.fromEntries([...document.querySelectorAll('.hxseat')].map(e => { const r = e.querySelector('.hxbox').getBoundingClientRect(); return [e.dataset.seat, [r.left + r.width / 2, r.top + r.height / 2]]; }));
    return [...document.querySelectorAll('.hxbet')].map(e => { const r = e.getBoundingClientRect(), c = [r.left + r.width / 2, r.top + r.height / 2]; const near = Object.entries(S).sort((a, b) => Math.hypot(a[1][0] - c[0], a[1][1] - c[1]) - Math.hypot(b[1][0] - c[0], b[1][1] - c[1]))[0][0];
      return { id: e.dataset.bet, near, amount: +e.querySelector('b').textContent, real: G.players.find(p => p.id === e.dataset.bet).bet }; }); })()`);
  check(bets.length >= 2 && bets.every(x => x.id === x.near && x.amount === x.real), `bets: each bet is in front of its own seat with the right amount ${JSON.stringify(bets)}`);
  check(bets.some(x => x.id === 'host' && x.amount === to), 'bets: your raise shows in front of your seat');
  check(await P.ev(`[...document.querySelectorAll('.hxseat')].find(e => e.dataset.seat === 'host').textContent.includes('Raise to ${to}')`), 'seat: your last action shows at your seat');
  // the all-in path through the button
  await othersUntilMe(P);
  if (await P.ev(`isMine() && V.you.canRaise`)) {
    const mx = await P.ev(`V.you.maxTo`);
    await typeAmount(P, String(mx * 3)); await click(P, await P.ev(`(() => { const r = $('hRaise').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
    check((await host(P)).allIn, 'raise: an amount over the stack, confirmed with the button, goes all-in');
    check(await P.ev(`[...document.querySelectorAll('.hxseat')].find(e => e.dataset.seat === 'host').textContent.includes('ALL-IN')`), 'seat: all-in badge');
  }
  return P;
}

// showdown: shown cards at the right seats, hand names, winner highlighted, still there until the next deal
async function showdown(port, n) {
  const P = await table(port, n);
  await checkDown(P); await sleep(200);
  const S = await P.ev(`(() => ({ shown: G.last.shown, won: G.last.won, labels: Object.fromEntries(Object.entries(G.last.shown).map(([id, s]) => [id, s.cards.map(Cards.label)])),
    seats: Object.fromEntries([...document.querySelectorAll('.hxseat')].map(e => [e.dataset.seat, { cards: [...e.querySelectorAll('.hxcards .card:not(.back)')].map(c => c.title), line: e.querySelector('.hxline').textContent, cls: e.className }])) }))()`);
  const ids = Object.keys(S.shown);
  check(ids.length >= 2, `showdown ${n}: at least two hands shown`);
  check(ids.every(id => S.seats[id].cards.join() === S.labels[id].join()), `showdown ${n}: every revealed hand is face up at its own seat`);
  check(ids.every(id => S.seats[id].line === S.shown[id].text), `showdown ${n}: the hand name at each seat ("${S.seats[ids[0]].line}")`);
  check(ids.every(id => S.won[id] ? /\bwin\b/.test(S.seats[id].cls) : /\blose\b/.test(S.seats[id].cls)), `showdown ${n}: winner highlighted, losing hands dimmed`);
  check(!(await P.ev(`!!document.querySelector('.helast, .heshown')`)), `showdown ${n}: no separate showdown panel`);
  check(await P.ev(`document.querySelector('.hxpot.res').textContent.includes('→')`), `showdown ${n}: the pot result in the middle`);
  await sleep(1500);
  const still = await P.ev(`Object.keys(G.last.shown).every(id => document.querySelector('.hxseat[data-seat="' + id + '"]').querySelectorAll('.hxcards .card:not(.back)').length === 2)`);
  check(still, `showdown ${n}: revealed cards still there after a while`);
  await run(P, `Engine.act(G, 'host', { type: 'deal' })`); await sleep(150);
  const after = await P.ev(`[...document.querySelectorAll('.hxseat')].filter(e => e.dataset.seat !== 'host').every(e => !e.querySelector('.hxcards .card:not(.back)')) && !document.querySelector('.hxpot.res')`);
  check(after, `showdown ${n}: gone after the next deal (others' cards face down again)`);
  // the host's page deals by itself after the pause
  await P.ev(`PAUSE_MS.show = PAUSE_MS.fold = 300; true`);
  const h0 = await P.ev(`G.hand`); await checkDown(P); await sleep(1100);
  check(await P.ev(`G.hand === ${h0 + 1} && G.street === 'preflop'`), `pause: the host deals the next hand automatically`);
  return P;
}

// side pots: a short stack all-in, a bigger raise called by the rest → "Main pot … · Side pot …"
async function sidePots(port) {
  const P = await table(port, 4);
  await run(P, `const short = G.players.find(p => p.id !== 'host' && p.bet === 0); short.chips = 80; window.__short = short.id;
    for (let k = 0; k < 40 && G.street === 'preflop'; k++) { const a = Engine.actors(G)[0], v = Engine.view(G, a), p = G.players.find(q => q.id === a);
      Engine.act(G, a, a === __short ? { type: 'allin' } : a === 'host' && v.you.canRaise && G.bet < 300 ? { type: 'raise', to: 300 } : v.you.toCall ? { type: 'call' } : { type: 'check' }); }`);
  await sleep(150);
  const side = await P.ev(`({ txt: document.querySelector('.hxside') ? document.querySelector('.hxside').textContent : '', pots: V.pots })`);
  check(side.pots.length === 2 && side.txt === `Main pot ${side.pots[0].amount} · Side pot ${side.pots[1].amount}`, `side pots: shown separately ("${side.txt}")`);
  await checkDown(P); await sleep(150);
  const res = await P.ev(`document.querySelector('.hxpot.res').textContent`);
  check(/Main pot \d+ →/.test(res) && /Side pot \d+ →/.test(res), `side pots: each pot's winner at the showdown ("${res}")`);
  await shot(P, 'holdem-sidepot-desktop');
  return P;
}

async function phone(port, n) {
  const P = await table(port, n, true);
  await othersUntilMe(P); await sleep(200);
  const L = await P.ev(`(() => { const h = $('hand').getBoundingClientRect(), a = $('hAmt');
    return { fixed: getComputedStyle($('hand')).position === 'fixed', bottom: Math.round(h.bottom), vh: innerHeight, im: a.getAttribute('inputmode'), type: a.type,
      wide: document.documentElement.scrollWidth, vw: innerWidth, seats: [...document.querySelectorAll('.hxseat .hxbox')].map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }),
      btns: [...document.querySelectorAll('#hand button, #hAmt')].every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }) }; })()`);
  check(L.fixed && Math.abs(L.bottom - L.vh) <= 1, `phone ${n}: the action bar is fixed at the bottom (${L.bottom}/${L.vh})`);
  check(L.im === 'numeric' && L.type === 'number', `phone ${n}: the amount box opens the numeric keyboard`);
  check(L.wide <= L.vw && L.btns, `phone ${n}: nothing wider than the screen, every button on screen`);
  check(L.seats.every(([l, r]) => l >= -1 && r <= L.vw + 1), `phone ${n}: every seat on screen ${JSON.stringify(L.seats)}`);
  await shot(P, `holdem-${n}p-phone`);
  await checkDown(P); await sleep(900); await shot(P, `holdem-${n}p-phone-showdown`);
  return P;
}

(async () => {
  const B = await launch();
  try {
    for (const n of [2, 4, 8]) { const P = await seatLayout(B.port, n); await P.close(); }
    { const P = await raiseBox(B.port); await P.close(); }
    for (const n of [2, 8]) { const P = await showdown(B.port, n); await P.close(); }
    { const P = await sidePots(B.port); await P.close(); }
    for (const n of [2, 6, 8]) {
      const P = await table(B.port, n); await othersUntilMe(P); await sleep(200); await shot(P, `holdem-${n}p-desktop`);
      await checkDown(P); await sleep(900); await shot(P, `holdem-${n}p-desktop-showdown`); await P.close();
      const Q = await phone(B.port, n); await Q.close();
    }
  } catch (e) { check(false, 'ERROR ' + (e.stack || e.message)); }
  finally { B.proc.kill(); await sleep(300); try { require('fs').rmSync(B.dir, { recursive: true, force: true }); } catch (e) { /* the browser may still hold files */ } }
  K.done();
})();
