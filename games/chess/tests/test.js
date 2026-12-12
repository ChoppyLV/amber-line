// Chess: perft against the published numbers (chessprogramming.org "Perft Results"), unit tests for every special
// rule (castling conditions, en passant incl. pins, promotion, every draw, clocks, SAN), PGN, and bot-vs-bot games.
'use strict';
const T = require('../../../shared/testkit.js')('chess');
const { E, B, check, throws } = T;

// ---------------- perft ----------------
const PERFT = [
  ['start', E.START_FEN, [20, 400, 8902, 197281, 4865609]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -', [48, 2039, 97862, 4085603]],
  ['position 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238, 674624]],
  ['position 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467, 422333]],
  ['position 4 mirrored', 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1', [6, 264, 9467, 422333]],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379, 2103487]],
];
for (const [name, fen, ns] of PERFT) {
  const pos = E.fromFen(fen), before = E.toFen(pos);
  ns.forEach((n, d) => { const got = E.perft(pos, d + 1); check(`perft ${name} depth ${d + 1} = ${n}`, got === n, got); });
  check(`perft ${name}: make/unmake leaves the position unchanged`, E.toFen(pos) === before);
}

// ---------------- helpers ----------------
// a running game (no bots: both seats are ours) at a FEN; white = seat 0 ('W'), black = seat 1 ('K')
function game(fen, options) {
  const g = E.newGame(options); E.addPlayer(g, 'W', 'White', 'w'); E.addPlayer(g, 'K', 'Black', 'k'); E.start(g, 1);
  g.white = 0;
  if (fen) { const pos = E.fromFen(fen); g.fen = E.toFen(pos); g.keys = [E.repKey(pos)]; }
  return g;
}
const sans = g => { const pos = E.fromFen(g.fen), all = E.legal(pos); return all.map(m => E.san(pos, m, all)); };
const toMove = g => g.fen.split(' ')[1] === 'w' ? 'W' : 'K';
// play a move by its SAN (as the side to move); `at` for clocked games
function mv(g, s, at) {
  const pos = E.fromFen(g.fen), all = E.legal(pos), m = all.find(x => E.san(pos, x, all).replace(/[+#]$/, '') === s.replace(/[+#]$/, ''));
  if (!m) throw new Error(`no move ${s} in ${g.fen} (${sans(g).join(' ')})`);
  const a = { type: 'move', from: E.sqName(m.f), to: E.sqName(m.t) };
  if (m.pr) a.promo = ' pnbrq'[m.pr];
  if (at !== undefined) a.at = at;
  E.act(g, toMove(g), a);
  return g;
}
const play = (g, list) => { list.split(/\s+/).filter(Boolean).forEach(s => mv(g, s)); return g; };
const has = (g, s) => sans(g).includes(s);

// ---------------- castling ----------------
{
  const F = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  check('castling: both sides when everything is free', has(game(F), 'O-O') && has(game(F), 'O-O-O'));
  check('castling: black too', has(game('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'), 'O-O') && has(game('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'), 'O-O-O'));
  const k = play(game(F), 'Kf1 Kd8 Ke1 Ke8');
  check('castling: the king moved and came back → no castling ever', !has(k, 'O-O') && !has(k, 'O-O-O') && k.fen.split(' ')[2] === '-');
  const r = play(game(F), 'Rh2 Rh7 Rh1 Rh8');
  check('castling: the h-rook moved and came back → only O-O-O', !has(r, 'O-O') && has(r, 'O-O-O') && r.fen.split(' ')[2] === 'Qq');
  const cap = play(game('r3k2r/8/8/8/8/8/6b1/R3K2R b KQkq - 0 1'), 'Bxh1');
  check('castling: the rook was captured → right lost', cap.fen.split(' ')[2] === 'Qkq');
  const back = game('r3k3/8/8/8/8/8/8/R3K1R1 w Qq - 0 1');
  play(back, 'Rh1 Ra7');
  check('castling: another rook arriving on h1 does not bring the right back', !has(back, 'O-O'));
  check('castling: a piece between the king and rook blocks it', !has(game('r3k2r/8/8/8/8/8/8/RN2K2R w KQkq - 0 1'), 'O-O-O') && !has(game('r3k2r/8/8/8/8/8/8/R3KB1R w KQkq - 0 1'), 'O-O'));
  check('castling: not out of check', !has(game('r3k2r/8/8/8/4r3/8/8/R3K2R w KQkq - 0 1'), 'O-O') && !has(game('r3k2r/8/8/8/4r3/8/8/R3K2R w KQkq - 0 1'), 'O-O-O'));
  check('castling: not through an attacked square (f1 / d1)', !has(game('r3k2r/8/8/8/5r2/8/8/R3K2R w KQkq - 0 1'), 'O-O') && !has(game('r3k2r/8/8/8/3r4/8/8/R3K2R w KQkq - 0 1'), 'O-O-O'));
  check('castling: not onto an attacked square (g1 / c1)', !has(game('r3k2r/8/8/8/6r1/8/8/R3K2R w KQkq - 0 1'), 'O-O') && !has(game('r3k2r/8/8/8/2r5/8/8/R3K2R w KQkq - 0 1'), 'O-O-O'));
  check('castling: b1 attacked does not stop O-O-O (only the king\'s squares count)', has(game('r3k2r/8/8/8/1r6/8/8/R3K2R w KQkq - 0 1'), 'O-O-O'));
  check('castling: without the right, even with everything in place', !has(game('r3k2r/8/8/8/8/8/8/R3K2R w Qkq - 0 1'), 'O-O'));
  const c = mv(game(F), 'O-O');
  check('castling: king on g1, rook on f1', c.fen.startsWith('r3k2r/8/8/8/8/8/8/R4RK1 b kq'));
  const cq = mv(game('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1'), 'O-O-O');
  check('castling: black long: king c8, rook d8', cq.fen.startsWith('2kr3r/'));
}

// ---------------- en passant ----------------
{
  const g = play(game('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1'), 'd5');
  check('en passant: right after the two-square move', has(g, 'exd6'));
  mv(g, 'exd6');
  check('en passant: the captured pawn is removed', g.fen.startsWith('4k3/8/3P4/8/8/8/8/4K3 b'));
  check('en passant: noted in the move list', g.hist[g.hist.length - 1].ep === true && g.hist[g.hist.length - 1].san === 'exd6');
  const late = play(game('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1'), 'd5 Kd1 Kd8');
  check('en passant: not one move later', !has(late, 'exd6'));
  // pinned along the rank: capturing would leave both pawns off the rank and the king in check
  const pin = game('8/8/8/KPp4r/8/8/8/7k w - c6 0 1');
  check('en passant: illegal when it uncovers a check along the rank', !has(pin, 'bxc6') && sans(pin).length > 0);
  const diag = game('8/4b3/8/1Pp5/8/K7/8/7k w - c6 0 1');
  check('en passant: illegal when removing the captured pawn uncovers a diagonal check', !has(diag, 'bxc6') && has(diag, 'b6'));
  const savior = game('8/8/8/2k5/1Pp5/8/8/4K3 b - b3 0 1');
  check('en passant: can capture the checking pawn', has(savior, 'cxb3') && sans(savior).every(s => /^K|cxb3/.test(s)));
  const free = game('7k/8/K7/1Pp4r/8/8/8/8 w - c6 0 1');
  check('en passant: legal when nothing is pinned', has(free, 'bxc6'));
}

// ---------------- promotion ----------------
{
  for (const [p, l] of [['q', 'Q'], ['r', 'R'], ['b', 'B'], ['n', 'N']]) {
    const g = game('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
    E.act(g, 'W', { type: 'move', from: 'e7', to: 'e8', promo: p });
    check(`promotion: to ${l}`, g.fen.startsWith(`4${l}3/`), g.fen);
  }
  const g = game('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
  check('promotion: without a choice it is refused', throws(() => E.act(g, 'W', { type: 'move', from: 'e7', to: 'e8' })));
  check('promotion: not to a pawn or king', throws(() => E.act(g, 'W', { type: 'move', from: 'e7', to: 'e8', promo: 'k' })) && throws(() => E.act(g, 'W', { type: 'move', from: 'e7', to: 'e8', promo: 'p' })));
  check('promotion: SAN with check', has(game('k7/4P3/8/8/8/8/8/4K3 w - - 0 1'), 'e8=Q+') && has(game('k7/4P3/8/8/8/8/8/4K3 w - - 0 1'), 'e8=R+') && has(game('k7/4P3/8/8/8/8/8/4K3 w - - 0 1'), 'e8=N'));
  check('promotion: capturing promotion', has(game('3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1'), 'exd8=Q+'));
  const under = game('3k4/4P3/8/8/8/8/8/4K3 w - - 0 1');
  check('promotion: all four pieces offered', ['e8=Q+', 'e8=R+', 'e8=B', 'e8=N'].every(x => has(under, x)), sans(under));
  check('promotion: a knight promotion giving check', has(game('8/4P3/3k4/8/8/8/8/4K3 w - - 0 1'), 'e8=N+'));
  const black = game('4k3/8/8/8/8/8/p7/4K3 b - - 0 1');
  E.act(black, 'K', { type: 'move', from: 'a2', to: 'a1', promo: 'n' });
  check('promotion: black under-promotes', black.fen.includes('/n3K3 w'));
}

// ---------------- check, mate, stalemate ----------------
{
  const s = play(game(), 'e4 e5 Bc4 Nc6 Qh5 Nf6');
  check('SAN: mate gets #', has(s, 'Qxf7#'));
  mv(s, 'Qxf7#');
  check('checkmate ends the game, the mating side wins', s.phase === 'over' && s.reason === 'checkmate' && s.winner === 'W' && s.results[0].id === 'W');
  const f = play(game(), 'f3 e5 g4');
  mv(f, 'Qh4#');
  check('checkmate: black mates (fool\'s mate)', f.phase === 'over' && f.winner === 'K');
  check('SAN: check gets +', has(game('4k3/8/8/8/8/8/8/R3K3 w - - 0 1'), 'Ra8+'));
  check('SAN: a quiet queen mate', has(game('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1'), 'Qf8#'));
  const st2 = game('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1');
  mv(st2, 'Qf7');
  check('stalemate: a draw', st2.phase === 'over' && st2.reason === 'stalemate' && st2.winner === null && st2.results.every(r => r.place === 1 && r.score === 0.5));
  const pinned = game('4k3/8/8/8/8/4r3/4N3/4K3 w - - 0 1');
  check('a pinned piece cannot move', !sans(pinned).some(x => x.startsWith('N')));
  const chk = game('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1');
  check('in check: only moves that get out of it', sans(chk).every(x => x.startsWith('K')) && has(chk, 'Kxe2') && has(chk, 'Kd1'));
  check('the king may not step into check', !has(chk, 'Kd2') && !has(chk, 'Kf2') && !has(game('4k3/8/8/8/8/8/r7/4K3 w - - 0 1'), 'Ke2') && has(game('4k3/8/8/8/8/8/r7/4K3 w - - 0 1'), 'Kd1'));
  check('the king may not capture a defended piece', !has(game('4k3/8/8/8/8/3r4/3r4/4K3 w - - 0 1'), 'Kxd2'));
}

// ---------------- SAN disambiguation ----------------
{
  check('SAN: knights by file (Nbd2)', has(game('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1'), 'Nbd2') && has(game('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1'), 'Nfd2'));
  check('SAN: rooks by rank (R1a3, R5a3)', has(game('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1'), 'R1a3') && has(game('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1'), 'R5a3'));
  check('SAN: rooks on rank 1 by file (Rae1… Rhe1 style: Rad1 / Rfd1)', has(game('6k1/8/8/8/8/8/8/R4RK1 w - - 0 1'), 'Rad1') && has(game('6k1/8/8/8/8/8/8/R4RK1 w - - 0 1'), 'Rfd1'));
  check('SAN: both file and rank when needed (Qh4e1)', has(game('2k5/8/8/8/4Q2Q/8/8/K6Q w - - 0 1'), 'Qh4e1'));
  check('SAN: no disambiguation when only one piece can go', has(game(), 'Nf3') && has(game(), 'e4') && !has(game(), 'Ngf3'));
  check('SAN: a pinned rival is not mentioned (only legal moves count)', has(game('4k3/8/8/8/1b6/8/3N4/4K1N1 w - - 0 1'), 'Nf3'));
  check('SAN: pawn captures name the file', has(game('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1'), 'exd5'));
}

// ---------------- draws ----------------
{
  for (const [fen, name] of [['8/8/8/4k3/8/8/8/4K3 w - - 0 1', 'K v K'], ['8/8/8/4k3/8/8/8/2B1K3 w - - 0 1', 'K+B v K'], ['8/8/8/4k3/8/8/8/1N2K3 w - - 0 1', 'K+N v K'], ['8/8/3b4/4k3/8/8/8/2B1K3 w - - 0 1', 'K+B v K+B same colour']])
    check(`insufficient material: ${name}`, E.insufficient(E.fromFen(fen)));
  for (const [fen, name] of [['8/8/4b3/4k3/8/8/8/2B1K3 w - - 0 1', 'K+B v K+B opposite colours'], ['8/8/8/4k3/8/8/8/1NN1K3 w - - 0 1', 'K+N+N v K'], ['8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', 'K+P v K'], ['8/8/8/4k3/8/8/8/R3K3 w - - 0 1', 'K+R v K'], ['8/8/8/1n2k3/8/8/8/2B1K3 w - - 0 1', 'K+B v K+N']])
    check(`enough material: ${name}`, !E.insufficient(E.fromFen(fen)));
  const ins = game('8/8/8/4k3/8/8/1n6/2B1K3 w - - 0 1');
  mv(ins, 'Bxb2');
  check('insufficient material ends the game as a draw', ins.phase === 'over' && ins.reason === 'insufficient' && !ins.winner);

  const rep = play(game(), 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1');
  check('threefold: not after two repetitions', rep.phase === 'play');
  mv(rep, 'Ng8');
  check('threefold repetition ends the game as a draw', rep.phase === 'over' && rep.reason === 'repetition');

  // castling rights differ: the same placement without the rights is a different position
  const rc = play(game('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), 'Rh2 Rh7 Rh1 Rh8 Rh2 Rh7 Rh1 Rh8');
  // the start placement has now occurred 3 times, but the first time with castling rights KQkq: no draw yet
  check('threefold: the start position with castling rights counts apart (no draw after 3 placements)', rc.phase === 'play');
  play(rc, 'Rh2');
  check('threefold: …not yet', rc.phase === 'play');
  mv(rc, 'Rh7');   // rooks on h2/h7 with rights Qq: 3rd time
  check('threefold: third time with the same rights → draw', rc.phase === 'over' && rc.reason === 'repetition');

  // en passant possible the first time: different position; later occurrences without it count together
  const re = play(game('k7/8/8/8/1p6/8/P7/K7 w - - 0 1'), 'a4');
  check('repetition key: en passant square kept when the capture is legal', /a3$/.test(re.keys[re.keys.length - 1]));
  play(re, 'Kb8 Kb1 Ka8 Ka1 Kb8 Kb1 Ka8 Ka1');
  // the position after a4 has occurred 3 times, but the first time with a legal en passant capture: no draw yet
  check('threefold: the position with a legal en passant capture counted apart', re.phase === 'play');
  mv(re, 'Kb8');
  check('threefold: then a position seen twice before without en passant → draw', re.phase === 'over' && re.reason === 'repetition');
  const noEp = play(game('k7/8/8/8/8/8/P7/K7 w - - 0 1'), 'a4');
  check('repetition key: en passant square ignored when no capture is possible', / -$/.test(noEp.keys[noEp.keys.length - 1]) && noEp.fen.split(' ')[3] === 'a3');
  check('repetition key: en passant counted only if legal (pinned capturer ignored)', E.repKey(E.fromFen('8/8/8/KPp4r/8/8/8/7k w - c6 0 1')).endsWith(' -') && E.repKey(E.fromFen('7k/8/K7/1Pp4r/8/8/8/8 w - c6 0 1')).endsWith(' c6'));

  const fifty = game('4k3/8/8/8/8/8/8/R3K3 w - - 99 80');
  mv(fifty, 'Ra2');
  check('50-move rule: a draw after 100 plies without a pawn move or capture', fifty.phase === 'over' && fifty.reason === 'fifty');
  const fiftyMate = game('k7/8/1K6/8/8/8/8/7R w - - 99 80');
  mv(fiftyMate, 'Rh8#');
  check('50-move rule: a mate on the 100th ply still wins', fiftyMate.phase === 'over' && fiftyMate.reason === 'checkmate');
  const reset = game('4k3/8/8/8/8/8/4P3/R3K3 w - - 98 80');
  mv(reset, 'e4');
  check('50-move rule: a pawn move resets the count', reset.phase === 'play' && reset.fen.split(' ')[4] === '0');

  const ag = game();
  E.act(ag, 'W', { type: 'offerDraw' });
  check('draw offer: shown to both, can\'t be repeated', ag.drawOffer === 'w' && throws(() => E.act(ag, 'W', { type: 'offerDraw' })));
  check('draw offer: the offerer can\'t accept it', throws(() => E.act(ag, 'W', { type: 'acceptDraw' })));
  E.act(ag, 'K', { type: 'declineDraw' });
  check('draw offer: declined', ag.drawOffer === null && ag.phase === 'play');
  mv(ag, 'e4'); E.act(ag, 'W', { type: 'offerDraw' }); mv(ag, 'e5');
  check('draw offer: moving instead declines it', ag.drawOffer === null && ag.phase === 'play');
  E.act(ag, 'K', { type: 'offerDraw' }); E.act(ag, 'W', { type: 'acceptDraw' });
  check('draw by agreement', ag.phase === 'over' && ag.reason === 'agreement' && ag.winner === null && /Draw by agreement/.test(ag.resultText));

  const rs = game(); E.act(rs, 'K', { type: 'resign' });
  check('resign: also when it is not your turn; the other side wins', rs.phase === 'over' && rs.winner === 'W' && rs.reason === 'resign');
}

// ---------------- clocks ----------------
{
  const g = game(null, { clock: '5+3' });
  check('clock: 5 + 3 set up, not running before White\'s first move', g.clock.w === 300000 && g.clock.inc === 3000 && E.timeLeft(g, 'w', 999999) === 300000);
  mv(g, 'e4', 1000);
  check('clock: White\'s first move is free; now Black\'s runs', g.clock.w === 300000 && E.timeLeft(g, 'b', 11000) === 290000);
  mv(g, 'e5', 21000);
  check('clock: time used, increment added', g.clock.b === 300000 - 20000 + 3000);
  check('clock: flag refused while time is left', throws(() => E.act(g, 'K', { type: 'flag', at: 100000 })));
  E.act(g, 'K', { type: 'flag', at: 21000 + 300001 });
  check('clock: out of time loses', g.phase === 'over' && g.reason === 'timeout' && g.winner === 'K');
  const late = game(null, { clock: '10+0' });
  mv(late, 'e4', 0); mv(late, 'e5', 1000);
  mv(late, 'd4', 1000 + 600000);
  check('clock: a move after the flag fell loses on time instead', late.phase === 'over' && late.reason === 'timeout' && late.winner === 'K' && late.hist.length === 2);
  const draw = game('8/8/8/4k3/7p/8/8/1N2K3 w - - 0 1', { clock: '5+3' });
  mv(draw, 'Nc3', 0);
  E.act(draw, 'W', { type: 'flag', at: 400000 });
  check('clock: timeout vs King + knight → draw', draw.phase === 'over' && draw.reason === 'timeoutDraw' && draw.winner === null);
  const loseB = game('8/8/8/4k3/7p/8/8/2B1K3 b - - 0 1', { clock: '5+3' });
  mv(loseB, 'Kd5', 0); mv(loseB, 'Bd2', 1000);
  E.act(loseB, 'W', { type: 'flag', at: 1000 + 300001 });
  check('clock: Black flags vs King + bishop → draw', loseB.phase === 'over' && loseB.reason === 'timeoutDraw');
  const pawn = game('8/8/8/4k3/8/8/4P3/4K3 b - - 0 1', { clock: '5+3' });
  mv(pawn, 'Kd5', 0); mv(pawn, 'Kd1', 1000);
  E.act(pawn, 'K', { type: 'flag', at: 1000 + 300001 });
  check('clock: flag vs King + pawn still loses', pawn.phase === 'over' && pawn.reason === 'timeout' && pawn.winner === 'W');
  check('clock: no clock → flag refused', throws(() => E.act(game(), 'W', { type: 'flag', at: 1e12 })));
  const v = E.view(Object.assign(game(null, { clock: '15+10' })), 'W');
  check('clock: shown in the view', v.clock && v.clock.w === 900000 && v.clock.running === null);
}

// ---------------- view, PGN, lobby ----------------
{
  const g = play(game(), 'e4 e5 Nf3 Nc6 Bb5 a6');
  const v = E.view(g, 'W');
  check('view: my legal moves only on my turn', v.moves.length > 0 && E.view(g, 'K').moves === null);
  check('view: board a1 = index 0', v.board[0] === 'wR' && v.board[4] === 'wK' && v.board[60] === 'bK' && v.board[28] === 'wP');
  check('view: last move, history', v.last.from === 'a7' && v.last.to === 'a6' && v.hist.map(h => h.san).join(' ') === 'e4 e5 Nf3 Nc6 Bb5 a6');
  mv(g, 'Bxc6');
  check('view: captured pieces and material', E.view(g, 'W').captured.w.join() === 'n' && E.view(g, 'W').material.w - E.view(g, 'W').material.b === 3);
  E.act(g, 'K', { type: 'resign' });
  const pg = E.pgn(E.view(g, 'W'), { date: '2026.12.04', site: 'Test' });
  check('PGN: tags', /\[White "White"\]/.test(pg) && /\[Black "Black"\]/.test(pg) && /\[Result "1-0"\]/.test(pg) && /\[Date "2026.12.04"\]/.test(pg));
  check('PGN: movetext', /1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6 4\. Bxc6 1-0\n$/.test(pg), pg);
  const lob = E.newGame(); E.addPlayer(lob, 'a', 'A', 'a');
  E.act(lob, 'a', { type: 'setOption', key: 'clock', value: '15+10' });
  check('lobby: the clock option', lob.options.clock === '15+10' && throws(() => E.act(lob, 'a', { type: 'setOption', key: 'clock', value: '1+0' })));
  E.act(lob, 'a', { type: 'addBot' }); E.start(lob, 9);
  check('start: white is drawn; seats', ['a', 'bot1'].includes(E.actors(lob)[0]) && lob.clock && lob.clock.inc === 10000);
  check('not your turn', throws(() => E.act(lob, E.actors(lob)[0] === 'a' ? 'bot1' : 'a', { type: 'move', from: 'e7', to: 'e5' })));
  check('illegal move refused', throws(() => E.act(lob, E.actors(lob)[0], { type: 'move', from: 'e2', to: 'e5' })));
  E.act(lob, 'a', { type: 'resign' }); E.rematch(lob);
  check('rematch: back to the lobby with the same players and clock', lob.phase === 'lobby' && lob.players.length === 2 && lob.options.clock === '15+10');
}

// ---------------- bot ----------------
{
  B.CFG.depth = 3;
  const mate = game('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  const a = B.next(mate, 'W');
  check('bot: finds a mate in one', a.from === 'a1' && a.to === 'a8', a);
  const hang = game('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
  const b = B.next(hang, 'W');
  check('bot: takes a hanging queen', b.from === 'd1' && b.to === 'd5', b);
  const promo = B.next(game('8/4P3/8/8/8/8/k7/4K3 w - - 0 1'), 'W');
  check('bot: promotes to a queen', promo.to === 'e8' && promo.promo === 'q', promo);
  const off = game('4k3/8/8/8/8/8/qq6/4K3 w - - 0 1'); off.drawOffer = 'w'; off.fen = off.fen.replace(' w ', ' b ');
  check('bot: accepts a draw when clearly worse, declines (moves) when better', B.next(off, 'K').type === 'move');
}

// ---------------- bot vs bot ----------------
const VALID = ['checkmate', 'stalemate', 'insufficient', 'repetition', 'fifty', 'agreement', 'resign', 'timeout', 'timeoutDraw'];
let prevFen = null;
function invariant(g) {
  const pos = E.fromFen(g.fen), b = E.view(g, g.players[0].id).board;
  if (b.filter(v => v === 'wK').length !== 1 || b.filter(v => v === 'bK').length !== 1) return 'not exactly one king each';
  if (b.some((v, i) => v && v[1] === 'P' && (i < 8 || i >= 56))) return 'a pawn on the first or last rank';
  if (E.attacked(pos, pos.king[pos.side ? 0 : 1], pos.side)) return 'the side that just moved left its king in check';
  if (pos.half > 100) return 'past the 50-move rule';
  if (b.filter(v => v).length > 32) return 'too many pieces';
  if (g.phase === 'play' && !E.legal(pos).length) return 'running game with no legal move';
  if (prevFen && g.phase === 'play' && g.fen === prevFen) return 'the position did not change';
  prevFen = g.fen;
  return null;
}
function onEnd(g) {
  prevFen = null;
  if (!VALID.includes(g.reason)) return 'unknown end ' + g.reason;
  const pos = E.fromFen(g.fen);
  if (g.reason === 'checkmate' && !(E.inCheck(pos) && !E.legal(pos).length)) return 'checkmate without mate';
  if (g.reason === 'stalemate' && (E.inCheck(pos) || E.legal(pos).length)) return 'stalemate that is not';
  if (g.reason === 'insufficient' && !E.insufficient(pos)) return 'insufficient material that is not';
  if (g.reason === 'fifty' && pos.half < 100) return 'fifty-move draw too early';
  if (g.reason === 'repetition' && g.keys.filter(k => k === g.keys[g.keys.length - 1]).length < 3) return 'repetition that is not';
  if (g.results.length !== 2 || (g.winner && g.results[0].id !== g.winner)) return 'results do not match';
  return null;
}
B.CFG.depth = 1;   // fast bots for the bulk of the games (the real bot plays depth 3, below)
T.sims({ n: 300, sizes: [2], options: [{ clock: 'none' }, { clock: '5+3' }], invariant, onEnd, replays: 40, maxSteps: 3000 });
B.CFG.depth = 3;
T.sims({ n: 6, sizes: [2], invariant, onEnd, replays: 6, maxSteps: 3000 });

// ---------------- bot levels ----------------
{
  const g = E.newGame(); E.addPlayer(g, 'host', 'Anna', 't');
  E.act(g, 'host', { type: 'addBot' });
  check('a bot without a level choice is Casual', g.players[1].level === 'casual');
  E.act(g, 'host', { type: 'removeBot' });
  E.act(g, 'host', { type: 'addBot', level: 'club' });
  check('addBot {level} stores the level', g.players[1].level === 'club');
  check('the level is in the view', E.view(g, 'host').players[1].level === 'club' && E.view(g, 'host').players[0].level === undefined);
  E.act(g, 'host', { type: 'removeBot' });
  E.act(g, 'host', { type: 'addBot', level: 'grandmaster' });
  check('an unknown level falls back to Casual', g.players[1].level === 'casual');
  E.act(g, 'host', { type: 'removeBot' }); E.act(g, 'host', { type: 'addBot', level: 'strong' });
  E.start(g, 7); E.act(g, 'host', { type: 'resign' });
  E.rematch(g);
  check('rematch keeps the bot level', g.players[1].level === 'strong');
  check('levels: 4, ≈300/600/1000/1400, default casual', E.BOT_LEVELS.map(l => l.id + l.elo).join() === 'beginner300,casual600,club1000,strong1400' && E.BOT_DEFAULT === 'casual');
  check('every level has bot settings', E.BOT_LEVELS.every(l => B.LEVELS[l.id] && B.LEVELS[l.id].depth >= 1));
  // each level plays legal moves from a middlegame position
  const m = game('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  check('every level finds a legal move', E.BOT_LEVELS.every(l => { const x = B.chooseLevel(m, l.id); return x && E.legal(E.fromFen(m.fen)).some(y => y.f === x.f && y.t === x.t); }));
}
// quick difficulty ladder (the full one: npm run report:chess): each level must clearly beat the one below.
// Target ≈85–90%; with 48 games a sample can stray ±15%, so this only catches a broken ladder.
require('./ladder.js').ladder({ games: 48 }).then(res => {
  for (const [k, x] of Object.entries(res)) check(`ladder ${k}: ${(x.score * 100).toFixed(0)}% (target ≈85–90%)`, x.score >= 0.7 && x.score <= 0.99, x);
  console.log('ladder (48 games per pair):', Object.entries(res).map(([k, x]) => `${k} ${(x.score * 100).toFixed(0)}%`).join(', '));
  T.done();
});
