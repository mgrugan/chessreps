// Builds original exercises from real games that follow the player's own opening lines.
//   node tools/mine-exercises.mjs <pool.jsonl> <out-prefix> --shard 0/4 [--scan] [--sections a,b] [--max 400]
// pool.jsonl comes from tools/collect-pool.py. For the player's side in each game we look for
//   tactic     - the opponent has just gone wrong and a forcing line of several moves wins
//   defend     - one move holds; the natural move a real player chose here loses
//   positional - a quiet best move in a balanced position where the natural move drifts
// Candidates come from the game's own evaluations (or a shallow scan with --scan) and every
// one is then verified with Stockfish; the solution line is built move by move and stops as
// soon as more than one move works.
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';
import { startEngine, winPct } from './lib/engine.mjs';
import { lineFeatures, sanLine, toUci, uciMove, totalMaterial } from './lib/features.mjs';

const [, , poolFile, outPrefix, ...rest] = process.argv;
const opt = k => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
const [shard, nShards] = (opt('--shard') || '0/1').split('/').map(Number);
const SCAN = rest.includes('--scan');
const onlySec = opt('--sections')?.split(',');
const MAXG = +(opt('--max') || 1e9);
const outFile = `${outPrefix}.${shard}.jsonl`, doneFile = `${outPrefix}.${shard}.done`;
// games finished by any worker (workers can be added or re-sharded while others run)
import path from 'node:path';
const done = new Set();
const refreshDone = () => { const dir = path.dirname(outPrefix), base = path.basename(outPrefix); for (const f of fs.readdirSync(dir)) if (f.startsWith(base + '.') && f.endsWith('.done')) for (const id of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) done.add(id); };
refreshDone();
const eng = await startEngine({ threads: 1, hash: 64 });
const D1 = +(opt("--d1") || 15), D2 = D1 - 2;   // fast first pass; chosen exercises are re-verified deeper by tools/verify-exercises.mjs

const parseEval = s => s[0] === '#' ? (s.includes('-') ? -10000 : 10000) : Math.round(parseFloat(s) * 100);
const clamp = v => Math.max(-10000, Math.min(10000, v));

async function buildLine(fen, L0) {
  const ch = new Chess(fen); const line = []; let L = L0;
  for (let k = 0; k < 6; k++) {
    if (!L) L = await eng.analyse(ch.fen(), D2, 2);
    const best = L[0], sec = L[1];
    if (!best || best.cp < 150) break;
    if (sec && winPct(best.cp) - winPct(sec.cp) < 18) break;          // more than one move works: stop
    line.push(best.uci); uciMove(ch, best.uci);
    if (ch.isGameOver()) break;
    let reply = best.pv[1];
    if (!reply) reply = (await eng.analyse(ch.fen(), 14, 1))[0]?.uci;
    if (!reply) break;
    try { uciMove(ch, reply); } catch { break; }
    line.push(reply); L = null;
    if (ch.isGameOver()) break;
  }
  if (line.length % 2 === 0) line.pop();
  return line;
}
const brief = (fen, l) => l ? { san: sanLine(fen, [l.uci])[0], uci: l.uci, cp: l.cp, mate: l.mate, line: sanLine(fen, l.pv.slice(0, 10)) } : null;
async function refute(fen, uci) {            // what happens after a wrong move
  const ch = new Chess(fen); let m; try { m = uciMove(ch, uci); } catch { return null; }
  if (ch.isGameOver()) return null;
  const a = (await eng.analyse(ch.fen(), D2, 1))[0]; if (!a) return null;
  return { move: m.san, cp: -a.cp, mate: a.mate, line: sanLine(ch.fen(), a.pv.slice(0, 10)), feat: lineFeatures(ch.fen(), a.pv.slice(0, 10)) };
}

const games = fs.readFileSync(poolFile, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
// work list: per section, games with stored evaluations first (deepest match with the player's lines first),
// topped up with games that need a shallow scan; sections are interleaved so partial runs stay balanced
const CAP = +(opt('--cap') || 1e9);
const bySec = {};
for (const g of games) { if (onlySec && !onlySec.includes(g.sec)) continue; if (!g.evals && !SCAN) continue; (bySec[g.sec] ||= []).push(g); }
const lists = Object.values(bySec).map(l => l.sort((a, b) => (b.evals ? 1 : 0) - (a.evals ? 1 : 0) || b.d - a.d).slice(0, CAP));
const work = [];
for (let k = 0; lists.some(l => k < l.length); k++) for (const l of lists) if (k < l.length) work.push(l[k]);
let seen = 0, made = 0, idx = -1;
for (const g of work) {
  idx++;
  if (idx % nShards !== shard) continue;
  if (idx % 40 === shard) refreshDone();
  if (done.has(g.id)) continue;
  if (seen >= MAXG) break;
  seen++;
  const S = g.sec[0], sgn = S === 'w' ? 1 : -1;
  const ch = new Chess(); const fens = [ch.fen()]; const mv = [];
  let ok = true;
  for (const san of g.moves) { try { mv.push(ch.move(san)); fens.push(ch.fen()); } catch { ok = false; break; } }
  if (!ok && mv.length < 30) { fs.appendFileSync(doneFile, g.id + '\n'); continue; }
  eng.newGame();
  let e;
  if (g.evals) e = g.evals.map(parseEval);
  else {                                      // shallow scan: evaluation after every ply, from White's side
    e = [];
    for (let k = 0; k < Math.min(mv.length, 92); k++) {
      if (k < 7) { e.push(null); continue; }
      const c = new Chess(fens[k + 1]);
      if (c.isGameOver()) { e.push(null); continue; }
      const a = (await eng.analyse(fens[k + 1], 9, 1))[0];
      e.push(a ? clamp(a.cp) * (c.turn() === 'w' ? 1 : -1) : null);
    }
  }
  const my = k => e[k] == null ? null : sgn * clamp(e[k]);
  const count = { tactic: 0, defend: 0, positional: 0 }, tries = { tactic: 0, defend: 0, positional: 0 };
  const emit = o => { fs.appendFileSync(outFile, JSON.stringify({ id: g.id, sec: g.sec, d: g.d, elo: Math.round((g.we + g.be) / 2), ...o }) + '\n'); made++; };
  for (let i = 10; i < mv.length - 1 && i <= 90; i++) {
    if (new Chess(fens[i]).turn() !== S) continue;
    const before = my(i - 1), prev = my(i - 2), after = my(i);
    if (before == null || prev == null) continue;
    const fen = fens[i]; const played = toUci(mv[i]);
    const base = { ply: i, evPrev: prev, evBefore: before, evAfter: after, material: totalMaterial(new Chess(fens[i])), startFen: fens[i - 1], prevUci: toUci(mv[i - 1]), prevSan: mv[i - 1].san, fen, gameMove: mv[i].san };
    // either the opponent has just gone wrong, or the player was already better and the game move let it slip
    const isTactic = (before >= 150 && before - prev >= 150 && prev <= 250 && prev >= -400) || (after != null && before >= 120 && before <= 600 && before - after >= 130);
    if (isTactic && count.tactic < 2 && tries.tactic++ < 5) {
      const L = await eng.analyse(fen, D1, 3); const best = L[0];
      if (!best || best.cp < 180 || (best.mate && best.mate <= 2)) continue;
      const line = await buildLine(fen, L);
      if (!line.length) continue;
      const feat = lineFeatures(fen, line); const n = (line.length + 1) / 2;
      const pvFeat = lineFeatures(fen, best.pv.slice(0, 12));
      // no one-move wins: the line must take several exact moves, or start with a quiet move whose point comes later
      const deep = n >= 3 || (n === 2 && !(feat.firstCapture && feat.gainMove === 1)) || (n === 1 && (feat.firstQuiet || pvFeat.sacrifice || (!feat.firstCapture && pvFeat.gainMove !== 1)) && L[1] && best.cp - L[1].cp >= 110 && winPct(best.cp) - winPct(L[1].cp) >= 15);
      if (!deep) continue;
      count.tactic++;
      emit({ kind: 'tactic', ...base, line, lineSan: sanLine(fen, line), solverMoves: n, cp: best.cp, mate: best.mate, feat, pvFeat, pv: sanLine(fen, best.pv.slice(0, 14)), second: brief(fen, L[1]), found: played === line[0], gameRefute: played === line[0] ? null : await refute(fen, played) });
      continue;
    }
    if (after == null) continue;
    const isDefend = before >= -100 && before <= 300 && before - after >= 200;
    if (isDefend && count.defend < 1 && tries.defend++ < 3) {
      const L = await eng.analyse(fen, D1, 3); const best = L[0], sec = L[1];
      if (!best || best.uci === played || best.cp < -90 || best.cp > 260 || !sec) continue;
      if (best.cp - sec.cp < 130 || winPct(best.cp) - winPct(sec.cp) < 12) continue;
      const gr = await refute(fen, played);
      if (!gr || best.cp - gr.cp < 180) continue;
      count.defend++;
      const bf = lineFeatures(fen, best.pv.slice(0, 10));
      emit({ kind: 'defend', ...base, line: [best.uci], lineSan: sanLine(fen, [best.uci]), cp: best.cp, feat: bf, pv: sanLine(fen, best.pv.slice(0, 12)), second: brief(fen, sec), third: brief(fen, L[2]), secondRefute: await refute(fen, sec.uci), gameRefute: gr });
      continue;
    }
    const isPos = i >= 16 && Math.abs(before) <= 200 && before - after >= 50 && before - after <= 170 && Math.abs(before - prev) <= 90;
    if (isPos && count.positional < 1 && totalMaterial(new Chess(fen)) >= 36 && tries.positional++ < 3) {
      const L = await eng.analyse(fen, D1, 3); const best = L[0], sec = L[1];
      if (!best || !sec || best.uci === played || best.cp > 180 || best.cp < -90) continue;
      const bf = lineFeatures(fen, best.pv.slice(0, 10));
      if (!bf.firstQuiet) continue;
      const gap = best.cp - sec.cp;
      if (gap < 45 || gap > 170) continue;
      const gr = await refute(fen, played);
      if (!gr || best.cp - gr.cp < 45) continue;
      count.positional++;
      emit({ kind: 'positional', ...base, line: [best.uci], lineSan: sanLine(fen, [best.uci]), cp: best.cp, feat: bf, pv: sanLine(fen, best.pv.slice(0, 12)), second: brief(fen, sec), third: brief(fen, L[2]), gameRefute: gr });
    }
  }
  fs.appendFileSync(doneFile, g.id + '\n');
  if (seen % 20 === 0) console.error(`shard ${shard}: ${seen} games, ${made} exercises`);
}
eng.quit();
console.error(`shard ${shard} done: ${seen} games, ${made} exercises`);
