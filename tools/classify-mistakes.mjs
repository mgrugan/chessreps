// Classifies analysed mistakes (from analyze-games.mjs) into phases and tactical motifs.
//   node tools/classify-mistakes.mjs <mistakes.json> <games.json> <out-stats.json>
// Only aggregate counts are written: no positions, moves or game links.
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';

const [, , mFile, gFile, outFile] = process.argv;
const mistakes = JSON.parse(fs.readFileSync(mFile, 'utf8'));
const games = JSON.parse(fs.readFileSync(gFile, 'utf8'));
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const opp = c => (c === 'w' ? 'b' : 'w');

function matFor(ch, color) {
  let s = 0;
  for (const p of ch.board().flat()) if (p && p.type !== 'k') s += p.color === color ? VAL[p.type] : -VAL[p.type];
  return s;
}
function ray(from, to) { // squares beyond `to` on the line from->to
  const f = c => c.charCodeAt(0) - 97, r = c => +c[1] - 1;
  const df = Math.sign(f(to) - f(from)), dr = Math.sign(r(to) - r(from));
  if (!(df === 0 || dr === 0 || Math.abs(f(to) - f(from)) === Math.abs(r(to) - r(from)))) return [];
  const out = []; let x = f(to) + df, y = r(to) + dr;
  while (x >= 0 && x < 8 && y >= 0 && y < 8) { out.push(String.fromCharCode(97 + x) + (y + 1)); x += df; y += dr; }
  return out;
}

// Tags for a forcing line `pv` (uci[]) played from `fen` by the side to move.
function motifs(fen, pv, mate) {
  const tags = new Set();
  const ch = new Chess(fen);
  const me = ch.turn(), them = opp(me);
  const start = matFor(ch, me);
  const mat = [];
  let first = null;
  const before = new Chess(fen);
  for (let i = 0; i < Math.min(pv.length, 8); i++) {
    let m;
    try { m = ch.move({ from: pv[i].slice(0, 2), to: pv[i].slice(2, 4), promotion: pv[i][4] }); } catch { break; }
    if (i === 0) first = m;
    if (m.promotion && m.color === me) tags.add('promotion');
    mat.push(matFor(ch, me));
  }
  if (!first) return [];
  const final = mat[mat.length - 1];
  if (mate > 0) tags.add('mate');
  // sacrifice: we go down material early in the line, and still come out ahead (or mate)
  if (Math.min(...mat.slice(0, 4)) <= start - 2 && (final >= start + 1 || mate > 0)) tags.add('sacrifice');
  const after = new Chess(fen); after.move(first);
  // pieces the moved piece attacks after the first move
  const targets = [];
  for (const p of after.board().flat()) {
    if (!p || p.color !== them) continue;
    const att = after.attackers(p.square, me);
    if (!att.includes(first.to)) continue;
    const defended = after.attackers(p.square, them).length > 0;
    if (p.type === 'k' || VAL[p.type] > VAL[first.piece] || !defended) targets.push(p);
  }
  if (targets.length >= 2) tags.add('fork');
  // pin / skewer along a line by the moved bishop, rook or queen
  if ('brq'.includes(first.piece)) {
    for (const t of after.board().flat()) {
      if (!t || t.color !== them || !after.attackers(t.square, me).includes(first.to)) continue;
      for (const sq of ray(first.to, t.square)) {
        const b = after.get(sq);
        if (!b) continue;
        if (b.color === them) {
          if (VAL[b.type] > VAL[t.type] && t.type !== 'p') tags.add('pin');
          else if (VAL[t.type] > VAL[b.type] && VAL[t.type] > VAL[first.piece]) tags.add('skewer');
        }
        break;
      }
    }
  }
  // discovered attack: another of our pieces newly attacks a valuable/loose enemy piece
  for (const p of after.board().flat()) {
    if (!p || p.color !== them) continue;
    const now = after.attackers(p.square, me).filter(s => s !== first.to);
    const was = before.attackers(p.square, me).filter(s => s !== first.from);
    const fresh = now.filter(s => !was.includes(s));
    if (!fresh.length) continue;
    const mover = after.get(fresh[0]);
    const defended = after.attackers(p.square, them).length > 0;
    if (mover && (p.type === 'k' || VAL[p.type] > VAL[mover.type] || !defended)) tags.add('discoveredAttack');
  }
  if (first.captured && !tags.has('sacrifice') && mat[1] !== undefined && mat[1] >= start + 2) tags.add('hangingPiece');
  if (!first.captured && !first.san.includes('+') && !first.san.includes('#')) tags.add('quietMove');
  if (first.san.includes('+')) tags.add('check');
  if (final >= start + 2 || mate > 0) tags.add('winsMaterial');
  return [...tags];
}
const PRIORITY = ['mate', 'sacrifice', 'fork', 'pin', 'skewer', 'discoveredAttack', 'promotion', 'hangingPiece', 'quietMove'];
const primary = tags => PRIORITY.find(t => tags.includes(t)) || 'other';

const stats = { games: games.length, mistakes: 0, phase: {}, missed: {}, allowed: {}, positional: 0, byPhaseMotif: {}, openings: {}, avgFirstBlunderMove: 0 };
const firstBlunder = {};
for (const m of mistakes) {
  if (m.drop < 15) continue;
  stats.mistakes++;
  const phase = m.moveNo <= 12 ? 'opening' : m.material <= 30 ? 'endgame' : 'middlegame';
  stats.phase[phase] = (stats.phase[phase] || 0) + 1;
  const g = games[m.game - 1];
  const op = (g?.opening || '?');
  (stats.openings[op] ||= { side: g?.side, mistakes: 0, early: 0 }).mistakes++;
  if (phase === 'opening') stats.openings[op].early++;
  if (!(m.game in firstBlunder) || m.moveNo < firstBlunder[m.game]) firstBlunder[m.game] = m.moveNo;
  const bestTags = motifs(m.fen, m.best.pv || [], m.best.mate);
  let kind, tag;
  if (bestTags.includes('winsMaterial')) { kind = 'missed'; tag = primary(bestTags); }
  else {
    // what could the opponent do after the move played?
    const after = new Chess(m.fen); let ok = true;
    try { after.move(m.played); } catch { ok = false; }
    const punishPv = ok && m.punish?.pvSan ? (() => { const c = new Chess(after.fen()); const out = []; for (const s of m.punish.pvSan) { try { const x = c.move(s); out.push(x.from + x.to + (x.promotion || '')); } catch { break; } } return out; })() : [];
    const pTags = ok ? motifs(after.fen(), punishPv, m.punish?.mate) : [];
    if (pTags.includes('winsMaterial')) { kind = 'allowed'; tag = primary(pTags); }
    else { kind = 'positional'; }
  }
  if (kind === 'positional') { stats.positional++; continue; }
  stats[kind][tag] = (stats[kind][tag] || 0) + 1;
  const k = `${phase}:${tag}`;
  stats.byPhaseMotif[k] = (stats.byPhaseMotif[k] || 0) + 1;
}
const fb = Object.values(firstBlunder);
stats.avgFirstBlunderMove = fb.length ? Math.round(fb.reduce((a, b) => a + b, 0) / fb.length) : 0;
fs.writeFileSync(outFile, JSON.stringify(stats, null, 1));
console.log(JSON.stringify({ ...stats, openings: undefined }, null, 1));
