# Traditional games batch (started 2026-11-30)
Order: Durak ✓ · Liar's Dice ✓ · Crazy Eights ✓ · Generala/Yacht ✓ · Texas Hold'em ✓ · Hearts ✓ + Spades ✓ · Preferans (Sochi) ✓ · Ludo ("Ne serdis") ✓ · Classics: Russian checkers ✓, Backgammon ✓, Go ✓, Nine Men's Morris ✓, Mancala (Kalah) ✓, Reversi ✓, Four in a Row, Sea Battle ✓.
Each game: games/<id>/ (engine, bot, ui, tests), games.json entry, CLAUDE.md section, changelog line, build + npm test + push. Continue with the first game not marked ✓.
**Where to continue (paused 2026-11-30 after Sea Battle, at the user's request):** Reversi, then Four in a Row — the last two classics. Both are 2-player grid games: use `shared/board.js` (`ray`, `lineLength`, `DIRS8`) for flips / four-in-a-row checks and `shared/boardui.js` for the board (copy the structure of `games/checkers/` or `games/go/`: engine + bot + ui + style + tests, `section: 'classics'` in games.json). Everything up to Sea Battle is built, tested and pushed.
shared/board.js + shared/boardui.js: added with Ludo; use them for the classics.

# TODO — feedback from the first playtest (2026-11-29)

1. **Rematch**: after game over, the host gets "Play again". It keeps the same players and room code and goes straight back to the lobby.
2. **Ticket picker**: tickets start *unselected* (click to select). It must not cover the map, so show it as a side panel or bottom sheet so players can plan while choosing.
3. **Route visuals**
   - Claimed routes must be obviously different from free ones. Player colours clash with card colours, and a white outline isn't enough.
   - During your turn, routes you can currently afford get a subtle glow.
   - Overlapping lanes around St. Petersburg / Narva (Helsinki–St. Petersburg double + Tampere–St. Petersburg) are hard to count. Fix the map layout, not just the styling.
4. **Points legend** always visible on the map (1→1, 2→2, 3→4, 4→7, 5→10, 6→15).
5. **Sounds**: a "ding" when your turn starts, and a different sound when the final round starts. Nothing more.
6. **Connection**: Metered TURN relay added; still to be verified in a real game (Pāvels ↔ Latvian friend). Check the Metered dashboard for relayed MB.

Out of scope for now: tunnels, ferries, stations, chat, animations, accounts, AI opponents.
