# Driftholm

An island trading and building game for 3–4 players online, right in the browser.

**Play:** https://choppylv.github.io/amber-line/driftholm/ (all games: https://choppylv.github.io/amber-line/home/)

1. One player clicks **Create game** and shares the 4-letter code (or the invite link).
2. Everyone else enters the code and their name, then clicks **Join**.
3. The host clicks **Start** once 3 or 4 players are in. The host's tab runs the game, so it must stay open until the end.

Practice mode against two very dumb bots: `driftholm/index.html?sandbox`.

Rules in short: roll for resources, build trails, hamlets and towns, trade with the bank, harbours and other players, buy charters. A 7 brings the raiders. First to 10 points on their own turn wins. The full rules are under **Rules** in the game.

## Development
- `src/engine.js`: the rules engine (pure, host-authoritative). `src/bot.js`: a simple bot for tests and the sandbox.
- `src/app.html`: UI. Networking comes from `../../shared/net.js` (shared with Amber Line), inlined by the build with this game's `games.json` entry (room prefix `driftholm-v1-`, localStorage keys `drift-*`).
- `npm run build:drift` builds `driftholm/index.html`. `npm run test:drift` runs simulated bot games and rule checks.
