# Amber Line — notes for Claude

Train-route board game (base rules of the classic genre) on an original Baltic-centred map. Built for a small group of friends playing online. Not monetized. Don't copy the original game's name, art or board.

## Layout
- `src/mapgen.js` — cities, routes, coastline. Generates `src/map.json` (colour balancing, ticket picking, fisheye projection centred on Rīga). Run: `npm run map`
- `src/engine.js` — pure rules engine, host-authoritative, works in node + browser. `view(g, pid)` hides other players' hands and tickets.
- `src/app.html` — UI template. Placeholders `__MAP__`, `__ENGINE__` and `/*__NET__*/` (shared networking) are filled in by the build.
- `src/build.js` — inlines PeerJS + `shared/net.js` + map + engine → **`index.html`** at the repo root (that's what GitHub Pages serves). Run: `npm run build`
- `tests/test.js` — 600 simulated bot games, checks for invariant violations, checks city labels (`tests/labels.js`: no label over another city's dot or label; edit `LABEL` offsets in `src/app.html`), and prints the **top 5 chokepoints** (each route cut alone: tickets affected, extra trains); fails if a single cut disconnects a ticket. Run: `npm run test:amber`
- **Map edits:** `src/mapgen.js` is deterministic. To add routes without disturbing the map, append them to `EXTRA` (after colour assignment and ticket picking) with a fixed colour: existing route ids, colours and tickets stay the same, and ticket points are recomputed on the full graph.
- `games.json` — **the one list of games** (id, folder, title, blurb, players, room `prefix`, `storage` key prefix, home-page card colours). Read by the builds, `server/server.js`, the home page and `tests/server.test.js`. Helpers: `shared/games.js`.
- `shared/net.js` — networking shared by every game (see Networking). `shared/build-net.js` inlines it (plus PeerJS) into a game's page.
- `tests/server.test.js` — starts `server/server.js` on a free port; for every game in `games.json` checks its page loads with the ws transport and the current `shared/net.js`, and that a host and a player can create/join a room, exchange messages and reconnect over the server (runs `shared/net.js` in node with a stub engine). Run: `npm run test:server`
- **`npm test`** runs everything: Amber Line sims (+ labels, chokepoints), Driftholm sims, Echo Isle sims, the replay check, the server check (incl. `/records`). `npm run build:all` rebuilds all games.
- `server/server.js` — self-hosted server: serves every game's page from `games.json` + WebSocket message relay (see Networking). Run: `npm start`
- `tests/p2p.py`, `tests/end.py` — Playwright browser tests. PeerJS mode needs a local PeerJS server (`npm run peer-server`, port 9000) and `python3 -m http.server 8080`. The page uses a local peer server when given `?peerhost=127.0.0.1:9000`. Self-hosted mode: `PORT=8090 npm start`, then `URL=http://127.0.0.1:8090/ python3 tests/p2p.py`. Set `CHROME=/path/to/chrome` if Playwright's bundled browser isn't installed.

## Networking
The host's browser holds the full game state and runs the engine. Clients send actions and get back per-player views. All of it lives in **`shared/net.js`**, used by every game: the two transports (section "TRANSPORT"), Metered TURN config, host/client lobby, join/reconnect, autosave/resume, landing-page wiring (`netInitLanding()`). It is not a module: the build inlines it into the game's main `<script>` at `/*__NET__*/`, preceded by `const NET_CFG = {prefix, storage, sandboxNoSave}` taken from the game's `games.json` entry, so it shares globals with the game. The game provides `$`, `Engine` (`newGame/addPlayer/start/act/view`), `render()` and the standard landing/lobby element ids (listed at the top of `net.js`); it reads `NET`, `G`, `V`. Change networking only in `shared/net.js`, then `npm run build:all`. There are two interchangeable **transports**. Both expose the same small PeerJS-like API (`peer.on('open'|'connection'|'error'|'disconnected')`, `peer.connect()`, `conn.send/on('data'|'open'|'close')`), so the game code doesn't care which one is used:

1. **`peer`** (default; used on GitHub Pages): PeerJS public broker (`0.peerjs.com`) for signalling, then direct WebRTC between browsers. TURN relay is Metered (workspace "choppy", trial tier) with static credentials in `app.html`. `?relay` forces relay-only, for testing. `?peerhost=host:port` points at a custom PeerJS server (used by the tests).
2. **`ws`** (self-hosted; no third-party services): `server/server.js` serves the games' pages and relays every game message over its own WebSocket (`/ws`). No PeerJS, no WebRTC, no STUN/TURN, no Metered. It works behind any NAT and in countries where PeerJS/Metered are blocked (e.g. Russia). The server injects `window.AMBER_TRANSPORT="ws"` into the page, so players just open the server's URL. `?transport=ws|peer` overrides.

Common to both:
- Room id: `<prefix><CODE>` (`amberline-v1-`, `driftholm-v1-`, from `games.json`). Storage keys `<storage>-name`, `<storage>-token-<CODE>`, `<storage>-host`. Clients reconnect using the token stored in localStorage. The host autosaves to localStorage, and the landing page offers "Resume".
- `?sandbox` = practice game against bots (no network), defined by each game.

### Self-hosted server (`server/server.js`)
- Run: `npm install --omit=dev` then `PORT=8080 node server/server.js` (or `npm start`). Env: `PORT` (default 8080), `HOST` (default 0.0.0.0).
- Serves the same URL layout as GitHub Pages, built from `games.json`: each game at `/<folder>/` (folder `""` = `/`, Amber Line), `/<folder>` redirects, plus `/home/` (game picker), `/games.json` and `/health`. Room ids are accepted only with a prefix from `games.json`. Pages are read on every request, so `git pull` goes live without a restart (a changed `games.json` needs a restart). Everything else is 404 (source, package files etc. are never exposed).
- WS protocol (JSON): host → `{op:'host', room}` ← `{op:'hosted'}` / `{op:'error', code:'taken'}`; player → `{op:'join', room}` ← `{op:'joined'}` / `{op:'error', code:'no-room'}`; server → host `{op:'peer-open'|'peer-close', id}`; messages `{op:'msg', data}` (player→host, server adds `from`) and `{op:'msg', to, data}` (host→player).
- If the host disconnects, the room is closed. Players keep retrying, so when the host reloads and clicks "Resume", everyone reconnects automatically. A server restart recovers the same way (tested).
- Limits: 512 KB per message, 8 connections per room, 200 rooms. Heartbeat ping every 30 s drops dead sockets.
- HTTPS: put it behind Caddy/nginx with TLS. The page then uses `wss://` automatically. The proxy must forward WebSocket upgrades on `/ws`.
- Keep it running with systemd/pm2/Docker. Never run `npm install` or repo scripts automatically on `git pull`; only `index.html` changes need to go live.

## Workflow
Edit `src/` (or `shared/`), run `npm run build` (or `npm run build:all`), run `npm test`, commit the built `index.html` files together with the source. Don't push mid-playtest. Keep scope small. See TODO.md.

## Game records (every game)
- **Engines are seeded:** `start(g, seed)` stores `g.seed`; all randomness comes from `g.rng` (never `Math.random` in an engine). Seed + the list of actions replays a game exactly (`tests/replay.test.js`, part of `npm test`). A new game must keep this property and get a loader (engine + bot) in `shared/records.js`.
- **Recording:** `shared/net.js` wraps `Engine.start`/`Engine.act` on the host and keeps `G.record` (format 1: game id, seed, options, lobby order, players with seat + human/bot, every successful action with player + ms since start, results, winner). It lives in G, so it survives autosave/Resume.
- **At the end:** on the self-hosted server (ws transport, not `?sandbox`) the host POSTs it to `/records`; `server/server.js` checks it (`checkRecord`), max 1 MB, 30/hour per IP, never overwrites, and saves `server/records/<game>-<date>-<id>.json` (`RECORDS_DIR` to change; git-ignored; never served over HTTP). Everywhere the host also gets **Download game record** on the results screen (the only way on GitHub Pages).
- **Analysis:** `npm run analyze -- <files or folders>` (`tools/analyze.js`; `--baseline N` bot games per setup, `--no-baseline`) replays each record and prints balance, per-player stats and human vs bot baseline (⚑ = more than 1.5 SD from the bots). If the game changed since a record was made, the replay can differ: it warns.
- Amber Line has a node bot (`src/bot.js`) for the replay test and the analysis baseline.

## UI rules (every game)
- **Never cover the board during a decision that needs it** (choosing goals/tickets, bidding, paying, discarding, trading, picking a target). Use the side panel or a docked sheet: give `openModal` a kind listed in the game's `SHEETS`, and `shared/ui.js` docks `#modal.sheet` over the side panel (desktop, width `--side-w`) or as a bottom sheet (phones). The board stays visible and pannable. Centred popups only for rules and results.
- **Every board zooms and pans:** mouse wheel, drag, two-finger pinch, and +/−/fit buttons. Use `PanZoom(svg, home)` from `shared/ui.js` (put `/*__UI__*/` after `/*__NET__*/`; the board wrapper needs `position:relative; touch-action:none`). A drag never counts as a click. (Amber Line has its own equivalent code.)
- **Every path/route shows its type with colour + icon/symbol**, and an **always-visible legend on the board** says "path type → which card pays". **Clicking a path shows its cost** (or selects it when that's the current decision).
- Check new UI against these rules before pushing.

## New game checklist
0. Follow the UI rules above (sheets, PanZoom, legend + click-for-cost).
1. Put it in its own folder: `<folder>/src/app.html` + engine + `<folder>/src/build.js` → `<folder>/index.html` (one self-contained page).
2. Networking: don't copy it. In `app.html` keep the PeerJS `<script src>` tag, put `/*__NET__*/` in the main `<script>` after `$` is defined, call `netInitLanding()` after the UI handlers, and use the standard landing/lobby element ids. In `build.js` call `inlineNet(html, '<id>')` from `shared/build-net.js`.
3. Add one entry to `games.json` (id, folder, title, blurb, players, `prefix: '<id>-v1-'`, `storage`, card colours). That's all the server and home page need.
4. Add `build:<id>` / `test:<id>` scripts and add the game's sims to `npm test`.
5. Build, then run `npm test` — it includes the server check, which must pass for the new game (page loads over the server with the ws transport, host + player join a room).

## Driftholm (second game, `driftholm/`)
Hex-island trading/building game (base rules of the classic genre), 3–4 players. Original name and theme: don't use the original game's name, art or branding.
- `driftholm/src/engine.js`, `bot.js`, `app.html`, `build.js` → `driftholm/index.html`. Run: `npm run build:drift`, `npm run test:drift`.
- Networking: `shared/net.js` (prefix `driftholm-v1-`, storage keys `drift-*`, same Metered TURN credentials; `sandboxNoSave`). Both transports.
- `home/index.html` lists the games from `games.json`. Amber Line stays at the repo root.
- Theme names: timber/clay/fleece/barley/stone; trail, hamlet, town; raiders (robber); harbours (ports); charters (dev cards: guard, monument, causeway, bounty, embargo); Strongest Watch (largest army); Longest Trail (longest road).
- `?sandbox` = you + 2 bots on one device. Bots wait for you to answer their trade offers.

## Echo Isle (third game, `echoisle/`)
Expedition bidding game, 3–6 players, built from `docs/isla-spec.md` milestone by milestone (§10). Mechanics of a 2010 game; never use its names, art, board, card names or rule text.
- `echoisle/src/engine.js` (map + goal cards are data at the top), `bot.js`, `app.html`, `build.js` → `echoisle/index.html`. Run: `npm run build:echo`, `npm run test:echo` (600 bot games + rule checks; prints average winning bid etc. for tuning).
- Island: 18 sites + Wreck Camp (base camp, never gets a marker). Regions: 4 mountain, 4 sand, 4 jungle, 2 lake shore, 4 corner/coast. Rivers: Hollow Crag → Vine Temple → Serpent Falls, Eagle Spire → Salt Oasis → Mistwood Shore (one way; the last site is on the lake/sea).
- Card names: Goat (mountain), Lizard (sand), Elephant (jungle), Canoe (water, value 2). Treasure symbols: Jewel, Urn, Crown, Scroll (for Bonus in M3). Treasure/curse values come from each site's remoteness (distance from camp, number of paths).
- Spec defaults used: overpaying allowed; Bonus matches by treasure symbol; ties → more gold. Treasures are revealed automatically on arrival (no "hold" option until Bonus/Detour exist).
- **Bidding:** shared bidding (§5.1, pots) is the default; classic is a lobby option (`g.options.bidding`, host only). Shared: actions `commit` {path, dest, amount, finalWord?}, `pass`, `hex` {target}; classic: `bid`, `pass`, `hex`. Hex is a free extra on your turn. A lap of passes ends bidding (hexed players are skipped). Final Word and Hex cards are already in the deck (pulled forward from M3 for the shared-bidding tests).
- Face-up row house rule (§5.6): 4 identical cards are discarded and redealt, at most 3 times (`refillRow`).
- Bots back pots heading to their treasures, oppose pots heading to their curse (rival pot or Hex), top up losing pots, switch when they're a pot's only backer.
- Milestone 2: Gliders (2, +1 gold) and Airships (5, +3 gold) pay air travel (any site, never 0) and are jokers on any path; Translators turn one kind of land animal into another while paying. `bestPayment` picks the cheapest way (least gold, fewest translators, least overpay, fewest cards); players don't choose cards by hand.
- Destinies (22, `DESTINIES` in engine.js): kinds all / avoid / breadth / end / collect / nosea / sea. Sea destinies count **all** sea voyages (`g.seaVoyages`), not just the first two: on this map the expedition makes 2+ sea voyages in ~95% of bot games, so "first two voyages" decided nothing. Values tuned so every destiny averages 8–14 points in bot games.
- Bots weigh gold spent on jokers ×2.5 (`Bot.CFG.goldWeight`), pull towards their destiny, and avoid opening bids that cost gold.
- Milestone 3: after a pot wins, a **Press On window** (phase `move`) asks only Press On holders, and only if an onward path of the same kind exists (all water = one kind; after air: any neighbour); the leader then picks where it goes (`onward`). One Press On per move. Then a **treasure window** (phase `reveal`) asks only players with a Bonus/Detour choice; everyone else auto-reveals. The view never says who is being waited for. Treasure symbols: 3 (Jewel, Urn, Crown) so the 6 Bonus cards split 2/2/2.
- Events (phase `event`, resolved by the drawer via `event` actions) never stay in a hand or the row: in starting hands/row they go back into the deck. Panda discards return to the draw (`discardThen`). Blockers: `g.blockers.{land,water}` = path id; `moves(site, noAir, blockers)` skips blocked paths (a blocked river edge stops the river below it).
- Milestone 4: **bots in online lobbies** (host: "Add a bot"; `addBot`/`removeBot` lobby actions; players with `bot: true` are played by a timer in the host's page, also kept on rematch and resume), card reference ("Cards" button), sounds from log events with a mute toggle (`echo-sound`), rematch keeps players, bots and options.
- **Sim report:** `npm run report:echo` (`--games N --mode shared|classic --deck boat=18 --cfg greed=1.4`) prints pot sizes per player count, cooperation, cards spent per type, specials/events per game, scoring breakdown, every destiny's average and seat win rates. Deck counts are the spec's (112): variants (more translators/canoes/mounts/flyers) moved the average pot by <0.15. Pot size is driven by player count (3p ≈2.0, 4p ≈2.8, 5p ≈3.4, 6p ≈4.0; overall ≈3.1).
- `?sandbox` = you + 3 bots (the same lobby-bot mechanism). `Bot.actors(g)` lists everyone who must act (simultaneous windows too).

## Changelog
- 2026-11-29: Driftholm fix: after a Causeway, if the first free trail leaves nowhere for the second, the free trail is dropped instead of leaving the turn stuck (found by the test suite; ~1 in 3000 bot games).
- 2026-11-29: Game records for all games: seeded engines (seed + actions replay exactly; replay test in npm test), host-side recording in shared/net.js, POST /records on the self-hosted server (saved in server/records/, not served, 1 MB limit, shape check), Download game record on the results screen, npm run analyze (balance, per player, comparison with a bot baseline). Amber Line: Königsberg label moved off the Gdańsk dot; tests/labels.js checks all city labels (part of test:amber). Fixed two flaky Echo Isle tests.
- 2026-11-29: Amber Line map balance: new Stockholm–Tallinn sea route (gray, 6; Stockholm→Turku with Mariehamn blocked: 21 → 10 trains) and a second Gdańsk–Königsberg lane (blue, 1; 8 tickets depended on the single lane, now 0 in 4+ player games). Existing routes, colours and tickets unchanged; ticket points recomputed (only Hamburg–Tartu changed, 21 → 20). test:amber now prints the top 5 chokepoints.
- 2026-11-29: Echo Isle milestone 4 (game complete): bots in online lobbies (host adds/removes them; played by the host's page; kept on rematch/resume), card reference, sounds + mute, rematch keeps players/bots/options, sim report (`npm run report:echo`). Tuning from the report: deck stays at the spec's 112 (variants changed pots by <0.15; pot size follows player count), Four Winds now needs each corner twice, Landlubber ≤3 / Old Salt ≥7 sea voyages; all 22 destinies average 9.5–14.5 points. Tested: full online game (host + remote player + 2 lobby bots over the ws server) incl. every window type, then rematch.
- 2026-11-29: Echo Isle milestone 3: Press On (response window + leader picks onward), Bonus (+3, matching symbol; 3 treasure symbols now), Detour, holding treasures back, all 9 events (monkeys, trader, land/sea beast, old map, book of fate, curse-giver, panda, storm), land/water blockers drawn on the map; full 112-card deck. Bots handle every window and event. New tests for each card and event. Bot sims: ~1.5 Press On, ~2.9 Bonus, ~1.9 Detour per game, ~8 events per game; avg winning pot ~3.1.
- 2026-11-29: Echo Isle milestone 2: destinies (22, keep 1 of 2, scored at the end), Gliders/Airships as air travel + jokers (gold cost), Translators, cheapest-payment engine with a payment preview, air-travel mode and arcs on the map, destiny card with live value. Bot sims: avg winning pot ~3.2 (target 3–5), ~2.7 air moves/game, 50% of rounds with 2+ backers, destinies 8–14 points on average each.
- 2026-11-29: UI rules (CLAUDE.md) applied to all three games: shared/ui.js (PanZoom + docked decision sheets); Driftholm and Echo Isle got zoom/pan; decision popups (Amber Line payment, Driftholm discard/rob/bank/offer/charters, Echo Isle goals/discard) now dock beside the board; on-board legends + click-for-cost (Amber Line colour symbols on routes and cards, Driftholm tile/edge info, Echo Isle path icons incl. rivers). Echo Isle: shared bidding with pots (default) + classic as a lobby option, Final Word and Hex cards, bots that back/oppose pots, stale face-up row redeal; new sim tests for pots, commitment, switching, shared payment, leader choice, Final Word, Hex. Bot sims (shared): 2+ backers in ~42% of rounds, ~2 pots per round.
- 2026-11-29: Echo Isle milestone 1: island map, bidding (goats/lizards/elephants/canoes, overpay with canoes), rivers, 16 markers, starting/standard treasures, curses, News at 4 and 9, drawing/buying, hand limit 10, scoring, ?sandbox with 3 bots. Added to games.json (server + home page). Bot sims: avg winning bid ~2.5 (target 3–5 once flyers/translators arrive in M2).
- 2026-11-29: Networking moved into `shared/net.js` (inlined by both builds; prefix/storage keys from `games.json`). `games.json` is the one list of games for the server, home page and builds. Added `tests/server.test.js` to `npm test`; `npm test` now runs both games' sims and exits non-zero on failure. No gameplay changes. Browser-tested both games in both modes (join, actions, client reconnect; ws: host resume).
- 2026-11-29: Driftholm got the same `ws` transport; the server now also serves `/home/` and `/driftholm/` and accepts `driftholm-v1-*` rooms. Tested: 3-player Driftholm game over the server, Amber Line regression.
- 2026-11-29: Added the self-hosted `ws` transport + `server/server.js` (works without VPN or third-party services, e.g. from Russia). PeerJS mode on GitHub Pages is unchanged. Both modes pass the 3-player browser test; ws mode also passes host reload/resume and server restart.

## Working rules
- You may push to amber-line without asking.
- Never push while I'm playtesting.
- Ask before anything that costs money.
