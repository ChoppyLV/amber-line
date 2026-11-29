# Game 3 spec: expedition bidding game (based on the mechanics of Isla Dorada, 2010)

Working title: **Echo Isle** (rename freely). Same rule as the other games: **use the mechanics, not the original's name, art, board, site names, card names or rule text.** The "original" column below is only for checking this spec against the real game. The UI uses our names.

Compiled 2026-11-29 from public rules summaries, reviews and fragments of the official card reference (sources at the end). Pāvels has played the original and does playtesting / correctness checks.

**Confidence legend:** ✅ = confirmed by 2+ independent sources · 🟡 = inferred from fragments · 🔧 = our design (exact original data not publicly available; tune by simulation + playtest).

---

## 1. Overview ✅
- 3–6 players (best 4–5), 60–90 min.
- All players share **one expedition figure** on an island map of sites connected by typed paths.
- Every round, players **bid adventure cards** for the right to move the expedition one step along a path of their choice.
- Each player secretly holds **treasure cards** (score when the expedition stops at that site), **curse cards** (lose points if it stops there), and **one destiny card** (a secret end-game objective).
- The game lasts 16 moves (exploration markers). Most points wins.

## 2. Components (original counts) ✅
| Thing | Count | Notes |
|---|---|---|
| Gold | 63 total (in 1s and 5s) | Each player starts with 10. **No gold is gained during the game.** 1 gold = 1 point at the end. |
| Exploration markers | 16 (14 normal, 2 special on track spaces 4 and 9) | Timer + record of visited sites |
| Sea travel tokens | 2 | Only used to track one destiny ("first two sea voyages") |
| Expedition figure, leader token | 1 each | |
| Land blocker ("Bigfoot"), water blocker ("Leviathan") | 1 each | Block one path each |
| Starting treasure cards | 18 | 🟡 probably 1 per site → the original map has **18 sites + base camp** |
| Standard treasure cards | 54 | 🟡 probably 3 per site |
| Curse cards | 18 | 🟡 probably 1 per site |
| Destiny cards | 22 | |
| Adventure cards | 112 in **21 types** | Per-type counts not public → see §6 |

## 3. The map 🔧 (our own island)
Original structure to reproduce, with our own geography and names:
- **18 sites + base camp** (the crash site, roughly central). Base camp never gets a marker.
- Path types: **mountain, sand (desert), jungle, river, lake, sea.** Every path has exactly one type.
- **Rivers are one-way (downstream).** A river move can pass through sites on the river and keep going, but must stop at a lake or the sea.
- Lakes and sea are separate water path types, but for card payment all of **river/lake/sea count as "water"**.
- Sites are tagged by region/terrain so destinies can reference groups ("all mountain sites", "the 4 corner sites", "the 3 central sites").
- Design targets: every site reachable; a mix of 2–5 paths per site; a couple of long sea routes along the coast; 2–3 rivers flowing from the mountains to a lake or the sea.

## 4. Setup ✅
1. Markers on the timer track, the special ones on spaces 4 and 9. Expedition at base camp.
2. Each player gets 10 gold.
3. Each player is dealt **3 starting treasures (keeps 2)**, **2 destinies (keeps 1)**, **1 curse (must keep)**. Unkept starting treasures are removed from the game. Unkept destinies go to the bottom of the destiny deck.
4. Each player is dealt **6 adventure cards**. Reveal a **face-up row of 4** next to the deck.
5. Any **event (bolt) card** in a starting hand or in the face-up row is replaced, then shuffled back into the deck.
6. A random player gets the leader token.

## 5. A round (6 phases) ✅

### 5.1 Bidding: **shared (cooperative) bidding is THE rule** ✋✅
The original rulebook prints this as an "alternative for experienced players". Pāvels's group always played it, and it is the heart of the game: open alliances and opposition, negotiated out loud during bidding. **Implement this as the default.** (The classic one-bidder auction stays available as a lobby option, see the end of 5.1.)

**Pots.** Bidding builds **pots**. A pot is one **route** (path + destination; e.g. "jungle path to Eagle Spire", "river to Serpent Falls", "air to X") with a list of **contributions** `{player, amount}`. Its **total** = the sum of the contributions. The expedition figure always stands on the route of the **leading pot** (highest total; tie → the pot that reached that total first).

**Turns.** The leader acts first, then clockwise. On your turn, do exactly one of:
1. **Open a new pot** on another route with any amount **≥ 1**. It does **not** have to beat the leading pot. ("I put 1 elephant on the jungle path" is always allowed, even when another pot has 3.) Exception: the leader's very first action of the round may open with **0**, as in the classic rule; air travel can never be 0.
2. **Add ≥ 1 to an existing pot** (your own or someone else's). Several players can back the same pot: that's cooperation.
3. **Pass.** Passing doesn't lock you out; you may act again on a later turn.

**Commitment.** Once you've put cards into a pot, you are **committed** to it: you can add more to *that* pot, but you can't put anything into another pot. **Switching:** only if you are the **only** contributor of your pot. Then you move your whole commitment to another route (opening or joining), and your old pot disappears.

**Capacity.** Your total commitment can never exceed what you can actually pay **for that route's type** (matching mounts, boats at 2 each, flyers/airships as jokers with their gold, translators). The UI only offers amounts you can pay.

**End.** Bidding ends when **every player passes in a row** with no change, i.e. a full lap of passes after the last contribution.

**Resolution.** The leading pot wins. **Every contributor pays their own share** with their own cards (overpay allowed when exact change is impossible). The **largest contributor** becomes the new leader (tie → whoever contributed to that pot first) and resolves movement choices (e.g. "press on"). Contributors to losing pots pay **nothing**.

**Special cards in shared bidding:**
- **Final word (Ovetos):** the player who just contributed may play it if their pot's **total is ≥ 4**. Bidding ends immediately and that pot wins.
- **Hex (Juju):** play on any player. They can't act for the rest of this bidding, but **their existing contribution stays** in its pot (and they pay it if that pot wins).

**Table talk is part of the game.** Players negotiate on voice chat; the game must make it effortless to *see* and *act*:
- On the map: every pot's route is highlighted, with its **total** and **coloured chips/avatars per contributor**, and the leading pot is clearly marked.
- A bidding panel (side panel, not over the map) lists the pots: route, path type icon, total, contributors and their amounts; buttons "Back this +1/+2…", "Open pot on…", "Pass".
- Show whose turn it is, and how many passes in a row are left before bidding closes.
- Log lines like "Uma backs the sea pot to Gull Point (+2, total 4)".

**Bots:** back pots heading to sites where they hold treasure/destiny value, oppose (back a rival pot or open one) when the leading pot goes to their curse, and otherwise pass. Simple is fine; the point is that sandbox games show cooperation happening.

**Classic bidding (lobby option, off by default):** one bid at a time, each must be strictly higher, only the winner pays (the printed base rule).

**Payment:**
| Card (original → ours) | Pays for | Value | Extra cost |
|---|---|---|---|
| Yak → mountain mount | mountain paths | 1 | – |
| Kamel → sand mount | sand paths | 1 | – |
| Gonogo → jungle mount | jungle paths | 1 | – |
| Kayak → boat | any water path (river/lake/sea) | 2 | – |
| Drako → small flyer | air travel, **or joker** on any path | 2 | 1 gold each |
| Zeppelin → airship | air travel, **or joker** on any path | 5 | 3 gold each |

- **Air travel** (to any site on the map) can be paid **only** with small flyers/airships. It can't be a 0 bid.
- On a normal path, the bid is paid with that path's card type, optionally topped up with flyers/airships as jokers (paying their gold).
- **Shaman → "translator"**: played while paying, converts **any number of identical land mounts** (mountain/sand/jungle) into another land type. Doesn't affect boats or flyers.
- Overpaying is allowed if exact change is impossible (e.g. bid 3 on water with two boats = 4). 🟡 Implied by the examples. Confirm in playtest.

**Special cards during bidding:** see 5.1 (Final word, Hex), which covers shared bidding.

### 5.2 Moving
- Move the expedition to the destination. The expedition normally stops at the **first site** along the path (except rivers, see §3, and air travel).
- Place the **lowest-numbered remaining exploration marker** on the site, including revisits (a site can collect several). Base camp gets no marker.
- **Sangaia → "press on"**: **any** player may play it during movement. The expedition **doesn't stop** at the intended site; the leader immediately continues along **another path of the same type** (all water counts as one type) to the next site. No marker on the skipped site. If no such path exists, it can't be played. With air travel, the leader picks any neighbour of the original destination.
- Each time the expedition travels by sea, place a sea token (max 2). This only feeds one destiny.
- **Blockers:** the land blocker sits on a land path, and the water blocker on a water path. A blocked path **can't be bid on or travelled**.

### 5.3 Curses
- Everyone holding a **curse for this site must reveal it** (face up, counts negative at the end).

### 5.4 Treasures
- Anyone holding treasures for this site **may** reveal them (all at once is fine). They count at the end.
- **Bonus**: play together with a treasure; **+3**, but only if the bonus card's treasure symbol matches the treasure. 🔧 We'll use 3–4 treasure symbols.
- **Bongo → "detour"**: discard to score **one treasure from a neighbouring site** (connected by land/river/lake, **not sea**).
- A treasure received for the **current site or an already-visited site** can't be played until the expedition **comes back** there later.

### 5.5 News (only when the special markers are placed: moves 4 and 9)
- Move 4: everyone draws **2 treasures, keeps 1**.
- Move 9: everyone draws **3 treasures, keeps 2**.
- Discards go to the bottom of the treasure deck (shuffled).

### 5.6 Drawing adventure cards
- Starting with the leader, clockwise: each player takes **1 free card** (from the face-up row or the deck top). Refill the row immediately.
- Then, in the same order, each may **buy 1 more for 1 gold**.
- **Event (bolt) cards are never kept**: when drawn, discard and resolve immediately. **The event counts as that draw; no replacement card** ✋ (confirmed from Pāvels's memory). A bought second draw that turns out to be an event is likewise just the event.
- Deck empty → shuffle the discard pile.
- **House rule 🔧✋: stale face-up row.** If all 4 face-up cards are the **same type**, discard the row and deal 4 new ones (repeat if needed, max 3 times). The original rule is unknown; Pāvels saw 4 identical cards sit there for 9 rounds in a test, which kills the choice.
- After drawing: hand limit **10 adventure cards** (goal cards don't count), discard down.

### 5.7 Event cards (bolt) ✅
| Original → ours | Effect |
|---|---|
| Makaks → thieving monkeys | Take a **random adventure card** from a player of your choice. |
| Marabout → shady trader | Take a **random treasure card** from a player of your choice. |
| Bigfoot → land beast | Place/move the land blocker onto any land path (mountain/sand/jungle). |
| Leviathan → sea beast | Place/move the water blocker onto any water path. |
| Antik → old map | Draw 2 treasures, keep 1, the other to the bottom of the deck. |
| Istwa → book of fate | Draw a destiny; either swap it with yours or discard it (bottom of deck). |
| Samedi → curse-giver | Choose **2 players**; each draws a curse card. |
| Panda → clumsy panda | Choose **2 players (may include yourself)**; each discards **3 adventure cards of their choice**. |
| Diawas → storm | Shuffle deck + face-up row + discard pile (+ this card) together, deal a new row of 4, then you take one. |

### 5.8 End & scoring ✅
- The game ends after the round in which the **16th marker** is placed (finish that round).
- Score: **gold left** (1 each) + **revealed treasures** + **bonus cards** (+3 each) + **destiny** − **revealed curses**.
- Unplayed treasures in hand score nothing. 🟡 Unrevealed curses also cost nothing.
- Highest total wins. 🔧 Tie-break: more gold left.

### Cooperative bidding
Now the core rule, see 5.1.

## 6. Adventure deck: 112 cards, 21 types 🔧 (counts are our estimate)
The original per-type counts aren't public. Start with this, then tune by bot simulation (target: an average winning bid of ~3–5, all four land/water types useful, flyers scarce):

| Type | Count | | Type | Count |
|---|---|---|---|---|
| Mountain mount | 18 | | Final word (Ovetos) | 3 |
| Sand mount | 18 | | Hex (Juju) | 4 |
| Jungle mount | 18 | | Press on (Sangaia) | 3 |
| Boat | 16 | | Bonus (+3, by symbol) | 6 |
| Small flyer | 6 | | Detour (Bongo) | 3 |
| Airship | 4 ✋ | | 9 event cards | 1 each = 9 |
| Translator (Shaman) | 4 | | **Total** | **112** |

✋ = from Pāvels's memory: 3–4 airships in the deck, and a couple of them actually got used per game. So they're rare but not mythical. (Bonus reduced 8→6; boats 14→16 to fix an arithmetic error. Check: 3×18 + 16 + 6 + 4 + 4 + 3 + 4 + 3 + 6 + 3 + 9 = 112.)

*Pāvels: if you remember the deck feeling different (e.g. more boats, fewer bonuses), say so and we'll change it.*

## 7. Goal cards for our map 🔧
Build them for our own 18 sites, following the original's structure:
- **Starting treasures (18):** 1 per site, values **5–8** 🔧.
- **Standard treasures (54):** 3 per site, values **2–8** 🔧, with each card carrying one of 3–4 treasure symbols (for Bonus).
- **Curses (18):** 1 per site, values **−3 to −8** 🔧.
- **Design rule:** easy-to-reach sites (near base camp, many paths) get lower treasure values and harsher curses. Remote ones get higher treasures.

## 8. Destinies (22) 🔧 (our set, modelled on the original's kinds)
Kinds confirmed from the original (🟡 fragments of the official reference + reviews):
- **Visit a set of named sites**: e.g. "all 5 of these sites → 18 points"; partial credit per site.
- **Visit all sites of a terrain**: "all 4 mountain sites / all desert sites → 18".
- **Avoid sites**: "never stop at these 3 central sites → 20; otherwise 5 per one never visited".
- **Breadth**: "the expedition explored 16 different sites → 20–24 points".
- **Final position**: "the expedition **ends** at site X → 16; otherwise 16 − 4 × distance (in sites)".
- **Collector**: "4 points per [flyer / jungle mount / sand mount…] card in your hand at the end".
- **Sea**: tied to the first two sea voyages (the sea tokens), e.g. "no sea travel at all → big points", or "both sea tokens placed".
- **Visit each of the 4 corner sites / the highest sites / riverside sites**, etc.

Our 22: write them for our map using these kinds. Aim for max values **16–24**, and make sure every destiny is achievable but conflicts with at least one other destiny (that's where the bidding tension comes from).

## 9. Online-specific decisions
- Bidding is turn-based (clockwise), so it fits our host-authoritative model exactly like the other games.
- **Hidden info:** hands, treasures, curses, destiny. **Public:** number of cards in each hand, gold amounts, revealed treasures/curses, markers, blockers, face-up row.
- **Reactions** ("press on" can be played by anyone during movement; treasure/curse reveal): after each move, open a short **response window** (e.g. 10 s or "everyone clicked done"). Curses auto-reveal. Treasures default to auto-play with an option to hold (holding can matter for Detour/Bonus timing).
- Use `shared/net.js` + `games.json` from day one; follow the "New game checklist" in CLAUDE.md.

## 10. Milestones (each leaves a playable game)
**Update after the M1 playtest:** do **shared bidding (5.1) + the UI rules in CLAUDE.md** before anything else in M2. It changes the bidding engine, the bots and the UI, and everything after builds on it.
1. Map + base camp, bidding with the 4 mount types + boats, payment, movement incl. rivers, markers/timer, starting treasures + curses + standard treasures + News, gold, scoring. (No special cards, no destinies.)
2. Destinies (all 22), flyers/airships + air travel, Translator.
3. Special cards: Final word, Hex, Press on, Bonus, Detour, plus the 9 event cards and the two blockers.
4. Polish: in-game card reference, sounds, rematch, bot for `?sandbox`, tune deck counts by simulation.

## Open questions for Pāvels (from memory, during playtest)
1. ~~Replacement draw after an event card?~~ Answered: no, the event is your draw (§5.6).
2. Could you overpay a bid when exact payment wasn't possible?
3. ~~How often did airships show up?~~ Answered: 3–4 in the deck, a couple used per game (§6).
4. Did treasure cards have symbols for Bonus matching, or did a bonus work with any treasure?

## Sources
- Rules summaries: rulespal.com/isla-dorada/rulebook; lehi-innovation.github.io/boardgame-rules/rules/isla-dorada/
- French rulebook (component counts): jeuxavolonte.asso.fr/regles/isla_dorada.pdf
- Destiny examples and event cards: fragments of the official FFG card reference (images-cdn.fantasyflightgames.com/ffg_content/isla-dorada/isla-dorada-reference.pdf, not fully readable); home.gamer.com.tw/creationDetail.php?sn=1593243
- Reviews: opinionatedgamers.com (2011), orderofgamers.com, craycraygames.com, rpg.net
