# Amber Line — notes for Claude

Train-route board game (base rules of the classic genre) on an original Baltic-centred map. Built for a small group of friends playing online. Not monetized. Don't copy the original game's name, art or board.

## Layout
- `src/mapgen.js` — cities, routes, coastline. Generates `src/map.json` (colour balancing, ticket picking, fisheye projection centred on Rīga). Run: `npm run map`
- `src/engine.js` — pure rules engine, host-authoritative, works in node + browser. `view(g, pid)` hides other players' hands and tickets.
- `src/app.html` — UI + networking template. Placeholders `__MAP__` and `__ENGINE__` are filled in by the build.
- `src/build.js` — inlines PeerJS + map + engine → **`index.html`** at the repo root (that's what GitHub Pages serves). Run: `npm run build`
- `tests/test.js` — 600 simulated bot games, checks for invariant violations. Run: `npm test`
- `tests/p2p.py`, `tests/end.py` — Playwright browser tests. They need a local PeerJS server (`npm run peer-server`, port 9000) and `python3 -m http.server 8080`. The page uses a local peer server when given `?peerhost=127.0.0.1:9000`.

## Networking
- PeerJS public broker for signalling. The host's browser holds the full game state and runs the engine. Clients send actions and get back per-player views.
- Peer id: `amberline-v1-<CODE>`. Clients reconnect using a token stored in localStorage. The host autosaves to localStorage, and the landing page offers "Resume".
- TURN relay: Metered (workspace "choppy", trial tier) with static credentials in `app.html`. `?relay` forces relay-only, for testing.
- `?sandbox` = solo practice game against a dumb bot.

## Workflow
Edit `src/`, run `npm run build`, run `npm test`, commit `index.html` together with the source. Don't push mid-playtest. Keep scope small. See TODO.md.

## Working rules
- You may push to amber-line without asking.
- Never push while I'm playtesting.
- Ask before anything that costs money.
