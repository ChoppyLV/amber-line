// Standard playing cards (node + browser; pure). Used by every card game's engine and by shared/cardui.js.
// A card is a 2-character code: rank + suit, e.g. 'AS' (ace of spades), 'TD' (ten of diamonds), '6H', 'QC'.
// Ranks low→high: 2 3 4 5 6 7 8 9 T J Q K A.  Suits: S ♠ spades, H ♥ hearts, D ♦ diamonds, C ♣ clubs.
const Cards = (function () {
  'use strict';
  const SUITS = ['S', 'H', 'D', 'C'];
  const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const RANKS36 = RANKS.slice(4);            // 6 7 8 9 T J Q K A
  const RANKS32 = RANKS.slice(5);            // 7 8 9 T J Q K A
  const SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
  const RANK_NAME = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };
  const rank = c => c[0], suit = c => c[1];
  const value = c => RANKS.indexOf(c[0]) + 2;          // 2..14
  const isRed = c => c[1] === 'H' || c[1] === 'D';
  // deck(52) | deck(36) | deck(32): every card once
  function deck(size) {
    const ranks = size === 36 ? RANKS36 : size === 32 ? RANKS32 : RANKS;
    const out = []; for (const s of SUITS) for (const r of ranks) out.push(r + s); return out;
  }
  const label = c => (RANK_NAME[c[0]] || c[0]) + SYM[c[1]];
  const rankLabel = r => RANK_NAME[r] || r;
  // sort a hand: by suit (trump last, optional suit order) then by rank (low→high)
  function sort(cards, opts) {
    opts = opts || {};
    const order = opts.suits || ['S', 'H', 'C', 'D'];      // alternate colours
    const so = s => (s === opts.trump ? 10 : order.indexOf(s));
    return cards.slice().sort((a, b) => opts.byRank ? value(a) - value(b) || so(a[1]) - so(b[1]) : so(a[1]) - so(b[1]) || value(a) - value(b));
  }
  const valid = c => typeof c === 'string' && c.length === 2 && RANKS.includes(c[0]) && SUITS.includes(c[1]);
  return { SUITS, RANKS, RANKS36, RANKS32, SYM, SUIT_NAME, rank, suit, value, isRed, deck, label, rankLabel, sort, valid };
})();
if (typeof module !== 'undefined') module.exports = Cards;
