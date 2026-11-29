# Amber Line — notes for Claude

Train-route board game (base rules of the classic genre) on an original Baltic-centred map. Built for a small group of friends playing online. Not monetized. Don't copy the original game's name, art or board.

## Layout
- `src/mapgen.js` — cities, routes, coastline. Generates `src/map.json` (colour balancing, ticket picking, fisheye projection centred on Rīga). Run: `npm run map`
- `src/engine.js` — pure rules engine, host-authoritative, works in node + browser. `view(g, pid)` hides other players' hands and tickets.
- `src/app.html` — UI + networking template. Placeholders `__MAP__` and `__ENGINE__` are filled in by the build.
- `src/build.js` — inlines PeerJS + map + engine → **`index.html`** at the repo root (that's what GitHub Pages serves). Run: `npm run build`
- `tests/test.js` — 600 simulated bot games, checks for invariant violations. Run: `npm test`
- `server/server.js` — self-hosted server: serves `index.html` + WebSocket message relay (see Networking). Run: `npm start`
- `tests/p2p.py`, `tests/end.py` — Playwright browser tests. PeerJS mode needs a local PeerJS server (`npm run peer-server`, port 9000) and `python3 -m http.server 8080`. The page uses a local peer server when given `?peerhost=127.0.0.1:9000`. Self-hosted mode: `PORT=8090 npm start`, then `URL=http://127.0.0.1:8090/ python3 tests/p2p.py`. Set `CHROME=/path/to/chrome` if Playwright's bundled browser isn't installed.

## Networking
The host's browser holds the full game state and runs the engine. Clients send actions and get back per-player views. There are two interchangeable **transports** in `src/app.html` (section "TRANSPORT"). Both expose the same small PeerJS-like API (`peer.on('open'|'connection'|'error'|'disconnected')`, `peer.connect()`, `conn.send/on('data'|'open'|'close')`), so the game code doesn't care which one is used:

1. **`peer`** (default; used on GitHub Pages): PeerJS public broker (`0.peerjs.com`) for signalling, then direct WebRTC between browsers. TURN relay is Metered (workspace "choppy", trial tier) with static credentials in `app.html`. `?relay` forces relay-only, for testing. `?peerhost=host:port` points at a custom PeerJS server (used by the tests).
2. **`ws`** (self-hosted; no third-party services): `server/server.js` serves `index.html` and relays every game message over its own WebSocket (`/ws`). No PeerJS, no WebRTC, no STUN/TURN, no Metered. It works behind any NAT and in countries where PeerJS/Metered are blocked (e.g. Russia). The server injects `window.AMBER_TRANSPORT="ws"` into the page, so players just open the server's URL. `?transport=ws|peer` overrides.

Common to both:
- Room id: `amberline-v1-<CODE>`. Clients reconnect using a token stored in localStorage. The host autosaves to localStorage, and the landing page offers "Resume".
- `?sandbox` = solo practice game against a dumb bot (no network).

### Self-hosted server (`server/server.js`)
- Run: `npm install --omit=dev` then `PORT=8080 node server/server.js` (or `npm start`). Env: `PORT` (default 8080), `HOST` (default 0.0.0.0).
- Serves the same URL layout as GitHub Pages: `/` (Amber Line), `/home/` (game picker), `/driftholm/` (Driftholm), plus `/health`. Pages are read on every request, so `git pull` goes live without a restart. Everything else is 404 (source, package files etc. are never exposed). New game → add it to `PAGES` and `ROOM_RE` in `server/server.js`, and copy the TRANSPORT block into its `app.html`.
- WS protocol (JSON): host → `{op:'host', room}` ← `{op:'hosted'}` / `{op:'error', code:'taken'}`; player → `{op:'join', room}` ← `{op:'joined'}` / `{op:'error', code:'no-room'}`; server → host `{op:'peer-open'|'peer-close', id}`; messages `{op:'msg', data}` (player→host, server adds `from`) and `{op:'msg', to, data}` (host→player).
- If the host disconnects, the room is closed. Players keep retrying, so when the host reloads and clicks "Resume", everyone reconnects automatically. A server restart recovers the same way (tested).
- Limits: 512 KB per message, 8 connections per room, 200 rooms. Heartbeat ping every 30 s drops dead sockets.
- HTTPS: put it behind Caddy/nginx with TLS. The page then uses `wss://` automatically. The proxy must forward WebSocket upgrades on `/ws`.
- Keep it running with systemd/pm2/Docker. Never run `npm install` or repo scripts automatically on `git pull`; only `index.html` changes need to go live.

## Workflow
Edit `src/`, run `npm run build`, run `npm test`, commit `index.html` together with the source. Don't push mid-playtest. Keep scope small. See TODO.md.

## Driftholm (second game, `driftholm/`)
Hex-island trading/building game (base rules of the classic genre), 3–4 players. Original name and theme: don't use the original game's name, art or branding.
- `driftholm/src/engine.js`, `bot.js`, `app.html`, `build.js` → `driftholm/index.html`. Run: `npm run build:drift`, `npm run test:drift`.
- Networking is a **copy** of Amber Line's (peer prefix `driftholm-v1-`, storage keys `drift-*`, same Metered TURN credentials). Has both transports (`peer` on GitHub Pages, `ws` on the self-hosted server), same TRANSPORT block as Amber Line. Still copied, not shared code, on purpose.
- `home/index.html` links both games. Amber Line stays at the repo root.
- Theme names: timber/clay/fleece/barley/stone; trail, hamlet, town; raiders (robber); harbours (ports); charters (dev cards: guard, monument, causeway, bounty, embargo); Strongest Watch (largest army); Longest Trail (longest road).
- `?sandbox` = you + 2 bots on one device. Bots wait for you to answer their trade offers.

## Changelog
- 2026-11-29: Driftholm got the same `ws` transport; the server now also serves `/home/` and `/driftholm/` and accepts `driftholm-v1-*` rooms. Tested: 3-player Driftholm game over the server, Amber Line regression.
- 2026-11-29: Added the self-hosted `ws` transport + `server/server.js` (works without VPN or third-party services, e.g. from Russia). PeerJS mode on GitHub Pages is unchanged. Both modes pass the 3-player browser test; ws mode also passes host reload/resume and server restart.

## Working rules
- You may push to amber-line without asking.
- Never push while I'm playtesting.
- Ask before anything that costs money.
