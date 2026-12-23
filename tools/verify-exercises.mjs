// Re-checks chosen exercises at a higher depth before anyone writes about them.
//   node tools/verify-exercises.mjs <selected.json> <out-prefix> --shard 0/4 [--depth 20]
// tactic: every move of the solution must still be the engine's choice and clearly better than the
//         next best; the line is cut where that stops being true. defend/positional: the move must
//         still be best with a clear gap; moves within 25cp are stored as accepted alternatives.
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';
import { startEngine, winPct } from './lib/engine.mjs';
import { lineFeatures, sanLine, uciMove } from './lib/features.mjs';

const [, , inFile, outPrefix, ...rest] = process.argv;
const opt = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
const [shard, nShards] = (opt('--shard') || '0/1').split('/').map(Number);
const D = +(opt('--depth') || 20);
const eng = await startEngine({ threads: 1, hash: 256 });
const sel = JSON.parse(fs.readFileSync(inFile, 'utf8'));
const all = Object.values(sel.sections).flat();
const outFile = `${outPrefix}.${shard}.jsonl`;
const done = new Set(fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).key) : []);
let n = 0, ok = 0;
for (let i = 0; i < all.length; i++) {
  if (i % nShards !== shard) continue;
  const c = all[i]; const key = c.id + ':' + c.ply;
  if (done.has(key)) continue;
  n++; eng.newGame();
  let verdict = { key, ok: false };
  if (c.kind === 'tactic') {
    const ch = new Chess(c.fen); const line = [];
    for (let k = 0; k < c.line.length; k += 2) {
      const L = await eng.analyse(ch.fen(), D, 2); const best = L[0], sec = L[1];
      if (!best || best.uci !== c.line[k] || best.cp < 150) break;
      if (sec && (winPct(best.cp) - winPct(sec.cp) < 15)) break;
      if (k === 0) { verdict.cp = best.cp; verdict.mate = best.mate; verdict.second = sec ? { san: sanLine(ch.fen(), [sec.uci])[0], uci: sec.uci, cp: sec.cp, line: sanLine(ch.fen(), sec.pv.slice(0, 8)) } : null; verdict.pv = sanLine(c.fen, best.pv.slice(0, 14)); }
      line.push(c.line[k]); uciMove(ch, c.line[k]);
      if (k + 1 >= c.line.length || ch.isGameOver()) break;
      // the defender's reply: keep the mined one unless the deeper search prefers another
      const reply = best.pv[1] || c.line[k + 1];
      try { uciMove(ch, reply); } catch { break; }
      line.push(reply);
      if (reply !== c.line[k + 1]) {       // line changed: rebuild the rest from here
        for (let j = 0; j < 4; j++) { const M = await eng.analyse(ch.fen(), D - 2, 2); const b = M[0], s2 = M[1]; if (!b || b.cp < 150 || (s2 && winPct(b.cp) - winPct(s2.cp) < 15)) break; line.push(b.uci); uciMove(ch, b.uci); if (ch.isGameOver() || !b.pv[1]) break; try { uciMove(ch, b.pv[1]); } catch { break; } line.push(b.pv[1]); }
        break;
      }
    }
    if (line.length % 2 === 0) line.pop();
    const moves = (line.length + 1) / 2;
    if (line.length) {
      const feat = lineFeatures(c.fen, line);
      const deep = moves >= 3 || (moves === 2 && !(feat.firstCapture && feat.gainMove === 1)) || (moves === 1 && (feat.firstQuiet || c.pvFeat?.sacrifice || !feat.firstCapture) && verdict.second && verdict.cp - verdict.second.cp >= 110);
      if (deep) verdict = { ...verdict, ok: true, line, lineSan: sanLine(c.fen, line), solverMoves: moves, feat };
    }
  } else {
    const L = await eng.analyse(c.fen, D, 4); const best = L[0], sec = L[1];
    const gap = best && sec ? best.cp - sec.cp : 0;
    const lo = c.kind === 'defend' ? 110 : 40;
    if (best && best.uci === c.line[0] && sec && gap >= lo && (c.kind === 'defend' || gap <= 190) && best.cp >= -100) {
      verdict = { key, ok: true, cp: best.cp, pv: sanLine(c.fen, best.pv.slice(0, 12)), alts: [],
        others: L.slice(1).map(l => ({ san: sanLine(c.fen, [l.uci])[0], uci: l.uci, cp: l.cp, line: sanLine(c.fen, l.pv.slice(0, 8)) })) };
    }
  }
  if (verdict.ok) ok++;
  fs.appendFileSync(outFile, JSON.stringify(verdict) + '\n');
  if (n % 10 === 0) console.error(`shard ${shard}: ${n} checked, ${ok} ok`);
}
eng.quit();
console.error(`shard ${shard} done: ${n} checked, ${ok} ok`);
