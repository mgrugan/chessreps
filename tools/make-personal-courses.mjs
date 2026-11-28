// Turns analyze-games output into two personal courses:
//   data/<prefix>-tactics.txt     puzzles: tactics you missed, or tactics your mistake allowed
//   data/<prefix>-middlegame.txt  quiet middlegame moves where a clearly better square existed
// plus <brief.json> with the engine facts a note writer needs.
//   node tools/make-personal-courses.mjs <mistakes.json> <prefix> <brief.json>
import { Chess } from '../vendor/chess.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [, , inFile, prefix, briefFile] = process.argv;
const cands = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const DEPTH = 20;

const sf = spawn('/usr/games/stockfish');
let out = '';
sf.stdout.on('data', d => { out += d; });
const send = s => sf.stdin.write(s + '\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(re) { while (!re.test(out)) await sleep(5); }
send('uci'); send('setoption name Threads value 4'); send('setoption name Hash value 256'); send('setoption name MultiPV value 2'); send('isready');
await waitFor(/readyok/);
async function analyse(fen, depth = DEPTH) {
  out = '';
  send('position fen ' + fen); send('go depth ' + depth);
  await waitFor(/bestmove/);
  const lines = new Map();
  for (const line of out.split('\n')) {
    const m = line.match(/^info depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
    if (!m || +m[1] !== depth) continue;
    const v = +m[4];
    lines.set(+m[2], { cp: m[3] === 'mate' ? (v > 0 ? 100000 - v : -100000 - v) : v, mate: m[3] === 'mate' ? v : null, pv: m[5].trim().split(' ') });
  }
  return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
}
const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const matFor = (fen, color) => new Chess(fen).board().flat().filter(Boolean).reduce((s, p) => s + (p.color === color ? VAL[p.type] : -VAL[p.type]), 0);
const toSan = (fen, uci) => { const c = new Chess(fen); try { return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return null; } };
const play = (fen, uci) => { const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); };
// is the best move clearly the only good one? (win% gap >= 18, or mate vs no mate)
const onlyMove = l => l.length < 2 || (l[0].mate > 0 && !(l[1].mate > 0)) || winPct(l[0].cp) - winPct(l[1].cp) >= 18;

// Follows the engine line from `fen` while the solver's moves stay "only moves".
async function solution(fen, maxOurMoves = 3) {
  const moves = [];
  let cur = fen, ours = 0, first = null;
  const me = cur.split(' ')[1];
  while (ours < maxOurMoves) {
    const l = await analyse(cur);
    if (!l.length) break;
    if (ours > 0 && !onlyMove(l)) break;           // first move uniqueness is checked by the caller
    if (!first) first = l;
    moves.push(toSan(cur, l[0].pv[0])); cur = play(cur, l[0].pv[0]); ours++;
    if (new Chess(cur).isGameOver()) break;
    const reply = await analyse(cur);
    if (!reply.length) break;
    // stop once the point has been made: the solver is clearly winning and no more forcing moves follow
    moves.push(toSan(cur, reply[0].pv[0])); cur = play(cur, reply[0].pv[0]);
    if (Math.abs(matFor(cur, me) - matFor(fen, me)) >= 2 && ours >= 1) {
      const nxt = await analyse(cur);
      if (!nxt.length || !onlyMove(nxt)) break;
    }
  }
  // never end on the opponent's move
  if (moves.length % 2 === 0 && moves.length) moves.pop();
  return { moves, first };
}

const perGame = {}, tactics = [], positional = [];
const byDrop = [...cands].sort((a, b) => b.drop - a.drop);
for (const c of byDrop) {
  if ((perGame[c.game] || 0) >= 3 || !c.prevFen) continue;
  const me = c.side[0];
  const bestGainsMaterial = c.best.pv && (() => { // material swing along the best line (4 plies)
    let f = c.fen; for (const u of c.best.pv.slice(0, 4)) { try { f = play(f, u); } catch { break; } } return matFor(f, me) - matFor(c.fen, me) >= 2;
  })();
  // punish.cp is from the player's view; punish.mate is from the opponent's (side to move) view
  const punishWins = c.punish && (c.punish.mate > 0 || (c.punish.cp <= -200 && c.drop >= 15));
  const tactical = c.best.mate > 0 || c.bestIsCaptureOrCheck || bestGainsMaterial || punishWins;
  const middlegame = c.moveNo >= 10 && c.material >= 30 && c.material <= 70;

  if (tactical && c.drop >= 15 && tactics.length < 24) {
    const l = await analyse(c.fen);
    if (!l.length) continue;
    if (onlyMove(l)) {
      const sol = await solution(c.fen);
      if (!sol.moves.length) continue;
      tactics.push({ kind: c.best.mate > 0 || bestGainsMaterial || c.bestIsCaptureOrCheck ? 'missed' : 'defend', color: c.side, fen: c.prevFen, moves: [c.prevMove, ...sol.moves], c, eval: l[0] });
      perGame[c.game] = (perGame[c.game] || 0) + 1;
      console.error(`tactic #${tactics.length} g${c.game} m${c.moveNo}: played ${c.played}, best ${sol.moves.join(' ')} (drop ${c.drop})`);
      continue;
    }
    // ambiguous at our move: train the pattern from the opponent's side if their punishment is forcing
    if (c.punish && c.punish.pvSan?.length) {
      const after = new Chess(c.fen); after.move(c.played);
      const pl = await analyse(after.fen());
      if (pl.length && onlyMove(pl) && (pl[0].mate > 0 || winPct(pl[0].cp) >= 75)) {
        const sol = await solution(after.fen());
        if (sol.moves.length) {
          tactics.push({ kind: 'punish', color: c.side === 'white' ? 'black' : 'white', fen: c.fen, moves: [c.played, ...sol.moves], c, eval: pl[0] });
          perGame[c.game] = (perGame[c.game] || 0) + 1;
          console.error(`punish #${tactics.length} g${c.game} m${c.moveNo}: after ${c.played}, opponent ${sol.moves.join(' ')}`);
        }
      }
    }
    continue;
  }
  if (!tactical && middlegame && c.drop >= 8 && c.drop < 25 && Math.abs(c.best.cp) < 350 && positional.length < 16) {
    const l = await analyse(c.fen);
    if (l.length < 2 || winPct(l[0].cp) - winPct(l[1].cp) < 7) continue;   // need a clearly best move
    const bestSan = toSan(c.fen, l[0].pv[0]);
    if (/x|\+/.test(bestSan)) continue;                                       // keep it quiet/positional
    const f1 = play(c.fen, l[0].pv[0]);
    const r = await analyse(f1);
    const moves = [c.prevMove, bestSan];
    positional.push({ kind: 'square', color: c.side, fen: c.prevFen, moves, c, eval: l[0], reply: r[0] ? { san: toSan(f1, r[0].pv[0]), pvSan: r[0].pv.slice(0, 6).reduce((a, u) => { const f = a.f; const s = toSan(f, u); if (s) { a.out.push(s); a.f = play(f, u); } return a; }, { f: f1, out: [] }).out } : null });
    perGame[c.game] = (perGame[c.game] || 0) + 1;
    console.error(`positional #${positional.length} g${c.game} m${c.moveNo}: played ${c.played}, better ${bestSan} (drop ${c.drop})`);
  }
}
send('quit');

const row = (x, i, label) => `${label} ${i + 1}|${x.color}|${x.fen}|${x.moves.join(' ')}`;
fs.writeFileSync(`data/${prefix}-tactics.txt`, tactics.map((x, i) => row(x, i, 'Puzzle')).join('\n') + '\n');
fs.writeFileSync(`data/${prefix}-middlegame.txt`, positional.map((x, i) => row(x, i, 'Position')).join('\n') + '\n');
const brief = {
  tactics: tactics.map((x, i) => ({ line: i + 1, kind: x.kind, solverColor: x.color, startFen: x.fen, moves: x.moves, gameUrl: x.c.url, moveNo: x.c.moveNo, playerSide: x.c.side, playedInGame: x.c.played, bestInGame: x.c.best.san, bestLine: x.c.best.pvSan, evalBestCp: x.eval.cp, mate: x.eval.mate, opponentPunishLine: x.c.punish?.pvSan, winChanceBefore: x.c.winBefore, winChanceAfter: x.c.winAfter })),
  middlegame: positional.map((x, i) => ({ line: i + 1, solverColor: x.color, startFen: x.fen, moves: x.moves, gameUrl: x.c.url, moveNo: x.c.moveNo, playedInGame: x.c.played, betterMove: x.moves[1], engineLineAfter: x.reply?.pvSan, bestLine: x.c.best.pvSan, evalBestCp: x.eval.cp, winChanceBefore: x.c.winBefore, winChanceAfter: x.c.winAfter, secondBest: x.c.second })),
  stats: { candidates: cands.length, games: new Set(cands.map(c => c.game)).size },
};
fs.writeFileSync(briefFile, JSON.stringify(brief, null, 1));
console.error(`wrote ${tactics.length} puzzles, ${positional.length} positional exercises`);
