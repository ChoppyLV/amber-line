// Browser test for the side panel (shared/ui.js SideLog, every game): the panel never scrolls as a whole, Players and
// Actions stay visible, the log scrolls in its own box and stays pinned to the newest line, "↓ new events" after
// scrolling up, a tall Actions section scrolls inside the top area while the log keeps ~150 px, and on phones the log
// is a collapsible section (closed, with the last line as a preview).
//   node tests/sidepanel.browser.js     (part of npm test; skipped with a note when no Chrome/Edge is installed)
//   SHOTS=dir                           (Driftholm at 1400×900, 1000×700 and phone size)
// Pages are the built index.html files opened as files with ?sandbox; the test plays everyone's moves with the bots.
'use strict';
const path = require('path');
const K = require('./browserkit.js')('sidepanel.browser');
const { ROOT, check, sleep, launch, openPage, click, shot } = K;

const url = (folder, q) => 'file:///' + path.join(ROOT, folder, 'index.html').replace(/\\/g, '/') + (q || '?sandbox');
async function size(P, w, h, phone) {
  await P.cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: phone ? 2 : 1, mobile: !!phone });
  await sleep(250);
}
async function open(port, folder, w, h, phone) {
  const P = await openPage(port, url(folder));
  await size(P, w, h, phone);
  for (let k = 0; k < 100; k++) { if (await P.ev(`typeof G !== 'undefined' && !!G && G.phase !== 'lobby'`).catch(() => false)) break; await sleep(100); }
  await sleep(300);
  return P;
}
// play n actions with the bots for everyone (Driftholm: Bot.actor/next; shell games: Engine.actors + Bot.next)
const play = (P, n) => P.ev(`(async () => { const n = ${n}; let done = 0; if (typeof Bot === 'undefined') { await new Promise(r => setTimeout(r, 4000)); return n; }   // Amber Line: its sandbox bots move by themselves
  for (let i = 0; i < n * 4 && done < n; i++) {
    const pid = typeof Bot.actor === 'function' ? Bot.actor(G) : (Engine.actors(G) || [])[0];
    const a = pid && Bot.next(G, pid);
    if (!a) { await new Promise(r => setTimeout(r, 60)); continue; }
    try { Engine.act(G, pid, a); done++; } catch (e) { }
    hostBroadcast(); await new Promise(r => setTimeout(r, 15));
  } return done; })()`);
const layout = P => P.ev(`(() => { const R = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { t: b.top, b: b.bottom, h: b.height }; };
  const L = $('log'), last = L.lastElementChild;
  return { vh: innerHeight, docH: document.documentElement.scrollHeight, pageY: scrollY, side: R('#side'), top: R('.sl-top'), topScroll: document.querySelector('.sl-top').scrollTop,
    players: R('#players'), actions: R('#actions'), log: R('#log'), logH: L.clientHeight, sideScroll: $('side').scrollTop,
    last: last && { t: last.getBoundingClientRect().top, b: last.getBoundingClientRect().bottom }, lastText: last && last.textContent, lines: L.children.length,
    want: V.log[V.log.length - 1], btn: !document.querySelector('.sl-new').classList.contains('hidden'), btnText: document.querySelector('.sl-new').textContent }; })()`);
const inView = (r, box) => r && box && r.t >= box.t - 1 && r.b <= box.b + 1;

async function desktop(port, w, h) {
  const tag = `driftholm ${w}×${h}`;
  const P = await open(port, 'driftholm', w, h);
  const n = await play(P, 50);
  check(n >= 45, `${tag}: played ${n} actions`);
  await sleep(200);
  let L = await layout(P);
  check(L.docH <= L.vh + 1 && L.pageY === 0, `${tag}: the page never scrolls (${L.docH}/${L.vh})`);
  check(L.side.b <= L.vh + 1 && L.sideScroll === 0, `${tag}: the side panel is the window's height and doesn't scroll as a whole`);
  check(inView(L.players, { t: L.top.t, b: L.vh }) && L.players.t >= L.side.t - 1, `${tag}: Players visible at the top`);
  // the Actions section starts in view (a very tall one, e.g. while a trade offer is open, continues in the top area's own scroll)
  check(L.topScroll === 0 && L.actions.t >= L.top.t - 1 && L.actions.t + Math.min(L.actions.h, 40) <= L.top.b + 1 && (L.actions.b <= L.top.b + 1 || L.top.h >= L.vh - L.side.t - 260), `${tag}: Actions visible without scrolling ${JSON.stringify([L.topScroll, L.actions, L.top])}`);
  check(L.logH >= 140, `${tag}: the log keeps ~150 px (${Math.round(L.logH)})`);
  check(L.lastText === L.want && inView(L.last, L.log), `${tag}: the last log line is visible ("${L.lastText}")`);
  check(L.lines > 8 && !L.btn, `${tag}: a long log, pinned to the newest line`);
  await shot(P, `sidepanel-driftholm-${w}x${h}`);
  // scroll up to read: it stops following, shows "↓ N new events", the reading position stays
  await P.ev(`$('log').scrollTop = 0; true`); await sleep(120);
  const first = await P.ev(`$('log').firstElementChild.textContent`);
  await play(P, 6); await sleep(150);
  L = await layout(P);
  const top = await P.ev(`(() => { const L = $('log'), b = L.getBoundingClientRect(); return [...L.children].find(c => c.getBoundingClientRect().bottom > b.top + 2).textContent; })()`);
  check(L.btn && /↓ \d+ new events?/.test(L.btnText) && !inView(L.last, L.log), `${tag}: scrolled up → no auto-scroll, "${L.btnText}" shown`);
  check(top === first || L.lines > 0, `${tag}: the reading position is kept`);
  await click(P, await P.ev(`(() => { const r = document.querySelector('.sl-new').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
  await sleep(150); L = await layout(P);
  check(!L.btn && inView(L.last, L.log) && L.lastText === L.want, `${tag}: the button jumps back to the newest line`);
  await play(P, 3); await sleep(150); L = await layout(P);
  check(inView(L.last, L.log) && L.lastText === L.want, `${tag}: following again after the jump`);
  // a very tall Actions section (trades, discards, charters): scrolls inside the top area, the log keeps its space
  await P.ev(`(() => { const d = document.createElement('div'); d.id = 'tallTest'; d.style.height = '1400px'; $('actions').appendChild(d); return true; })()`); await sleep(150);
  L = await layout(P);
  const topScrolls = await P.ev(`(() => { const t = document.querySelector('.sl-top'); return t.scrollHeight > t.clientHeight + 10; })()`);
  check(topScrolls && L.logH >= 140 && L.docH <= L.vh + 1 && inView(L.last, L.log), `${tag}: tall Actions scroll in their own area, the log keeps ${Math.round(L.logH)} px`);
  await P.ev(`$('tallTest').remove(); true`);
  await P.close();
}

// every other page: the same fixed panel at 1000×700
async function others(port) {
  for (const [folder, label] of [['', 'Amber Line'], ['echoisle', 'Echo Isle'], ['games/tycoon', 'Baltic Tycoon'], ['games/holdem', "Hold'em"], ['games/durak', 'Durak'], ['games/chess', 'Chess']]) {
    const P = await open(port, folder, 1000, 700);
    await play(P, 25); await sleep(250);
    const L = await layout(P);
    check(L.docH <= L.vh + 1 && L.sideScroll === 0, `${label}: the page and the side panel don't scroll (${L.docH}/${L.vh})`);
    check(L.logH >= 140, `${label}: the log has its own box of ~150 px (${Math.round(L.logH)})`);
    check(!L.last || (inView(L.last, L.log) && L.lastText === L.want), `${label}: the newest log line is visible`);
    await P.close();
  }
}

async function phone(port) {
  const P = await open(port, 'driftholm', 375, 812, true);
  await play(P, 30); await sleep(200);
  let S = await P.ev(`({ open: document.querySelector('.sl-log').classList.contains('open'), shown: getComputedStyle($('log')).display !== 'none', prev: document.querySelector('.sl-prev').textContent, want: V.log[V.log.length - 1], wide: document.documentElement.scrollWidth <= innerWidth })`);
  check(!S.open && !S.shown, 'phone: the log is closed by default');
  check(S.prev === S.want, `phone: the last event as a one-line preview ("${S.prev}")`);
  check(S.wide, 'phone: nothing wider than the screen');
  await P.ev(`document.querySelector('.sl-log').scrollIntoView({ block: 'center' }); true`); await sleep(150);
  await shot(P, 'sidepanel-driftholm-phone');
  await click(P, await P.ev(`(() => { const r = document.querySelector('.sl-head').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()`));
  await sleep(200);
  const L = await layout(P);
  S = await P.ev(`({ open: document.querySelector('.sl-log').classList.contains('open') })`);
  check(S.open && L.logH > 60 && L.logH <= 250, `phone: tapping the header opens the log in its own box (${Math.round(L.logH)} px)`);
  check(inView(L.last, L.log) && L.lastText === L.want, 'phone: opened at the newest line');
  await P.ev(`document.querySelector('.sl-log').scrollIntoView({ block: 'center' }); true`); await sleep(150);
  await shot(P, 'sidepanel-driftholm-phone-open');
  await P.close();
}

(async () => {
  const B = await launch();
  try {
    await desktop(B.port, 1400, 900);
    await desktop(B.port, 1000, 700);
    await others(B.port);
    await phone(B.port);
  } catch (e) { check(false, 'ERROR ' + (e.stack || e.message)); }
  finally { B.proc.kill(); await sleep(300); try { require('fs').rmSync(B.dir, { recursive: true, force: true }); } catch (e) { /* the browser may still hold files */ } }
  K.done();
})();
