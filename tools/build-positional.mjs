// Builds tactics/positional.json from mined candidates and their written explanations.
//   node tools/build-positional.mjs <cands.json>:<out1.json>,<out2.json> [<cands2.json>:<out...>] ...
// Each explanation file is an array of { idx, keep, theme, why, alts, level }.
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';

const THEMES = ['worstPiece', 'outpost', 'pawnBreak', 'rightTrade', 'prophylaxis', 'openFile', 'space', 'development'];
const puzzles = {}, themes = Object.fromEntries(THEMES.map(t => [t, []]));
const seenFen = new Set();
// SKIP="1:52,1:58" leaves out batch:idx pairs (borderline exercises)
const skip = new Set((process.env.SKIP || '').split(',').filter(Boolean));
let n = 0, batch = 0;
for (const arg of process.argv.slice(2)) {
  batch++;
  const [candFile, outs] = arg.split(':');
  const cands = JSON.parse(fs.readFileSync(candFile, 'utf8'));
  for (const f of outs.split(',')) {
    if (!fs.existsSync(f)) { console.error('missing', f); continue; }
    for (const e of JSON.parse(fs.readFileSync(f, 'utf8'))) {
      if (!e.keep || skip.has(`${batch}:${e.idx}`)) continue;
      const c = cands[e.idx];
      if (!c || !THEMES.includes(e.theme) || !e.why || e.why.length < 150) { console.error('skip', batch, e.idx, e.theme); continue; }
      if (seenFen.has(c.fen)) continue;
      // verify the stored moves are legal and the alternatives are legal quiet options
      const ch = new Chess(c.startFen);
      try { ch.move({ from: c.prevUci.slice(0, 2), to: c.prevUci.slice(2, 4), promotion: c.prevUci[4] }); } catch { console.error('bad prev', e.idx); continue; }
      if (ch.fen().split(' ').slice(0, 4).join(' ') !== c.fen.split(' ').slice(0, 4).join(' ')) { console.error('fen mismatch', e.idx); continue; }
      const legal = ch.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || ''));
      if (!legal.includes(c.bestUci)) { console.error('bad best', e.idx); continue; }
      const alts = (e.alts || []).filter(u => legal.includes(u) && u !== c.bestUci);
      const id = `pos${batch}_${String(e.idx).padStart(2, '0')}`;
      const level = Math.max(1000, Math.min(2000, Math.round(e.level || 1500)));
      puzzles[id] = [c.startFen, `${c.prevUci} ${c.bestUci}`, level, `positional ${e.theme}`, e.why.trim(), alts];
      themes[e.theme].push(id);
      seenFen.add(c.fen); n++;
    }
  }
}
for (const t of THEMES) themes[t].sort((a, b) => puzzles[a][2] - puzzles[b][2]);
fs.writeFileSync('tactics/positional.json', JSON.stringify({ puzzles, themes }));
console.log('exercises', n, Object.fromEntries(THEMES.map(t => [t, themes[t].length])));
