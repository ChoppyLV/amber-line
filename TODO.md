# Baltic Tycoon (games/tycoon, started 2026-11-30)
Milestones: M1 board/buying/rent/jail/cards/bankruptcy to the bank ✓ · M2 houses/hotels (even, 32/12 supply, shortage auctions), mortgages, auctions ✓ · M3 trading + bankruptcy to players + trading bots ✓ · M4 lobby options (cash, parking pot, auctions on/off, double salary, length), polish, sim report ✓. Game complete. Later: a speed-die variant; playtest feedback.
Build, test, push and changelog after each milestone. Continue with the first one not marked ✓.

# Traditional games batch (started 2026-11-30)
Order: Durak ✓ · Liar's Dice ✓ · Crazy Eights ✓ · Generala/Yacht ✓ · Texas Hold'em ✓ · Hearts ✓ + Spades ✓ · Preferans (Sochi) ✓ · Ludo ("Ne serdis") ✓ · Classics: Russian checkers ✓, Backgammon ✓, Go ✓, Nine Men's Morris ✓, Mancala (Kalah) ✓, Reversi ✓, Four in a Row ✓, Sea Battle ✓.
Each game: games/<id>/ (engine, bot, ui, tests), games.json entry, CLAUDE.md section, changelog line, build + npm test + push. Continue with the first game not marked ✓.
**Batch complete (2026-11-30):** every game above is built, tested and pushed. Possible next steps: playtest feedback; Generala's classic sheet became the default after feedback (pick dice to reroll).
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

Out of scope for now: tunnels, ferries, chat, animations, accounts, AI opponents. (Stations were added later as a lobby option, 2026-12-03.)
