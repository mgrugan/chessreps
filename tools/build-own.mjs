// Assembles tactics/own.json: the exercises built from real games in the player's opening lines,
// plus the aggregate picture of the player's own mistakes (counts and descriptions only).
//   node tools/build-own.mjs <review.json> <userlines-full.json> <selected.json> <verified-prefix> <texts-dir> [--draft]
// texts-dir holds why-*.json ([{ key, keep, why, theme? }]) and sections-*.json ({ key: { summary: [], focus: [] } })
// and overall.json ({ headline, summary: [], when }). --draft fills missing explanations with a placeholder.
import { Chess } from '../vendor/chess.js';
import fs from 'node:fs';
import path from 'node:path';
import { SECTIONS, sectionOf } from './lib/sections.mjs';
import { labelMistakes } from './lib/profile.mjs';

const [, , reviewFile, linesFile, selFile, verPrefix, textDir, ...rest] = process.argv;
const DRAFT = rest.includes('--draft');
const review = labelMistakes(JSON.parse(fs.readFileSync(reviewFile, 'utf8')));
const userlines = JSON.parse(fs.readFileSync(linesFile, 'utf8'));
const sel = JSON.parse(fs.readFileSync(selFile, 'utf8'));
const readDir = (dir, pre) => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.startsWith(pre)).map(f => path.join(dir, f)) : [];
const ver = {};
for (const f of readDir(path.dirname(verPrefix), path.basename(verPrefix) + '.')) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l) { const v = JSON.parse(l); ver[v.key] = v; }
const why = {};
for (const f of readDir(textDir, 'why-')) for (const w of JSON.parse(fs.readFileSync(f, 'utf8'))) why[w.key] = w;
const secText = {};
for (const f of readDir(textDir, 'sections-')) Object.assign(secText, JSON.parse(fs.readFileSync(f, 'utf8')));
const overallText = fs.existsSync(path.join(textDir, 'overall.json')) ? JSON.parse(fs.readFileSync(path.join(textDir, 'overall.json'), 'utf8')) : { headline: '', summary: [], when: '' };

const SEVW = ['inaccuracy', 'mistake', 'blunder'];
const drawn = r => ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(r);
const gsec = Object.fromEntries(review.games.map(g => [g.game, sectionOf(g.side, g.first)]));
const puzzles = {}; const patterns = {}; const sections = [];
let dropped = 0;
for (const S of SECTIONS) {
  const games = review.games.filter(g => gsec[g.game] === S.key);
  const mist = review.mistakes.filter(m => m.section === S.key && m.pattern !== 'lost');
  const byPattern = {}; for (const m of mist) { const k = m.pattern === 'short' ? 'deep' : m.pattern; byPattern[k] = (byPattern[k] || 0) + 1; }
  const ids = { tactic: [], defend: [], positional: [] };
  // two exercises a move or two apart in the same game teach the same thing: keep the longer solution
  const list = sel.sections[S.key] || [];
  const usable = c => { const k = c.id + ':' + c.ply; return ver[k]?.ok && why[k]?.keep !== false && (why[k]?.why || DRAFT); };
  const twin = c => list.some(o => o !== c && o.id === c.id && Math.abs(o.ply - c.ply) <= 4 && usable(o) && ((ver[o.id + ':' + o.ply]?.line || o.line).length > (ver[c.id + ':' + c.ply]?.line || c.line).length || ((ver[o.id + ':' + o.ply]?.line || o.line).length === (ver[c.id + ':' + c.ply]?.line || c.line).length && o.ply > c.ply)));
  for (const c of list) {
    if (usable(c) && twin(c)) { dropped++; continue; }
    const key = c.id + ':' + c.ply; const v = ver[key]; const w = why[key];
    if (!v?.ok) { if (!DRAFT || v) { dropped++; continue; } }
    if (w && w.keep === false) { dropped++; continue; }
    if (!w?.why && !DRAFT) { dropped++; continue; }
    const line = v?.line || c.line;
    const id = 'o' + c.id + c.ply;
    // tempting wrong moves and what they run into
    const wrong = {};
    const add = (san, ref) => { if (!san || !ref?.line?.length) return; const ch = new Chess(c.fen); try { const m = ch.move(san); wrong[m.from + m.to + (m.promotion || '')] = ref.line.slice(0, 5).join(' '); } catch {} };
    if (c.gameRefute && c.gameRefute.move !== (v?.lineSan || c.lineSan)[0]) add(c.gameRefute.move, c.gameRefute);
    if (c.kind === 'defend' && c.secondRefute) add(c.secondRefute.move, c.secondRefute);
    let pat = c.pattern;
    if (c.kind === 'tactic' && v?.feat) pat = v.feat.sacrifice || c.pvFeat?.sacrifice ? 'sacrifice' : v.feat.firstQuiet ? 'quiet' : 'deep';
    const alts = (v?.others || []).filter(o => v.cp - o.cp <= 25).map(o => o.uci);
    puzzles[id] = [c.startFen, [c.prevUci, ...line].join(' '), c.level, `own ${c.kind} ${pat} ${S.key}`, (w?.why || 'Explanation pending.').trim(), alts, wrong];
    ids[c.kind].push(id); (patterns[pat] ||= { yours: 0, ids: [] }).ids.push(id);
  }
  for (const k of Object.keys(ids)) ids[k].sort((a, b) => puzzles[a][2] - puzzles[b][2]);
  const n = ids.tactic.length + ids.defend.length + ids.positional.length;
  if (!n) continue;
  const res = [games.filter(g => g.result === 'win').length, games.filter(g => drawn(g.result)).length, 0]; res[2] = games.length - res[0] - res[1];
  sections.push({ key: S.key, side: S.side, name: S.name, icon: S.icon, line: S.line,
    games: userlines.filter(l => l.section === S.key).length, recent: games.length, record: res,
    mistakes: mist.length, blunders: mist.filter(m => m.severity === 'blunder').length, byPattern,
    summary: secText[S.key]?.summary || [], focus: secText[S.key]?.focus || [], ids });
}
// overall picture
const M = review.mistakes.filter(m => m.pattern !== 'lost');
const byPattern = {}; for (const m of M) { const k = m.pattern === 'short' ? 'deep' : m.pattern; byPattern[k] = (byPattern[k] || 0) + 1; (patterns[k] ||= { yours: 0, ids: [] }).yours++; }
const g = review.games; const src = JSON.parse(fs.readFileSync(linesFile.replace('userlines-full.json', '../g30/rapid30.json'), 'utf8'));
const overall = { games: g.length, wins: g.filter(x => x.result === 'win').length, draws: g.filter(x => drawn(x.result)).length, losses: 0,
  ratingFrom: src[0]?.rating, ratingTo: src[src.length - 1]?.rating,
  mistakes: M.length, bySeverity: Object.fromEntries(SEVW.map(s => [s, M.filter(m => m.severity === s).length])), byPattern,
  byPhase: Object.fromEntries(['opening', 'middlegame', 'endgame'].map(p => [p, M.filter(m => m.phase === p).length])), ...overallText };
overall.losses = overall.games - overall.wins - overall.draws;
fs.writeFileSync('tactics/own.json', JSON.stringify({ built: new Date().toISOString().slice(0, 10), overall, patterns, sections, puzzles }));
console.log('exercises', Object.keys(puzzles).length, 'dropped', dropped, '| sections', sections.length);
for (const s of sections) console.log(s.key.padEnd(17), 'T', s.ids.tactic.length, 'D', s.ids.defend.length, 'P', s.ids.positional.length, '| recent', s.recent, s.record.join('-'), 'mistakes', s.mistakes);
console.log(Object.fromEntries(Object.entries(patterns).map(([k, v]) => [k, `${v.yours} yours / ${v.ids.length}`])));
