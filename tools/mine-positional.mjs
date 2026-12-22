// Finds "positional" exercises in master games from the player's openings.
//   node tools/mine-positional.mjs <out.json> [--per 7]
// For each opening in tools/my-openings.json: download a few master games (Lichess masters
// explorer), walk moves 9-26, and keep positions where the engine's best move is QUIET
// (no capture/check), clearly better than the second choice, but not a tactic
// (the alternatives don't lose material). Output is candidates for human-style explanation.
import { Chess } from '../vendor/chess.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const outFile = process.argv[2];
const PER = +(process.argv[process.argv.indexOf('--per') + 1] || 7) || 7;
const listArg = process.argv.indexOf('--openings');
const openings = JSON.parse(fs.readFileSync(listArg > 0 ? process.argv[listArg + 1] : new URL('./my-openings.json', import.meta.url), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0;
async function get(url, json = true) {
  for (let i = 0; i < 5; i++) {
    const w = last + 1200 - Date.now(); if (w > 0) await sleep(w); last = Date.now();
    const r = await fetch(url, { headers: { 'User-Agent': 'openreps-course-builder' } });
    if (r.status === 429) { await sleep(60000); continue; }
    if (!r.ok) { await sleep(2000); continue; }
    return json ? r.json() : r.text();
  }
  return null;
}
const sf = spawn('/usr/games/stockfish'); let out = '';
sf.stdout.on('data', d => { out += d; });
const send = s => sf.stdin.write(s + '\n');
async function waitFor(re) { while (!re.test(out)) await sleep(5); }
send('uci'); send('setoption name Threads value 2'); send('setoption name Hash value 256'); send('setoption name MultiPV value 3'); send('isready');
await waitFor(/readyok/);
async function analyse(fen, depth) {
  out = ''; send('position fen ' + fen); send('go depth ' + depth); await waitFor(/bestmove/);
  const lines = new Map();
  for (const line of out.split('\n')) {
    const m = line.match(/^info depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
    if (!m || +m[1] !== depth) continue;
    lines.set(+m[2], { cp: m[3] === 'mate' ? (+m[4] > 0 ? 9999 : -9999) : +m[4], pv: m[5].trim().split(' ') });
  }
  return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const total = ch => ch.board().flat().filter(Boolean).reduce((s, p) => s + VAL[p.type], 0);
const san = (fen, ucis) => { const c = new Chess(fen); const o = []; for (const u of ucis) { try { o.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; } } return o; };

const results = [];
for (const op of openings) {
  const ex = await get(`https://explorer.lichess.ovh/masters?play=${op.play.split(' ').join(',')}&moves=4&topGames=10`);
  if (!ex) continue;
  let found = 0;
  for (const g of ex.topGames || []) {
    if (found >= PER) break;
    const pgn = await get(`https://explorer.lichess.ovh/masters/pgn/${g.id}`, false);
    if (!pgn) continue;
    const game = new Chess(); try { game.loadPgn(pgn); } catch { continue; }
    const hist = game.history({ verbose: true });
    const replay = new Chess(); let perGame = 0;
    for (let i = 0; i < hist.length && i < 54; i++) {
      const fen = replay.fen();
      const mover = replay.turn() === 'w' ? 'white' : 'black';
      const sideOk = op.color === 'both' || op.color === mover;
      if (i >= 17 && sideOk && perGame < 2 && found < PER && total(replay) >= 40 && !replay.inCheck()) {
        const quick = await analyse(fen, 13);
        if (quick.length >= 3) {
          const [a, b] = quick; const gap = a.cp - b.cp;
          const bm = san(fen, [a.pv[0]])[0] || '';
          if (gap >= 45 && gap <= 160 && Math.abs(a.cp) <= 220 && !/[x+#=]/.test(bm)) {
            const deep = await analyse(fen, 19);
            const [A, B, C] = deep; const g2 = A && B ? A.cp - B.cp : 0;
            const bm2 = A ? san(fen, [A.pv[0]])[0] : '';
            if (A && B && A.pv[0] === a.pv[0] && g2 >= 40 && g2 <= 170 && Math.abs(A.cp) <= 220 && !/[x+#=]/.test(bm2)) {
              const prev = hist[i - 1]; const prevFen = (() => { const c = new Chess(); for (let k = 0; k < i - 1; k++) c.move(hist[k]); return c.fen(); })();
              results.push({
                opening: op.key, openingName: op.name, solver: mover, moveNo: Math.floor(i / 2) + 1,
                startFen: prevFen, prevMove: prev.san, prevUci: prev.from + prev.to + (prev.promotion || ''), fen,
                best: bm2, bestUci: A.pv[0], bestCp: A.cp, bestLine: san(fen, A.pv.slice(0, 8)),
                second: san(fen, [B.pv[0]])[0], secondCp: B.cp, secondLine: san(fen, B.pv.slice(0, 6)),
                third: C ? san(fen, [C.pv[0]])[0] : null, thirdCp: C ? C.cp : null,
                playedInGame: hist[i].san,
              });
              found++; perGame++;
              console.error(`${op.key}: move ${Math.floor(i / 2) + 1} ${bm2} (${A.cp}) vs ${san(fen, [B.pv[0]])[0]} (${B.cp})`);
            }
          }
        }
      }
      replay.move(hist[i]);
    }
  }
}
send('quit');
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
console.error('candidates', results.length);
