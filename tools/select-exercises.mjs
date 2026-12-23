// Chooses which mined exercises go into each opening section, steered by the player's own
// mistake profile: more of the kinds of position they get wrong, in structures close to theirs.
//   node tools/select-exercises.mjs <review.json> <userlines-full.json> <mined-prefix> <out.json> [--per 40]
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';
import path from 'node:path';
import { SECTIONS } from './lib/sections.mjs';
import { PATTERNS, labelMistakes } from './lib/profile.mjs';
import { pawnKey, pawnDistance, lineFeatures } from './lib/features.mjs';

const [, , reviewFile, linesFile, minedPrefix, outFile, ...rest] = process.argv;
const PER = +(rest[rest.indexOf('--per') + 1] || 40) || 40;
// --have <dir>: exercises that already have a written explanation (why-*.json) are always kept
const haveDir = rest.includes('--have') ? rest[rest.indexOf('--have') + 1] : null;
// exercises a writer rejected, or that failed deeper verification (--verified <prefix>), are never picked again
const have = new Set(), rejected = new Set();
if (haveDir && fs.existsSync(haveDir)) for (const f of fs.readdirSync(haveDir)) if (f.startsWith('why-')) for (const w of JSON.parse(fs.readFileSync(path.join(haveDir, f), 'utf8'))) (w.keep !== false ? have : rejected).add(w.key);
const verPrefix = rest.includes('--verified') ? rest[rest.indexOf('--verified') + 1] : null;
if (verPrefix) for (const f of fs.readdirSync(path.dirname(verPrefix))) if (f.startsWith(path.basename(verPrefix) + '.')) for (const l of fs.readFileSync(path.join(path.dirname(verPrefix), f), 'utf8').split('\n')) if (l) { const v = JSON.parse(l); if (!v.ok) rejected.add(v.key); }
const review = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
const userlines = JSON.parse(fs.readFileSync(linesFile, 'utf8'));
labelMistakes(review);
const SEV = { blunder: 3, mistake: 2, inaccuracy: 1 };
const profile = {}, global = {};
for (const m of review.mistakes) {
  const pat = m.pattern;
  if (pat === 'lost') continue;
  const key = pat === 'short' ? 'deep' : pat;
  global[key] = (global[key] || 0) + SEV[m.severity];
  if (m.section) { profile[m.section] ||= {}; profile[m.section][key] = (profile[m.section][key] || 0) + SEV[m.severity]; }
}
const gTot = Object.values(global).reduce((a, b) => a + b, 0);

// ---- pawn skeletons of the player's own positions per section (for similarity only; never published)
const userPawns = {};
for (const l of userlines) {
  if (!l.section) continue;
  const ch = new Chess(); const arr = (userPawns[l.section] ||= []);
  l.full.forEach((san, i) => { try { ch.move(san); } catch { return; } if (i >= 11 && i % 4 === 3) arr.push({ ply: i + 1, key: pawnKey(ch.fen()), w: l.w }); });
}
function similarity(c) {
  const arr = userPawns[c.sec] || []; const k = pawnKey(c.fen); let best = 99;
  for (const u of arr) { if (Math.abs(u.ply - c.ply) > 12) continue; const d = pawnDistance(k, u.key) - (u.w >= 2 ? 0.5 : 0); if (d < best) best = d; }
  return best;
}

// ---- candidates
function candPattern(c) {
  if (c.kind === 'positional') return 'positional';
  if (c.kind === 'defend') return (c.gameRefute.feat.gainMove ?? 9) <= 1 ? 'defend-now' : 'defend-deep';
  if (c.feat.sacrifice || c.pvFeat?.sacrifice) return 'sacrifice';
  if (c.feat.firstQuiet) return 'quiet';
  return 'deep';
}
function level(c) {
  let r;
  if (c.kind === 'tactic') r = 1350 + 130 * (c.solverMoves - 1) + (c.feat.firstQuiet ? 200 : 0) + (c.feat.sacrifice || c.pvFeat?.sacrifice ? 150 : 0) + (c.found ? -80 : 60) + (c.solverMoves === 1 ? 150 : 0);
  else if (c.kind === 'defend') { const g = c.gameRefute.feat.gainMove ?? 4; r = 1450 + (g >= 3 ? 220 : g === 2 ? 110 : 0) + (c.feat.firstQuiet ? 120 : 0); }
  else r = 1500 + (c.cp - c.second.cp < 70 ? 150 : 0) + (c.ply > 40 ? 80 : 0);
  return Math.max(1250, Math.min(2200, Math.round(r / 10) * 10));
}
const dir = path.dirname(minedPrefix), base = path.basename(minedPrefix);
const cands = []; const seenFen = new Set();
for (const f of fs.readdirSync(dir)) {
  if (!f.startsWith(base + '.') || !f.endsWith('.jsonl')) continue;
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    if (!line) continue; let c; try { c = JSON.parse(line); } catch { continue; }
    if (rejected.has(c.id + ':' + c.ply)) continue;
    const fk = c.fen.split(' ').slice(0, 2).join(' ');
    if (seenFen.has(fk)) continue; seenFen.add(fk);
    c.feat = lineFeatures(c.fen, c.kind === 'tactic' ? c.line : c.pv); if (c.kind === 'tactic') c.pvFeat = lineFeatures(c.fen, c.pv);
    c.pattern = candPattern(c); c.level = level(c); c.sim = similarity(c);
    c.phase = c.material <= 26 ? 'endgame' : c.ply < 24 ? 'opening' : 'middlegame';
    // quality score inside a pattern
    let s = Math.max(0, 10 - c.sim) * 1.2 + Math.min(c.d, 14) * 0.5;
    if (c.kind === 'tactic') s += Math.min(c.solverMoves, 4) * 2 + (c.feat.quietMoves || 0) + (c.mate ? -1 : 0) + (c.cp > 900 && !c.mate ? -1 : 0);
    if (c.kind === 'defend') s += Math.min(c.gameRefute.feat.gainMove ?? 3, 4) * 1.5 + (c.cp >= -30 ? 1.5 : 0);
    if (c.kind === 'positional') s += (c.cp >= -40 ? 2 : 0) + (c.cp - c.second.cp >= 70 ? 1.5 : 0);
    if (c.phase === 'endgame') s -= 2;
    if (have.has(c.id + ':' + c.ply)) s += 100;
    c.score = Math.round(s * 10) / 10;
    cands.push(c);
  }
}
const out = { profile, global, sections: {}, available: {} };
for (const S of SECTIONS) {
  const pool = cands.filter(c => c.sec === S.key); if (!pool.length) continue;
  const prof = profile[S.key] || {};
  const weight = Object.fromEntries(PATTERNS.map(p => [p, (prof[p] || 0) + 8 * (global[p] || 0) / gTot + 0.5]));
  const wTot = Object.values(weight).reduce((a, b) => a + b, 0);
  const byPat = Object.fromEntries(PATTERNS.map(p => [p, pool.filter(c => c.pattern === p).sort((a, b) => b.score - a.score)]));
  out.available[S.key] = Object.fromEntries(PATTERNS.map(p => [p, byPat[p].length]));
  const T = Math.min(PER, pool.length); const chosen = []; const perGame = {};
  const take = (p, n) => { let k = 0; while (k < n && byPat[p].length) { const c = byPat[p].shift(); if ((perGame[c.id] || 0) >= 2) continue; perGame[c.id] = (perGame[c.id] || 0) + 1; chosen.push(c); k++; } return k; };
  for (const p of PATTERNS) take(p, Math.max(3, Math.round(T * weight[p] / wTot)));
  // fill what is left with the best remaining, the player's heaviest patterns first
  const order = [...PATTERNS].sort((a, b) => weight[b] - weight[a]);
  let guard = 0; while (chosen.length < T && guard++ < 200) for (const p of order) { if (chosen.length >= T) break; take(p, 1); }
  out.sections[S.key] = chosen.slice(0, Math.max(T, chosen.length));
}
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('global profile', global);
for (const S of SECTIONS) if (out.sections[S.key]) { const c = out.sections[S.key]; const n = {}; for (const x of c) n[x.pattern] = (n[x.pattern] || 0) + 1; console.log(S.key.padEnd(17), String(c.length).padStart(3), JSON.stringify(n), '| available', JSON.stringify(out.available[S.key]), '| you', JSON.stringify(profile[S.key] || {})); }
