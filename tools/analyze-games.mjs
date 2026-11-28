// Finds a player's mistakes in their games with Stockfish.
//   node tools/analyze-games.mjs <games.json> <out.json> [--depth 16]
// games.json: [{ pgn, side: 'white'|'black', url? }]
// For each of the player's moves we compare the best move's win chance with the played
// move's. Output: every move whose win chance dropped >= 8%, with the engine lines needed
// to turn it into a puzzle ("missed tactic") or a positional exercise ("better square").
import { Chess } from '../vendor/chess.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [, , inFile, outFile, ...rest] = process.argv;
const DEPTH = +(rest[rest.indexOf('--depth') + 1] || 16) || 16;
const games = JSON.parse(fs.readFileSync(inFile, 'utf8'));

// ---------------------------------------------------------------- engine
const sf = spawn('/usr/games/stockfish');
let out = '';
sf.stdout.on('data', d => { out += d; });
const send = s => sf.stdin.write(s + '\n');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(re) { while (!re.test(out)) await sleep(5); }
send('uci'); send('setoption name Threads value 4'); send('setoption name Hash value 256'); send('setoption name MultiPV value 3'); send('isready');
await waitFor(/readyok/);
send('ucinewgame');

// returns [{ uci, cp, pv[] }] best first; cp from side-to-move's view (mate = ±(100000 - n))
async function analyse(fen) {
  out = '';
  send('position fen ' + fen);
  send('go depth ' + DEPTH);
  await waitFor(/bestmove/);
  const lines = new Map();
  for (const line of out.split('\n')) {
    const m = line.match(/^info depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
    if (!m || +m[1] !== DEPTH) continue;
    const v = +m[4];
    const cp = m[3] === 'mate' ? (v > 0 ? 100000 - v : -100000 - v) : v;
    lines.set(+m[2], { cp, pv: m[5].trim().split(' '), mate: m[3] === 'mate' ? v : null });
  }
  return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => ({ uci: l.pv[0], ...l }));
}
const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);

function uciToSan(fen, ucis) {
  const ch = new Chess(fen); const sans = [];
  for (const u of ucis) {
    try { sans.push(ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  return sans;
}
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function material(fen) {
  const b = new Chess(fen).board().flat().filter(Boolean);
  return b.reduce((s, p) => s + VAL[p.type], 0);
}

const results = [];
let gi = 0;
for (const g of games) {
  gi++;
  const ch = new Chess();
  try { ch.loadPgn(g.pgn); } catch { console.error('bad pgn', gi); continue; }
  const hist = ch.history({ verbose: true });
  const me = g.side[0];
  const replay = new Chess();
  let prevFen = null, prevMove = null;
  for (let i = 0; i < hist.length; i++) {
    const fen = replay.fen();
    const mv = hist[i];
    if (replay.turn() === me && i >= 4) {
      const lines = await analyse(fen);
      if (lines.length) {
        const best = lines[0];
        const played = mv.from + mv.to + (mv.promotion || '');
        let playedCp = lines.find(l => l.uci === played)?.cp;
        let after = null;
        const next = new Chess(fen); next.move(mv);
        if (playedCp === undefined) {
          after = await analyse(next.fen());
          playedCp = after.length ? -after[0].cp : best.cp;
        }
        const drop = winPct(best.cp) - winPct(playedCp);
        if (drop >= 8 && played !== best.uci) {
          if (!after) after = await analyse(next.fen());
          results.push({
            game: gi, url: g.url, side: g.side, ply: i, moveNo: Math.floor(i / 2) + 1,
            fen, prevFen, prevMove: prevMove ? prevMove.san : null, prevUci: prevMove ? prevMove.from + prevMove.to + (prevMove.promotion || '') : null,
            played: mv.san, playedUci: played,
            best: { san: uciToSan(fen, [best.uci])[0], uci: best.uci, cp: best.cp, mate: best.mate, pvSan: uciToSan(fen, best.pv.slice(0, 10)), pv: best.pv.slice(0, 10) },
            second: lines[1] ? { san: uciToSan(fen, [lines[1].uci])[0], cp: lines[1].cp, mate: lines[1].mate } : null,
            third: lines[2] ? { san: uciToSan(fen, [lines[2].uci])[0], cp: lines[2].cp } : null,
            playedCp, drop: Math.round(drop * 10) / 10,
            winBefore: Math.round(winPct(best.cp)), winAfter: Math.round(winPct(playedCp)),
            punish: after && after[0] ? { pvSan: uciToSan(next.fen(), after[0].pv.slice(0, 8)), cp: -after[0].cp, mate: after[0].mate } : null,
            material: material(fen),
            bestIsCaptureOrCheck: /x|\+|#/.test(uciToSan(fen, [best.uci])[0] || ''),
          });
        }
      }
    }
    prevFen = fen; prevMove = mv;
    replay.move(mv);
  }
  console.error(`game ${gi}/${games.length}: ${results.length} candidate mistakes so far`);
}
send('quit');
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
console.error('done', results.length);
