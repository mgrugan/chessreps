// Validates course lines and writes js/courses/<id>.js (run: node tools/build-courses.mjs)
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';

const COURSES = [
  { id: 'italian', file: 'italian.txt', title: 'The Italian Game', color: 'white',
    tiers: [['Essentials', 30, 'Most players start here'], ['Advanced', 60, 'For players rated 1400+'], ['Full Mastery', 122, 'For players rated 1800+']] },
  { id: 'caro-kann', file: 'caro-kann.txt', title: 'The Caro-Kann', color: 'black',
    tiers: [['Essentials', 19, 'Most players start here'], ['Full Mastery', 30, 'Every line in the course']] },
  { id: 'alapin', file: 'alapin.txt', title: 'Alapin Sicilian', color: 'white',
    tiers: [['Essentials', 20, 'Most players start here'], ['Full Mastery', 57, 'Every line in the course']] },
  { id: 'scandinavian', file: 'scandinavian.txt', title: 'Counter the Scandinavian', color: 'white',
    tiers: [['Essentials', 12, 'Most players start here'], ['Full Mastery', 38, 'Every line in the course']] },
  { id: 'french', file: 'french.txt', title: 'Counter the French', color: 'white',
    tiers: [['Essentials', 12, 'Most players start here'], ['Full Mastery', 30, 'Every line in the course']] },
  // fixedOrder: the file already lists the Essentials lines first
  { id: 'okelly', file: 'okelly.txt', title: "O'Kelly Sicilian", color: 'black', fixedOrder: true,
    tiers: [['Essentials', 16, 'Most players start here'], ['Full Mastery', 30, 'Every line in the course']] },
  { id: 'kan', file: 'kan.txt', title: 'Sicilian Kan', color: 'black',
    tiers: [['Essentials', 25, 'Most players start here'], ['Full Mastery', 52, 'Every line in the course']] },
  // generated with tools/generate-course.mjs from the Lichess masters explorer + Stockfish
  { id: 'caro-counter', file: 'caro-counter.txt', title: 'Counter the Caro-Kann', color: 'white',
    tiers: [['Essentials', 12, 'Most players start here'], ['Full Mastery', 27, 'Every line in the course']] },
  { id: 'open-sicilian', file: 'open-sicilian.txt', title: 'Counter the Sicilian: Open', color: 'white',
    tiers: [['Essentials', 12, 'Most players start here'], ['Full Mastery', 28, 'Every line in the course']] },
  // personal courses built from the player's own games (tools/analyze-games + make-personal-courses)
  { id: 'my-tactics', file: 'my-tactics.txt', title: 'Your Missed Tactics', color: 'white', fixedOrder: true, tiers: 'all' },
  { id: 'my-middlegame', file: 'my-middlegame.txt', title: 'Your Middlegame: Better Squares', color: 'white', fixedOrder: true, tiers: 'all' },
];

export function parsePgnMoves(pgn) {
  return pgn.replace(/\{[^}]*\}/g, '').replace(/\d+\.(\.\.)?/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)/g, '')
    .split(/\s+/).filter(Boolean);
}

let allOk = true;
for (const c of COURSES) {
  const raw = fs.readFileSync(`data/${c.file}`, 'utf8').trim().split('\n');
  // optional trap lines: data/traps/<id>.txt, rows "Trap: name|1. e4 ..."
  const trapFile = `data/traps/${c.id}.txt`;
  const trapRows = fs.existsSync(trapFile) ? fs.readFileSync(trapFile, 'utf8').trim().split('\n').filter(r => r.trim() && !r.startsWith('#')) : [];
  const firstTrap = raw.length;
  raw.push(...trapRows);
  const lines = raw.map((row, i) => {
    let name = '', pgn = row, fen = null, color = null;
    const parts = row.split('|');
    if (parts.length === 4) [name, color, fen, pgn] = parts;          // position-start line
    else if (parts.length === 2) [name, pgn] = parts;
    const sans = parsePgnMoves(pgn);
    const ch = fen ? new Chess(fen) : new Chess();
    const clean = [];
    for (const s of sans) {
      try { clean.push(ch.move(s).san); } catch (e) { console.error(`${c.id} line ${i + 1}: illegal ${s}`); allOk = false; break; }
    }
    const extra = fen ? { fen, color: color.trim() } : {};
    return i >= firstTrap ? { name: name.trim(), moves: clean, trap: true, ...extra } : { name, moves: clean, ...extra };
  });
  // repertoire consistency: we must always play the same move in the same position (by path)
  const chosen = new Map();
  lines.forEach((l, li) => l.moves.forEach((m, i) => {
    const startTurn = l.fen ? l.fen.split(' ')[1] : 'w';
    const mover = (startTurn === 'w') === (i % 2 === 0) ? 'white' : 'black';
    if (mover !== (l.color || c.color)) return;
    const key = (l.fen ? l.fen + '|' : '') + l.moves.slice(0, i).join(' ');
    if (chosen.has(key) && chosen.get(key).m !== m) { console.error(`${c.id}: line ${li + 1} plays ${m} but line ${chosen.get(key).li + 1} plays ${chosen.get(key).m} after "${key}"`); allOk = false; }
    else chosen.set(key, { m, li });
  }));
  fs.mkdirSync('js/courses', { recursive: true });
  const tiers = c.tiers === 'all' ? [['All positions', lines.length, 'Every position from your games']] : c.tiers;
  const out = { id: c.id, title: c.title, color: c.color, fixedOrder: !!c.fixedOrder, tiers: tiers.map(([name, count, sub]) => ({ name, count, sub })), lines };
  fs.writeFileSync(`js/courses/${c.id}.js`, `// Generated by tools/build-courses.mjs from data/${c.file}\nexport default ${JSON.stringify(out)};\n`);
  // node listing for note writing
  const seen = new Map();
  lines.forEach((l, li) => l.moves.forEach((m, i) => {
    const key = l.moves.slice(0, i + 1).join(' ');
    if (!seen.has(key)) seen.set(key, { ply: i, lines: [] });
    seen.get(key).lines.push(li + 1);
  }));
  const ours = c.color === 'white' ? 0 : 1;
  const parentKids = new Map();
  for (const k of seen.keys()) { const p = k.split(' ').slice(0, -1).join(' '); parentKids.set(p, (parentKids.get(p) || 0) + 1); }
  let txt = '', nOurs = 0, nBranch = 0;
  for (const [k, v] of seen) {
    const mine = v.ply % 2 === ours;
    const p = k.split(' ').slice(0, -1).join(' ');
    const branch = parentKids.get(p) > 1;
    if (mine) nOurs++; if (!mine && branch) nBranch++;
    txt += `${mine ? 'OURS ' : branch ? 'THEIR-BRANCH' : 'THEIRS'}\t${k}\n`;
  }
  console.log(c.id, 'lines', lines.length, 'nodes', seen.size, 'ours', nOurs, 'opp branch', nBranch);
}
if (!allOk) process.exit(1);
