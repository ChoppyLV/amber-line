// Chess, 2 players, complete FIDE laws. Pure, host-authoritative engine on shared/core.js. Nothing is hidden.
//
// Rules: all piece moves; castling both sides (king and rook unmoved, squares between empty, the king not in check,
// not passing through or landing on an attacked square; rights lost for good when the king or that rook moves or the
// rook is captured); en passant only right after the two-square pawn move; promotion to Q/R/B/N; no move may leave
// your own king in check (pins, en passant uncovering a check along the rank). End: checkmate; draws by stalemate,
// insufficient material (no pawns/rooks/queens and at most one minor piece, or only bishops all on one square colour:
// covers K v K, K+B v K, K+N v K, K+B v K+B same colour), threefold repetition (same pieces, side to move, castling
// rights, and en passant only when an en passant capture is actually legal), the 50-move rule (100 plies without a
// pawn move or capture), agreement (offer / accept / decline); resignation. Repetition and the 50-move rule end the
// game automatically, as on the big chess sites. Clocks (lobby option): run from White's first move, increment after
// each move; out of time loses, unless the opponent has only a king, or a king and one bishop or knight → draw.
//
// Clocks are host-authoritative: every move/flag action carries `at` (ms, the host's clock). The page stamps it on the
// host before the action is applied and recorded (games/chess/src/ui.js), so seed + actions still replay exactly. If an
// action has no `at` while a clock runs, the engine stamps Date.now() into it.
//
// Board inside the engine: 0x88 (sq = rank * 16 + file, a1 = 0), pieces as ints: type 1..6 (P N B R Q K) | 8 for black.
// Actions: {type:'move', from:'e2', to:'e4', promo:'q'|'r'|'b'|'n'}, {type:'resign'}, {type:'offerDraw'},
// {type:'acceptDraw'}, {type:'declineDraw'}, {type:'flag'} (claim the opponent's clock ran out).
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2;
  const CLOCKS = { none: null, '5+3': [5, 3], '10+0': [10, 0], '15+10': [15, 10], '30+0': [30, 0] };
  const OPTIONS = [{ key: 'clock', label: 'Clock', def: 'none', values: [
    ['none', 'No clock', 'take your time'], ['5+3', '5 + 3', '5 min, +3 s a move'], ['10+0', '10 + 0', '10 min each'],
    ['15+10', '15 + 10', '15 min, +10 s a move'], ['30+0', '30 + 0', '30 min each']] }];
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  // ---------------- position: 0x88 board, move generation, make / unmake ----------------
  const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6, BLACK = 8;
  const EP = 1, CASTLE = 2, DOUBLE = 4;
  const LETTER = ' PNBRQK';
  const KN = [33, 31, 18, 14, -33, -31, -18, -14], KG = [1, -1, 16, -16, 15, 17, -15, -17];
  const DIAG = [15, 17, -15, -17], ORTH = [1, -1, 16, -16];
  // castling rights: 1 = K (white short), 2 = Q, 4 = k, 8 = q; a move from/to a square keeps rights & MASK[sq]
  const MASK = new Array(128).fill(15);
  MASK[0x04] = 15 & ~3; MASK[0x00] = 15 & ~2; MASK[0x07] = 15 & ~1;
  MASK[0x74] = 15 & ~12; MASK[0x70] = 15 & ~8; MASK[0x77] = 15 & ~4;
  const sqName = s => 'abcdefgh'[s & 7] + ((s >> 4) + 1);
  const sqOf = n => typeof n === 'string' && /^[a-h][1-8]$/.test(n) ? (+n[1] - 1) * 16 + 'abcdefgh'.indexOf(n[0]) : -1;
  const typeOf = v => v & 7, colorOf = v => v & 8;

  function fromFen(fen) {
    const f = String(fen).trim().split(/\s+/), b = new Array(128).fill(0), pos = { b, side: 0, castle: 0, ep: -1, half: 0, full: 1, king: [-1, -1] };
    let r = 7, x = 0;
    for (const ch of f[0]) {
      if (ch === '/') { r--; x = 0; continue; }
      if (/\d/.test(ch)) { x += +ch; continue; }
      const t = ' pnbrqk'.indexOf(ch.toLowerCase()); if (t <= 0) throw new Error('Bad FEN');
      const v = t | (ch === ch.toLowerCase() ? BLACK : 0), s = r * 16 + x; b[s] = v; if (t === K) pos.king[v & 8 ? 1 : 0] = s; x++;
    }
    pos.side = f[1] === 'b' ? BLACK : 0;
    for (const ch of f[2] || '-') pos.castle |= { K: 1, Q: 2, k: 4, q: 8 }[ch] || 0;
    pos.ep = f[3] && f[3] !== '-' ? sqOf(f[3]) : -1;
    pos.half = +(f[4] || 0); pos.full = +(f[5] || 1);
    return pos;
  }
  function placement(pos) {
    let s = '';
    for (let r = 7; r >= 0; r--) {
      let e = 0;
      for (let x = 0; x < 8; x++) { const v = pos.b[r * 16 + x]; if (!v) { e++; continue; } if (e) { s += e; e = 0; } const l = LETTER[typeOf(v)]; s += v & 8 ? l.toLowerCase() : l; }
      if (e) s += e; if (r) s += '/';
    }
    return s;
  }
  const castleStr = c => (c & 1 ? 'K' : '') + (c & 2 ? 'Q' : '') + (c & 4 ? 'k' : '') + (c & 8 ? 'q' : '') || '-';
  const toFen = pos => `${placement(pos)} ${pos.side ? 'b' : 'w'} ${castleStr(pos.castle)} ${pos.ep >= 0 ? sqName(pos.ep) : '-'} ${pos.half} ${pos.full}`;

  // is square s attacked by colour `by` (0 / 8)?
  function attacked(pos, s, by) {
    const b = pos.b;
    const pawn = P | by, pf = by ? 16 : -16;           // a white pawn attacking s stands on s-15 / s-17
    for (const d of [pf - 1, pf + 1]) { const t = s + d; if (!(t & 0x88) && b[t] === pawn) return true; }
    for (const d of KN) { const t = s + d; if (!(t & 0x88) && b[t] === (N | by)) return true; }
    for (const d of KG) { const t = s + d; if (!(t & 0x88) && b[t] === (K | by)) return true; }
    for (const d of DIAG) for (let t = s + d; !(t & 0x88); t += d) { const v = b[t]; if (v) { if (v === (B | by) || v === (Q | by)) return true; break; } }
    for (const d of ORTH) for (let t = s + d; !(t & 0x88); t += d) { const v = b[t]; if (v) { if (v === (R | by) || v === (Q | by)) return true; break; } }
    return false;
  }
  const inCheck = pos => attacked(pos, pos.king[pos.side ? 1 : 0], pos.side ^ BLACK);

  // pseudo-legal moves (castling already checked for check / passing squares): [{f, t, p, c, pr, fl}]
  function pseudo(pos, out, capturesOnly) {
    const b = pos.b, me = pos.side, op = me ^ BLACK;
    const add = (f, t, p, c, pr, fl) => out.push({ f, t, p, c, pr, fl });
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const v = b[s]; if (!v || colorOf(v) !== me) continue;
      const ty = typeOf(v);
      if (ty === P) {
        const up = me ? -16 : 16, r = s >> 4, last = me ? 0 : 7, startR = me ? 6 : 1;
        const pushes = (f, t, c, fl) => { if ((t >> 4) === last) for (const pr of [Q, R, B, N]) add(f, t, v, c, pr, fl); else add(f, t, v, c, 0, fl); };
        const t1 = s + up;
        if (!capturesOnly && !(t1 & 0x88) && !b[t1]) {
          pushes(s, t1, 0, 0);
          const t2 = t1 + up; if (r === startR && !b[t2]) add(s, t2, v, 0, 0, DOUBLE);
        } else if (capturesOnly && !(t1 & 0x88) && !b[t1] && (t1 >> 4) === last) pushes(s, t1, 0, 0);   // promotions count as noisy
        for (const d of [up - 1, up + 1]) {
          const t = s + d; if (t & 0x88) continue;
          if (b[t] && colorOf(b[t]) === op) pushes(s, t, b[t], 0);
          else if (t === pos.ep) add(s, t, v, P | op, 0, EP);
        }
      } else if (ty === N || ty === K) {
        for (const d of ty === N ? KN : KG) { const t = s + d; if (t & 0x88) continue; const c = b[t]; if (c && colorOf(c) === me) continue; if (capturesOnly && !c) continue; add(s, t, v, c, 0, 0); }
        if (ty === K && !capturesOnly) {
          const home = me ? 0x74 : 0x04;
          if (s === home && pos.castle && !attacked(pos, s, op)) {
            const kBit = me ? 4 : 1, qBit = me ? 8 : 2;
            if (pos.castle & kBit && !b[s + 1] && !b[s + 2] && b[s + 3] === (R | me) && !attacked(pos, s + 1, op) && !attacked(pos, s + 2, op)) add(s, s + 2, v, 0, 0, CASTLE);
            if (pos.castle & qBit && !b[s - 1] && !b[s - 2] && !b[s - 3] && b[s - 4] === (R | me) && !attacked(pos, s - 1, op) && !attacked(pos, s - 2, op)) add(s, s - 2, v, 0, 0, CASTLE);
          }
        }
      } else {
        const dirs = ty === B ? DIAG : ty === R ? ORTH : KG;
        for (const d of dirs) for (let t = s + d; !(t & 0x88); t += d) {
          const c = b[t];
          if (c) { if (colorOf(c) === op) add(s, t, v, c, 0, 0); break; }
          if (!capturesOnly) add(s, t, v, 0, 0, 0);
        }
      }
    }
    return out;
  }
  function make(pos, m) {
    const b = pos.b, me = pos.side, u = { castle: pos.castle, ep: pos.ep, half: pos.half };
    b[m.f] = 0; b[m.t] = m.pr ? (m.pr | me) : m.p;
    if (m.fl & EP) b[m.t + (me ? 16 : -16)] = 0;
    if (m.fl & CASTLE) { if (m.t > m.f) { b[m.f + 1] = b[m.f + 3]; b[m.f + 3] = 0; } else { b[m.f - 1] = b[m.f - 4]; b[m.f - 4] = 0; } }
    if (typeOf(m.p) === K) pos.king[me ? 1 : 0] = m.t;
    pos.castle &= MASK[m.f] & MASK[m.t];
    pos.ep = m.fl & DOUBLE ? (m.f + m.t) >> 1 : -1;
    pos.half = typeOf(m.p) === P || m.c ? 0 : pos.half + 1;
    if (me) pos.full++;
    pos.side = me ^ BLACK;
    return u;
  }
  function unmake(pos, m, u) {
    const b = pos.b, me = pos.side ^ BLACK;
    pos.side = me; if (me) pos.full--;
    pos.castle = u.castle; pos.ep = u.ep; pos.half = u.half;
    b[m.f] = m.p; b[m.t] = m.fl & EP ? 0 : m.c;
    if (m.fl & EP) b[m.t + (me ? 16 : -16)] = m.c;
    if (m.fl & CASTLE) { if (m.t > m.f) { b[m.f + 3] = b[m.f + 1]; b[m.f + 1] = 0; } else { b[m.f - 4] = b[m.f - 1]; b[m.f - 1] = 0; } }
    if (typeOf(m.p) === K) pos.king[me ? 1 : 0] = m.f;
  }
  // legal = pseudo-legal moves that don't leave the mover's king attacked (pins, en passant along the rank, …)
  function legal(pos, capturesOnly) {
    const ps = pseudo(pos, [], capturesOnly), out = [], me = pos.side, ki = me ? 1 : 0;
    for (const m of ps) { const u = make(pos, m); if (!attacked(pos, pos.king[ki], me ^ BLACK)) out.push(m); unmake(pos, m, u); }
    return out;
  }
  function perft(pos, d) {
    if (d === 0) return 1;
    const ms = legal(pos); if (d === 1) return ms.length;
    let n = 0; for (const m of ms) { const u = make(pos, m); n += perft(pos, d - 1); unmake(pos, m, u); }
    return n;
  }
  // dead position (as above): no pawns, rooks or queens, and either at most one minor piece or only bishops on one colour
  function insufficient(pos) {
    let minors = 0, knights = 0; const shades = new Set();
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const t = typeOf(pos.b[s]); if (!pos.b[s] || t === K) continue;
      if (t === P || t === R || t === Q) return false;
      minors++; if (t === N) knights++; else shades.add(((s >> 4) + (s & 7)) & 1);
    }
    return minors <= 1 || (knights === 0 && shades.size === 1);
  }
  // can colour c still mate at all? (for a timeout: only a king, or a king and one bishop or knight → no)
  function canMate(pos, c) {
    let n = 0;
    for (let s = 0; s < 128; s++) { if (s & 0x88) { s += 7; continue; } const v = pos.b[s]; if (!v || colorOf(v) !== c || typeOf(v) === K) continue; const t = typeOf(v); if (t === P || t === R || t === Q) return true; n++; }
    return n >= 2;
  }
  // position key for repetitions: pieces, side, castling rights, and the en passant square only if a capture there is legal
  function repKey(pos) {
    const epOk = pos.ep >= 0 && legal(pos).some(m => m.fl & EP);
    return placement(pos) + ' ' + (pos.side ? 'b' : 'w') + ' ' + castleStr(pos.castle) + ' ' + (epOk ? sqName(pos.ep) : '-');
  }
  // standard algebraic notation of a legal move m in pos (before it is made), with + / #
  function san(pos, m, all) {
    all = all || legal(pos);
    let s;
    if (m.fl & CASTLE) s = m.t > m.f ? 'O-O' : 'O-O-O';
    else {
      const ty = typeOf(m.p), cap = m.c ? 'x' : '';
      if (ty === P) s = (cap ? 'abcdefgh'[m.f & 7] + 'x' : '') + sqName(m.t) + (m.pr ? '=' + LETTER[m.pr] : '');
      else {
        const rivals = all.filter(o => o !== m && o.p === m.p && o.t === m.t && o.f !== m.f);
        let dis = '';
        if (rivals.length) {
          if (!rivals.some(o => (o.f & 7) === (m.f & 7))) dis = 'abcdefgh'[m.f & 7];
          else if (!rivals.some(o => (o.f >> 4) === (m.f >> 4))) dis = String((m.f >> 4) + 1);
          else dis = sqName(m.f);
        }
        s = LETTER[ty] + dis + cap + sqName(m.t);
      }
    }
    const u = make(pos, m);
    if (inCheck(pos)) s += legal(pos).length ? '+' : '#';
    unmake(pos, m, u);
    return s;
  }

  // ---------------- the game ----------------
  // bot difficulty (Bot plays them; the host picks one per bot in the lobby). elo = approximate, measured by
  // games/chess/tests/ladder.js (npm run report:chess) — always shown with "≈".
  const BOT_LEVELS = [{ id: 'beginner', label: 'Beginner', elo: 300 }, { id: 'casual', label: 'Casual', elo: 600 }, { id: 'club', label: 'Club', elo: 1000 }, { id: 'strong', label: 'Strong', elo: 1400 }];
  const BOT_DEFAULT = 'casual';
  const newGame = options => C.base(OPTIONS, options, { fen: START_FEN, white: 0, keys: [], hist: [], last: null, captured: { w: [], b: [] }, drawOffer: null, clock: null, reason: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);
  const colourOf = (g, i) => i === g.white ? 'w' : 'b';
  const seatOf = (g, c) => c === 'w' ? g.white : 1 - g.white;
  const turnOf = g => g.fen.split(' ')[1];
  const actors = g => g.phase === 'play' ? [g.players[seatOf(g, turnOf(g))].id] : [];

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Chess needs 2 players');
    C.seedGame(g, seed);
    g.white = C.randInt(g, 2); g.fen = START_FEN; g.phase = 'play';
    g.keys = [repKey(fromFen(START_FEN))]; g.hist = []; g.last = null; g.captured = { w: [], b: [] }; g.drawOffer = null; g.reason = null;
    const tc = CLOCKS[g.options.clock];
    g.clock = tc ? { w: tc[0] * 60000, b: tc[0] * 60000, inc: tc[1] * 1000, since: null } : null;
    C.log(g, `${g.players[g.white].name} plays white, ${g.players[1 - g.white].name} black.`);
  }
  // time left for colour c at host time `at` (the side to move loses time since the last move; the clock starts with White's first move)
  function timeLeft(g, c, at) {
    const k = g.clock; if (!k) return null;
    return k.since !== null && turnOf(g) === c && g.phase === 'play' ? k[c] - (at - k.since) : k[c];
  }
  const RESULT = { checkmate: 'checkmate', resign: 'resignation', timeout: 'time', stalemate: 'stalemate', insufficient: 'insufficient material', repetition: 'threefold repetition', fifty: 'the 50-move rule', agreement: 'agreement', timeoutDraw: 'timeout vs insufficient material' };
  function finish(g, winnerColour, reason) {
    g.phase = 'over'; g.reason = reason; g.drawOffer = null;
    const w = winnerColour ? seatOf(g, winnerColour) : -1;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: w < 0 ? 1 : i === w ? 1 : 2, score: w < 0 ? 0.5 : i === w ? 1 : 0, detail: colourOf(g, i) === 'w' ? 'white' : 'black' }))
      .sort((a, b) => a.place - b.place || (a.detail === 'white' ? -1 : 1));
    g.winner = w < 0 ? null : g.players[w].id;
    g.resultText = w < 0 ? `Draw by ${RESULT[reason]}.` : `${g.players[w].name} wins by ${RESULT[reason]}.`;
    C.log(g, g.resultText);
  }
  const pgnResult = g => g.phase !== 'over' ? '*' : !g.winner ? '1/2-1/2' : colourOf(g, g.players.findIndex(p => p.id === g.winner)) === 'w' ? '1-0' : '0-1';
  function stamp(g, a) { if (g.clock && typeof a.at !== 'number') a.at = Date.now(); return a.at; }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer, { ids: BOT_LEVELS.map(l => l.id), def: BOT_DEFAULT })) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    if (!a || typeof a !== 'object') throw new Error('Bad action');
    const p = C.player(g, pid), i = g.players.indexOf(p), me = colourOf(g, i), opp = me === 'w' ? 'b' : 'w', turn = turnOf(g);
    if (a.type === 'resign') { finish(g, opp, 'resign'); C.log(g, `${p.name} resigned.`); g.seq++; return; }
    if (a.type === 'offerDraw') {
      if (g.drawOffer) throw new Error(g.drawOffer === me ? 'You already offered a draw' : 'Your opponent offered a draw: accept or decline it');
      g.drawOffer = me; C.log(g, `${p.name} offers a draw.`); g.seq++; return;
    }
    if (a.type === 'acceptDraw') { if (g.drawOffer !== opp) throw new Error('No draw offer to accept'); C.log(g, `${p.name} accepts the draw.`); finish(g, null, 'agreement'); g.seq++; return; }
    if (a.type === 'declineDraw') { if (g.drawOffer !== opp) throw new Error('No draw offer to decline'); g.drawOffer = null; C.log(g, `${p.name} declines the draw.`); g.seq++; return; }
    if (a.type === 'flag') {
      const at = stamp(g, a), left = timeLeft(g, turn, at);
      if (left === null || left > 0) throw new Error('No clock has run out');
      flagFall(g, turn); g.seq++; return;
    }
    if (a.type !== 'move') throw new Error('Make a move');
    if (me !== turn) throw new Error('Not your turn');
    const pos = fromFen(g.fen), all = legal(pos);
    const f = sqOf(a.from), t = sqOf(a.to), pr = a.promo ? ' pnbrq'.indexOf(String(a.promo).toLowerCase()) : 0;
    const m = all.find(x => x.f === f && x.t === t && (x.pr || 0) === (pr > 1 ? pr : 0));
    if (!m) throw new Error(all.some(x => x.f === f && x.t === t) ? 'Choose a piece to promote to' : 'Not a legal move');
    // the clock: the mover's time runs out before the move counts → lost on time
    if (g.clock) {
      const at = stamp(g, a);
      if (g.clock.since !== null) {
        const left = g.clock[me] - (at - g.clock.since);
        if (left <= 0) { g.clock[me] = 0; flagFall(g, me); g.seq++; return; }
        g.clock[me] = left + g.clock.inc;
      }
      g.clock.since = at;
    }
    const s = san(pos, m, all);
    make(pos, m);
    g.fen = toFen(pos);
    if (m.c) g.captured[me].push(LETTER[typeOf(m.c)].toLowerCase());
    g.last = { from: sqName(m.f), to: sqName(m.t) };
    g.hist.push({ san: s, ep: !!(m.fl & EP), from: g.last.from, to: g.last.to });
    if (g.drawOffer === opp) { g.drawOffer = null; }           // moving instead of accepting declines the offer
    g.keys.push(repKey(pos));
    C.log(g, `${p.name}: ${Math.ceil(g.hist.length / 2)}.${g.hist.length % 2 ? '' : '..'} ${s}${m.fl & EP ? ' e.p.' : ''}`);
    const replies = legal(pos);
    if (!replies.length) finish(g, inCheck(pos) ? me : null, inCheck(pos) ? 'checkmate' : 'stalemate');
    else if (insufficient(pos)) finish(g, null, 'insufficient');
    else if (g.keys.filter(k => k === g.keys[g.keys.length - 1]).length >= 3) finish(g, null, 'repetition');
    else if (pos.half >= 100) finish(g, null, 'fifty');
    g.seq++;
  }
  // colour c ran out of time: lost, unless the opponent can't mate with what they have
  function flagFall(g, c) {
    if (g.clock) g.clock[c] = 0;
    const pos = fromFen(g.fen), opp = c === 'w' ? 'b' : 'w';
    C.log(g, `${g.players[seatOf(g, c)].name} ran out of time.`);
    if (canMate(pos, opp === 'w' ? 0 : BLACK)) finish(g, opp, 'timeout'); else finish(g, null, 'timeoutDraw');
  }

  // the board for views: 64 entries, a1 = 0 … h8 = 63, 'wK' / 'bp'-style ('' = empty)
  function boardOf(pos) {
    const out = [];
    for (let r = 0; r < 8; r++) for (let x = 0; x < 8; x++) { const v = pos.b[r * 16 + x]; out.push(v ? (v & 8 ? 'b' : 'w') + LETTER[typeOf(v)] : ''); }
    return out;
  }
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid), pos = fromFen(g.fen), turn = turnOf(g);
    const myColour = me >= 0 && g.phase !== 'lobby' ? colourOf(g, me) : null;
    const moves = g.phase === 'play' && myColour === turn ? legal(pos).map(m => ({ from: sqName(m.f), to: sqName(m.t), promo: m.pr ? LETTER[m.pr].toLowerCase() : undefined })) : null;
    const board = boardOf(pos), mat = c => board.reduce((s, v) => s + (v && v[0] === c ? VALUE[v[1].toLowerCase()] || 0 : 0), 0);
    const now = Date.now();
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText, reason: g.reason,
      actors: actors(g), board, turn, fen: g.fen, myColour, moves, last: g.last, hist: g.hist, captured: g.captured, material: { w: mat('w'), b: mat('b') },
      check: g.phase !== 'lobby' && inCheck(pos) ? sqName(pos.king[pos.side ? 1 : 0]) : null, drawOffer: g.drawOffer,
      clock: g.clock ? { w: timeLeft(g, 'w', now), b: timeLeft(g, 'b', now), inc: g.clock.inc, running: g.phase === 'play' && g.clock.since !== null ? turn : null } : null,
      pgnResult: pgnResult(g),
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: g.phase !== 'lobby' ? colourOf(g, i) : null })),
    };
  }
  // PGN of a finished (or running) game, from a view or the game state
  function pgn(v, meta) {
    meta = meta || {};
    const wp = v.players.find(p => p.colour === 'w') || {}, bp = v.players.find(p => p.colour === 'b') || {};
    const q = s => String(s == null ? '?' : s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const tc = v.options && CLOCKS[v.options.clock] ? CLOCKS[v.options.clock][0] * 60 + '+' + CLOCKS[v.options.clock][1] : '-';
    const term = { checkmate: 'normal', resign: 'normal', stalemate: 'normal', insufficient: 'normal', repetition: 'normal', fifty: 'normal', agreement: 'normal', timeout: 'time forfeit', timeoutDraw: 'time forfeit' }[v.reason] || 'unterminated';
    const tags = [['Event', meta.event || 'Casual game'], ['Site', meta.site || '?'], ['Date', meta.date || '????.??.??'], ['Round', '-'], ['White', wp.name], ['Black', bp.name], ['Result', v.pgnResult], ['TimeControl', tc], ['Termination', term]];
    let body = '', line = '';
    const words = [];
    v.hist.forEach((h, k) => { if (k % 2 === 0) words.push((k / 2 + 1) + '.'); words.push(h.san); });
    words.push(v.pgnResult);
    for (const w of words) { if ((line + ' ' + w).trim().length > 79) { body += line.trim() + '\n'; line = ''; } line += ' ' + w; }
    body += line.trim() + '\n';
    return tags.map(([k, val]) => `[${k} "${q(val)}"]`).join('\n') + '\n\n' + body;
  }

  return { OPTIONS, CLOCKS, BOT_LEVELS, BOT_DEFAULT, MIN_PLAYERS, MAX_PLAYERS, START_FEN, newGame, addPlayer, start, act, view, actors, rematch, timeLeft, pgn,
    // position API (tests, bot)
    P, N, B, R, Q, K, BLACK, EP, CASTLE, DOUBLE, fromFen, toFen, legal, pseudo, make, unmake, perft, attacked, inCheck, insufficient, canMate, repKey, san, sqName, sqOf, typeOf, colorOf };
})();
if (typeof module !== 'undefined') module.exports = Engine;
