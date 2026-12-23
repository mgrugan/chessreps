// Sanity check for tactics/own.json: every move of every exercise must be legal.
//   node tools/check-own.mjs [tactics/own.json]
import fs from 'node:fs';
import { Chess } from '../vendor/chess.js';

const own = JSON.parse(fs.readFileSync(process.argv[2] || 'tactics/own.json', 'utf8'));
const uci = (g, m) => g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
let bad = 0, n = 0;
const fail = (id, msg) => { bad++; console.log('BAD', id, msg); };
for (const [id, p] of Object.entries(own.puzzles)) {
  n++;
  const [fen, line, level, themes, why, alts = [], wrong = {}] = p;
  try {
    const g = new Chess(fen);
    const moves = line.split(' ');
    uci(g, moves[0]);
    const start = g.fen();
    for (const m of moves.slice(1)) uci(g, m);
    if (moves.length % 2) fail(id, 'line does not end on a solver move');
    for (const a of alts) { const h = new Chess(start); uci(h, a); }
    for (const [w, ref] of Object.entries(wrong)) {
      if (w === moves[1]) fail(id, 'solution listed as a wrong move');
      const h = new Chess(start); uci(h, w);
      for (const s of ref.split(' ')) h.move(s);
    }
    if (!why || why.length < 150) fail(id, 'explanation missing or too short');
    if (!/^own (tactic|defend|positional) /.test(themes)) fail(id, 'themes ' + themes);
    if (!(level > 600 && level < 2600)) fail(id, 'level ' + level);
  } catch (e) { fail(id, e.message); }
}
const listed = new Set(own.sections.flatMap(s => Object.values(s.ids).flat()));
for (const id of listed) if (!own.puzzles[id]) fail(id, 'listed in a section but missing');
for (const id of Object.keys(own.puzzles)) if (!listed.has(id)) fail(id, 'not in any section');
console.log(n, 'exercises checked,', bad, 'problems');
process.exit(bad ? 1 : 0);
