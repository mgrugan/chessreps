// Lists tree nodes of a course that have no coach note yet.
//   node tools/missing-notes.mjs italian            -> all nodes without a note
//   node tools/missing-notes.mjs italian --traps    -> only nodes on trap lines
import { pathToFileURL } from 'node:url';
import { MASTERS } from '../js/courses.js';
const id = process.argv[2], onlyTraps = process.argv.includes('--traps');
const c = (await import(pathToFileURL(`js/courses/${id}.js`))).default;
const m = MASTERS.find(x => x.id === id);
const notes = {};
for (const p of [...(m?.noteParts || []), `${id}-traps`]) {
  try { Object.assign(notes, (await import(pathToFileURL(`js/notes/${p}.js`))).default.notes); } catch {}
}
const kids = new Map(), seen = new Set();
const pre = l => (l.fen ? l.fen + '|' : '');
const mine = (l, i) => { const st = l.fen ? l.fen.split(' ')[1] : 'w'; const mover = (st === 'w') === (i % 2 === 0) ? 'white' : 'black'; return mover === (l.color || c.color); };
c.lines.forEach(l => l.moves.forEach((_, i) => { const p = pre(l) + l.moves.slice(0, i).join(' '); if (!kids.has(p)) kids.set(p, new Set()); kids.get(p).add(l.moves[i]); }));
c.lines.forEach((l, li) => {
  if (onlyTraps && !l.trap) return;
  l.moves.forEach((mv, i) => {
    const k = pre(l) + l.moves.slice(0, i + 1).join(' ');
    if (seen.has(k) || notes[k]) return; seen.add(k);
    const tag = mine(l, i) ? 'OURS' : kids.get(pre(l) + l.moves.slice(0, i).join(' ')).size > 1 ? 'THEIR-BRANCH' : 'THEIRS';
    console.log(`${tag}\tline ${li + 1}\t${k}`);
  });
});
