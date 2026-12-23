// Deep review of a player's games: every one of their moves is checked, and each inaccuracy,
// mistake and blunder is stored with the engine lines and features needed to describe the
// *kind* of mistake (missed a deep tactic, allowed one, drifted positionally, ...).
//   node tools/review-games.mjs <games.json> <out.json> [--deep 20] [--threads 3]
// games.json: [{ pgn, side, opening }]
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';
import { startEngine, winPct } from './lib/engine.mjs';
import { lineFeatures, sanLine, toUci, phaseOf, balance } from './lib/features.mjs';

const [, , inFile, outFile, ...rest] = process.argv;
const arg = (k, d) => { const i = rest.indexOf(k); return i >= 0 ? +rest[i + 1] : d; };
const DEEP = arg('--deep', 20), SHALLOW = 12;
const eng = await startEngine({ threads: arg('--threads', 3), hash: 512 });
const games = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const out = { games: [], mistakes: [] };

let gi = 0;
for (const g of games) {
  gi++;
  const ch = new Chess();
  try { ch.loadPgn(g.pgn); } catch { console.error('bad pgn', gi); continue; }
  const hist = ch.history({ verbose: true });
  const clocks = [...g.pgn.matchAll(/%clk (\d+):(\d+):(\d+(?:\.\d+)?)/g)].map(m => +m[1] * 3600 + +m[2] * 60 + +m[3]);
  const me = g.side[0];
  const replay = new Chess();
  const moves = [];
  eng.newGame();
  for (let i = 0; i < hist.length; i++) {
    const fen = replay.fen(); const mv = hist[i];
    if (replay.turn() === me && i >= 6) {
      const played = toUci(mv);
      const next = new Chess(fen); next.move(mv);
      const sh = await eng.analyse(fen, SHALLOW, 2);
      if (sh.length) {
        let pc = sh.find(l => l.uci === played)?.cp;
        if (pc === undefined) { const a = next.isGameOver() ? [] : await eng.analyse(next.fen(), SHALLOW, 1); pc = a.length ? -a[0].cp : sh[0].cp; }
        let drop = winPct(sh[0].cp) - winPct(pc);
        const rec = { ply: i, cpBest: sh[0].cp, cpPlayed: pc, drop: Math.round(drop * 10) / 10, clock: clocks[i] ?? null, spent: clocks[i] != null && clocks[i - 2] != null ? Math.round(clocks[i - 2] - clocks[i]) : null, phase: phaseOf(replay, i) };
        moves.push(rec);
        if (drop >= 4 && played !== sh[0].uci && !next.isGameOver()) {
          const deep = await eng.analyse(fen, DEEP, 3);
          const after = await eng.analyse(next.fen(), DEEP, 1);
          const best = deep[0]; const playedCp = deep.find(l => l.uci === played)?.cp ?? -after[0].cp;
          drop = winPct(best.cp) - winPct(playedCp);
          rec.drop = Math.round(drop * 10) / 10; rec.cpBest = best.cp; rec.cpPlayed = playedCp;
          if (drop >= 5 && played !== best.uci) {
            const prev = hist[i - 1];
            out.mistakes.push({
              game: gi, opening: g.opening, side: g.side, ply: i, moveNo: Math.floor(i / 2) + 1, phase: rec.phase, clock: rec.clock, spent: rec.spent,
              fen, prevMove: prev?.san, played: mv.san, playedCp, drop: rec.drop,
              severity: drop >= 20 ? 'blunder' : drop >= 10 ? 'mistake' : 'inaccuracy',
              best: { san: sanLine(fen, [best.uci])[0], cp: best.cp, mate: best.mate, line: sanLine(fen, best.pv.slice(0, 12)), feat: lineFeatures(fen, best.pv.slice(0, 12)) },
              second: deep[1] ? { san: sanLine(fen, [deep[1].uci])[0], cp: deep[1].cp } : null,
              third: deep[2] ? { san: sanLine(fen, [deep[2].uci])[0], cp: deep[2].cp } : null,
              punish: { cp: -after[0].cp, mate: after[0].mate, line: sanLine(next.fen(), after[0].pv.slice(0, 12)), feat: lineFeatures(next.fen(), after[0].pv.slice(0, 12)) },
              playedWasCapture: !!mv.captured, playedPiece: mv.piece, materialBalance: balance(replay, me),
            });
          }
        }
      }
    }
    replay.move(mv);
  }
  out.games.push({ game: gi, side: g.side, opening: g.opening, result: g.result, plies: hist.length, first: hist.slice(0, 16).map(m => m.san), moves });
  console.error(`game ${gi}/${games.length}: ${out.mistakes.length} mistakes so far`);
  if (gi % 5 === 0) fs.writeFileSync(outFile, JSON.stringify(out));
}
eng.quit();
fs.writeFileSync(outFile, JSON.stringify(out));
console.error('done', out.mistakes.length);
