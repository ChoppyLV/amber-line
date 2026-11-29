# Echo Isle

Expedition bidding game for 3–6 players, built from `docs/isla-spec.md` (mechanics of a 2010 board game; our own island, names and text).
Everyone shares one expedition. Each round players bid travel cards for the right to move it one step; secret treasures score
when it stops at their site, curses cost points.

- `src/engine.js`: rules engine, island map (18 sites + Wreck Camp), goal cards. Host-authoritative; `view()` hides hands, treasures, curses.
- `src/bot.js`: simple bot for `?sandbox` and the tests.
- `src/app.html`: UI. Networking comes from `../../shared/net.js`, inlined by the build with this game's `games.json` entry (room prefix `echoisle-v1-`, localStorage keys `echo-*`).
- `src/build.js` → `index.html`. Run: `npm run build:echo`, tests: `npm run test:echo`.
- `?sandbox`: you + 3 bots on one device.

Milestone 1 (done): map, bidding with goats / lizards / elephants / canoes (shared bidding with pots by default, classic as a lobby option), payment (canoes may overpay), rivers, markers,
starting + standard treasures, curses, News (markers 4 and 9), drawing and buying cards, hand limit, scoring.
Milestone 2 (done): destinies (22), Gliders / Airships (air travel + jokers, cost gold), Translators.
Milestone 3 (done): Press On, Bonus, Detour, all 9 events, land/water blockers (full 112-card deck).
Milestone 4 (done): card reference, sounds, rematch, bots in online lobbies (host: "Add a bot"), sim report: `npm run report:echo`.
The game is complete per spec §10. Out of scope: chat, animations.
