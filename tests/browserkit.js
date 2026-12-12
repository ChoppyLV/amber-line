// Shared helpers for the browser tests (tests/*.browser.js): finds an installed Chrome/Edge, launches it headless and
// drives pages over the Chrome DevTools protocol with Node's own WebSocket — no extra packages.
//   const K = require('./browserkit.js')('name');   // exits with "skipped" when there is no browser or no global WebSocket
// K: launch(), openPage(port, url) → { cmd, ev, close }, centre(P, sel), click, mouseDrag, touchDrag, touchMode, viewport(P, phone),
// shot(P, name) (only with SHOTS=dir), check(ok, msg), sleep(ms), done(proc) (prints the summary, exits non-zero on failures).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const CANDIDATES = [process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
const BIN = CANDIDATES.find(p => p && fs.existsSync(p));

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------- a tiny CDP client ----------------
async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'browsertest-'));
  const proc = spawn(BIN, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--window-size=1280,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise((res, rej) => {
    let buf = ''; const t = setTimeout(() => rej(new Error('browser did not start')), 20000);
    proc.stderr.on('data', d => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); res(m[1]); } });
  });
  const port = new URL(ws).port;
  return { proc, dir, port };
}
async function openPage(port, url) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const sock = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  let id = 0; const waits = new Map();
  sock.onmessage = e => { const m = JSON.parse(e.data); if (m.id && waits.has(m.id)) { const w = waits.get(m.id); waits.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } };
  const cmd = (method, params) => new Promise((res, rej) => { const k = ++id; waits.set(k, { res, rej }); sock.send(JSON.stringify({ id: k, method, params: params || {} })); });
  const ev = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expr.slice(0, 80) + ': ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); return r.result.value; };
  return { cmd, ev, close: () => { sock.close(); return fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); } };
}

// ---------------- input ----------------
// centre of an element (CSS selector) on screen
const centre = (P, sel) => P.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('no ' + ${JSON.stringify(sel)}); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
async function mouseDrag(P, a, b, opts = {}) {
  await P.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y });
  await P.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', buttons: 1, clickCount: 1 });
  if (opts.whileDown) await opts.whileDown();
  const n = 8;
  for (let k = 1; k <= n; k++) await P.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n, button: 'left', buttons: 1 });
  await P.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(opts.wait ?? 80);
}
const LIFT = 46;   // shared/drag.js draws a touch-held piece this many px above the finger: aim the piece, not the finger
async function touchDrag(P, a, b, opts = {}) {
  const fb = { x: b.x, y: b.y + LIFT };
  await P.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
  if (opts.whileDown) await opts.whileDown();
  const n = 8;
  for (let k = 1; k <= n; k++) { await P.cmd('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + (fb.x - a.x) * k / n, y: a.y + (fb.y - a.y) * k / n }] }); if (k === n - 2 && opts.midway) await opts.midway(); }
  await P.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(opts.wait ?? 80);
}
async function click(P, a) {
  await P.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', buttons: 1, clickCount: 1 });
  await P.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: a.x, y: a.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(80);
}
async function touchMode(P, on) {
  await P.cmd('Emulation.setTouchEmulationEnabled', { enabled: on, maxTouchPoints: on ? 5 : 1 });
}
async function viewport(P, phone) {
  if (phone) await P.cmd('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  else await P.cmd('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });
}
async function shot(P, name) {
  if (!process.env.SHOTS) return;
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  const r = await P.cmd('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), Buffer.from(r.data, 'base64'));
}


module.exports = function (name) {
  if (!BIN) { console.log(name + ': no Chrome/Edge found (set CHROME=…) — skipped'); process.exit(0); }
  if (typeof WebSocket === 'undefined') { console.log(name + ': needs Node 22+ (global WebSocket) — skipped'); process.exit(0); }
  let fails = 0, passes = 0;
  const check = (ok, msg) => { if (ok) passes++; else { fails++; console.log('  FAIL', msg); } };
  const done = (B) => { try { B && B.proc.kill(); } catch (e) { /* gone */ } console.log(`${name}: ${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0); };
  return { ROOT, BIN, check, done, sleep, launch, openPage, centre, mouseDrag, touchDrag, click, touchMode, viewport, shot, LIFT, counts: () => ({ passes, fails }) };
};
