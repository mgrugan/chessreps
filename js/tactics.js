// Tactics trainer: learn a motif (blocked), mixed spaced practice (interleaved + retrieval),
// Woodpecker cycles (repeat one set faster), and "Spot the pattern" recognition drills.
import { Chessground } from '../vendor/chessground.min.js';
import { Chess } from '../vendor/chess.js';
import { LESSONS, LESSON_BY_ID, tagName } from './tactics-lessons.js';
import { OWN_PATTERNS, OWN_KINDS, POSITIONAL_LESSONS } from './tactics-personal.js';
import { getSettings } from './store.js';
import { applyTheme } from './theme.js';
import { haptic, confetti, toast } from './fx.js';
import { startTimer } from './timer.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DAY = 86400000;
const settings = getSettings();
applyTheme(settings);
startTimer();
const buzz = k => { if (settings.haptics) haptic(k); };

// ---------------------------------------------------------------- data + progress
const DB = await (await fetch(new URL('../tactics/puzzles.json', import.meta.url))).json();
const P = DB.puzzles;                       // id -> [fen, moves, rating, themes, why?, alternatives?]
const THEME_IDS = DB.themes;                // theme -> [ids sorted by rating]
// optional personalised data
//   own.json        exercises built from real games in the player's own opening lines, chosen by their mistake profile
//   positional.json explained quiet positions from master games
const loadJson = async f => { try { const r = await fetch(new URL('../tactics/' + f, import.meta.url)); return r.ok ? await r.json() : null; } catch { return null; } };
const [OWN, POS] = await Promise.all([loadJson('own.json'), loadJson('positional.json')]);
if (OWN) Object.assign(P, OWN.puzzles);       // own: [startFen, moves, level, 'own <kind> <pattern> <section>', why, alts, { wrongUci: refutation }]
if (POS) Object.assign(P, POS.puzzles);

// every trainable section: base patterns plus the personalised ones
const SECTIONS = {};
for (const l of LESSONS) SECTIONS[l.id] = { ...l, kind: 'pattern', pool: THEME_IDS[l.id] || [] };
if (OWN) {
  for (const o of OWN.sections) {
    const pool = [...o.ids.tactic, ...o.ids.defend, ...o.ids.positional];
    if (pool.length) SECTIONS['op:' + o.key] = { ...o, id: 'op:' + o.key, kind: 'opening', pool };
  }
  for (const L of OWN_PATTERNS) {
    const pool = OWN.patterns?.[L.key]?.ids || [];
    if (pool.length) SECTIONS['mp:' + L.key] = { ...L, id: 'mp:' + L.key, kind: 'mistake', pool, yours: OWN.patterns[L.key].yours || 0 };
  }
}
if (POS) for (const L of POSITIONAL_LESSONS) if (POS.themes?.[L.id]?.length) SECTIONS['pos:' + L.id] = { ...L, id: 'pos:' + L.id, kind: 'positional', group: 'Positional play', pool: POS.themes[L.id] };
const isOwn = id => P[id][3].startsWith('own ');
const ownKind = id => isOwn(id) ? P[id][3].split(' ')[1] : null;
const isPositional = id => P[id][3].startsWith('positional') || ownKind(id) === 'positional';
const explained = id => isOwn(id) || P[id][3].startsWith('positional');      // has a written explanation, no Lichess rating
const sectionFor = t => LESSON_BY_ID[t] || SECTIONS['pos:' + t] || SECTIONS['mp:' + t] || SECTIONS['op:' + t];
const KEY = 'openreps:tactics';
function loadState() {
  try { return { rating: 1400, srs: {}, themes: {}, learned: {}, wood: null, log: [], spot: { best: 0 }, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return { rating: 1400, srs: {}, themes: {}, learned: {}, wood: null, log: [], spot: { best: 0 } }; }
}
let st = loadState();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
const themesOf = id => P[id][3].split(' ');
const ratingOf = id => P[id][2];

// spaced repetition per puzzle: stage -> next interval (days)
const INTERVALS = [0, 1, 3, 7, 16, 35, 80, 180];
function schedule(id, ok) {
  const s = st.srs[id] || { stage: 0, lapses: 0, seen: 0 };
  s.seen++; s.last = Date.now();
  if (ok) { s.stage = Math.min(INTERVALS.length - 1, (s.stage || 0) + (s.seen === 1 ? 2 : 1)); }
  else { s.stage = 1; s.lapses++; }
  s.due = Date.now() + INTERVALS[s.stage] * DAY;
  st.srs[id] = s;
}
const dueIds = () => Object.entries(st.srs).filter(([id, s]) => s.due <= Date.now() && P[id]).sort((a, b) => a[1].due - b[1].due).map(([id]) => id);
function recordTheme(id, ok, ms, section) {
  const keys = themesOf(id).filter(t => LESSON_BY_ID[t]);
  if (isOwn(id)) { const [, , pat, sec] = themesOf(id); keys.push('mp:' + pat, 'op:' + sec); }
  else if (section && !keys.includes(section)) keys.push(section);
  for (const t of keys) {
    const r = st.themes[t] || { tries: 0, ok: 0, ms: 0 };
    r.tries++; if (ok) r.ok++; r.ms += Math.min(ms, 180000);
    st.themes[t] = r;
  }
}
function updateRating(id, ok) {
  const exp = 1 / (1 + 10 ** ((ratingOf(id) - st.rating) / 400));
  const k = st.log.length < 30 ? 40 : 20;   // settle quickly at first
  st.rating = Math.round(Math.max(400, st.rating + k * ((ok ? 1 : 0) - exp)));
}
const mastery = t => { const r = st.themes[t]; if (!r || !r.tries) return 0; return Math.min(1, r.tries / 25) * (r.ok / r.tries); };

// ---------------------------------------------------------------- board + puzzle player
const cg = Chessground($('#board'), {
  coordinates: true, animation: { duration: 220 }, highlight: { lastMove: true, check: true },
  movable: { free: false, showDests: true, events: { after: (o, d) => onMove(o, d) } }, premovable: { enabled: false },
  drawable: { enabled: true },
});
new ResizeObserver(() => cg.redrawAll()).observe($('#board-wrap'));

let cur = null;   // { id, chess, moves[], ply, failed, hinted, start, onDone, color }
function dests(ch) { const d = new Map(); for (const m of ch.moves({ verbose: true })) { if (!d.has(m.from)) d.set(m.from, []); d.get(m.from).push(m.to); } return d; }
function sync(shapes = []) {
  const ch = cur.chess; const h = ch.history({ verbose: true }); const last = h[h.length - 1];
  const mine = ch.turn() === cur.color[0] && !cur.done;
  cg.set({ fen: ch.fen(), orientation: cur.color, turnColor: ch.turn() === 'w' ? 'white' : 'black', lastMove: last ? [last.from, last.to] : cur.lastMove,
    check: ch.inCheck() ? (ch.turn() === 'w' ? 'white' : 'black') : false, movable: { color: mine ? cur.color : undefined, dests: mine ? dests(ch) : new Map() } });
  cg.setAutoShapes(shapes);
}
const uciOf = m => m.from + m.to + (m.promotion || '');
function playUci(uci) { const m = cur.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); cur.ply++; return m; }

function startPuzzle(id, opts) {
  const [fen, mv] = P[id];
  const ch = new Chess(fen);
  const first = mv.split(' ');
  const color = ch.turn() === 'w' ? 'black' : 'white';   // the solver moves after the opponent's first move
  cur = { id, chess: ch, moves: first, ply: 0, failed: false, hinted: false, done: false, color, start: 0, ...opts };
  setTag(opts.showTheme ? tagChips(id, opts.showTheme) : '');
  setNote(opts.intro || '');
  setPrompt('');
  setActions([]);
  sync();
  setTimeout(() => {
    if (cur?.id !== id) return;
    const m = playUci(cur.moves[0]);
    if (settings.haptics) haptic('move');
    sync();
    cur.start = Date.now();
    const who = color === 'white' ? 'White' : 'Black'; const n = Math.ceil((cur.moves.length - 1) / 2);
    const k = ownKind(id);
    setPrompt(opts.prompt || (k === 'tactic' ? (n > 1 ? `${who} to move. There is a win here — it takes ${n} exact moves.` : `${who} to move. One move is far stronger than the rest, and it is not obvious.`)
      : k === 'defend' ? `${who} to move. Careful: only one move holds. Work out what they are threatening first.`
      : isPositional(id) ? `${who} to move. No tactic here — find the best positional move.` : `${who} to move — find the best move.`), 'info');
    setActions([{ label: '💡 Hint', onClick: hint }, { label: 'Show solution', onClick: reveal }]);
    void m;
  }, 650);
}
function onMove(orig, dest) {
  if (!cur || cur.done) return;
  const want = cur.moves[cur.ply];
  const test = new Chess(cur.chess.fen());
  let m;
  try { m = test.move({ from: orig, to: dest, promotion: want?.slice(0, 4) === orig + dest && want[4] ? want[4] : 'q' }); } catch { sync(); return; }
  const lastMove = cur.ply === cur.moves.length - 1;
  const alt = lastMove && (P[cur.id][5] || []).includes(uciOf(m)) && uciOf(m) !== want;
  if (alt) cur.altPlayed = m.san;
  if (uciOf(m) === want || alt || (lastMove && test.isCheckmate())) {
    playUci(uciOf(m)); buzz(m.captured ? 'capture' : 'move'); sync();
    if (cur.ply >= cur.moves.length) return finish(true);
    setPrompt('✓ Good — keep going', 'good');
    setTimeout(() => { if (!cur || cur.done) return; playUci(cur.moves[cur.ply]); sync(); if (cur.ply >= cur.moves.length) finish(true); else setPrompt('Your move again.', 'info'); }, 450);
  } else {
    buzz('wrong');
    cur.failed = true;
    cg.set({ fen: test.fen(), lastMove: [orig, dest] });
    const wrap = $('#board-wrap'); wrap.classList.remove('shake'); void wrap.offsetWidth; wrap.classList.add('shake');
    setTimeout(() => sync(), 400);
    const refute = P[cur.id][6]?.[uciOf(m)];
    setPrompt(refute ? (ownKind(cur.id) === 'positional' ? `✗ ${esc(m.san)} is the natural move, but it is weaker. A likely continuation: ${esc(refute)}. Try again.` : `✗ ${esc(m.san)} is the tempting move, and it fails: ${esc(refute)}. Try again.`) : `✗ ${esc(m.san)} isn't it. Try again — or take a hint.`, 'bad');
  }
}
function hint() {
  if (!cur || cur.done) return;
  cur.hinted = true; cur.failed = true;
  const u = cur.moves[cur.ply];
  sync([{ orig: u.slice(0, 2), brush: 'blue' }]);
  const lesson = themesOf(cur.id).map(sectionFor).find(Boolean);
  setPrompt(isOwn(cur.id) ? 'Hint: the highlighted piece moves.' : lesson ? `Hint: look for a <b>${esc(lesson.name.toLowerCase())}</b> — and the highlighted piece.` : 'Hint: the highlighted piece moves.', 'info');
}
async function reveal() {
  if (!cur || cur.done) return;
  cur.failed = true;
  const id = cur.id;
  while (cur && cur.id === id && cur.ply < cur.moves.length) { playUci(cur.moves[cur.ply]); sync(); await new Promise(r => setTimeout(r, 650)); }
  if (cur && cur.id === id) finish(false);
}
function finish(solvedLine) {
  cur.done = true;
  const ok = solvedLine && !cur.failed;
  const ms = Date.now() - cur.start;
  sync();
  const sanLine = (() => { const c = new Chess(P[cur.id][0]); return cur.moves.map((u, i) => { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return i === 0 ? null : m.san; }).filter(Boolean); })();
  setTag(tagChips(cur.id, true));
  const lessons = themesOf(cur.id).map(sectionFor).filter(Boolean);
  const why = P[cur.id][4];
  setNote(`<p><b>${ok ? 'Solved!' : cur.altPlayed ? 'Best move' : 'Solution'}:</b> ${esc(sanLine.join(' '))}</p>` +
    (cur.altPlayed ? `<p class="tx-small">Your ${esc(cur.altPlayed)} is also a good move here.</p>` : '') +
    (why ? why.split('\n').map(x => `<p>${esc(x)}</p>`).join('') : lessons[0] ? `<p>${esc(lessons[0].idea)}</p>` : '') +
    (isOwn(cur.id) ? `<p class="tx-small">Built from a real game in this opening line · level ${ratingOf(cur.id)}</p>`
      : explained(cur.id) ? `<p class="tx-small">Position from a master game in your opening · level ${ratingOf(cur.id)}</p>`
      : `<p class="tx-small">Puzzle rating ${ratingOf(cur.id)} · <a href="https://lichess.org/training/${cur.id}" target="_blank" rel="noopener">open on Lichess</a></p>`));
  if (!cur.keepPrompt) setPrompt(ok ? `✓ Solved in ${(ms / 1000).toFixed(1)}s` : '✗ Missed — it will come back soon', ok ? 'good' : 'bad');
  buzz(ok ? 'done' : 'wrong');
  cur.onDone?.({ id: cur.id, ok, ms, hinted: cur.hinted });
}
function tagChips(id, reveal) {
  if (!reveal) return '';
  const own = isOwn(id);
  const tags = own ? [...new Set(themesOf(id).slice(2))].filter(sectionFor) : themesOf(id).filter(t => sectionFor(t) || ['mateIn4', 'mateIn5', 'underPromotion', 'enPassant'].includes(t));
  return tags.map(t => `<span class="tx-tag">${sectionFor(t)?.icon || ''} ${esc(sectionFor(t)?.name || tagName(t))}</span>`).join('');
}
function setTag(h) { $('#tx-tag').innerHTML = h; }
function setNote(h) { $('#tx-note').innerHTML = h; }
function setPrompt(h, cls = '') { const p = $('#tx-prompt'); p.className = 'prompt ' + cls; p.innerHTML = h; }
function setActions(btns) {
  const box = $('#tx-actions'); box.innerHTML = '';
  for (const b of btns) { if (!b) continue; const el = document.createElement('button'); el.className = 'bbtn ' + (b.cls || ''); el.innerHTML = b.label; el.onclick = () => { buzz('tap'); b.onClick(); }; box.appendChild(el); }
}
function setProgress(i, n, label) { $('#tx-pbar').style.width = Math.max(3, (i / n) * 100) + '%'; $('#tx-count').textContent = label || `${Math.min(i + 1, n)}/${n}`; }

// ---------------------------------------------------------------- picking puzzles
const seenIds = () => new Set(Object.keys(st.srs));
function pickNew(themes, target, avoid = new Set(), spread = 150) {
  const seen = seenIds();
  for (const w of [spread, spread * 2, spread * 4, 3000]) {
    const pool = [];
    for (const t of themes) for (const id of THEME_IDS[t] || []) if (!seen.has(id) && !avoid.has(id) && Math.abs(ratingOf(id) - target) <= w) pool.push(id);
    if (pool.length) return pool[(Math.random() * pool.length) | 0];
  }
  return null;
}
// weakest-first weighting with variety: never the same lead theme twice in a row
function pickFromPool(pool, target, avoid = new Set()) {
  const seen = seenIds();
  for (const w of [200, 400, 800, 3000]) {
    const c = pool.filter(id => !seen.has(id) && !avoid.has(id) && Math.abs(ratingOf(id) - target) <= w);
    if (c.length) return c[(Math.random() * c.length) | 0];
  }
  return null;
}
function weightedThemes() {
  const learned = Object.keys(st.learned);
  const base = learned.length >= 3 ? learned : LESSONS.slice(0, 8).map(l => l.id);
  const all = LESSONS.map(l => l.id).filter(t => THEME_IDS[t]?.length);
  // mostly learned themes, some from everything (interleaving needs variety)
  const easy = OWN ? { mateIn1: 0.1, hangingPiece: 0.4 } : {};      // with a personal profile loaded, one-movers are mostly skipped
  return t => (base.includes(t) ? 3 : 1) * (1.6 - mastery(t)) * (all.includes(t) ? 1 : 0) * (easy[t] ?? 1);
}
function pickTheme(exclude) {
  const w = weightedThemes();
  const opts = LESSONS.map(l => l.id).filter(t => t !== exclude && THEME_IDS[t]?.length).map(t => [t, w(t)]).filter(x => x[1] > 0);
  let r = Math.random() * opts.reduce((a, b) => a + b[1], 0);
  for (const [t, x] of opts) { r -= x; if (r <= 0) return t; }
  return opts[0][0];
}

// ---------------------------------------------------------------- session runner
let session = null;  // { kind, queue: [ids], i, results: [], requeue: Map }
function runSession(kind, ids, opts = {}) {
  session = { kind, queue: [...ids], i: 0, results: [], opts, started: Date.now() };
  show('play');
  next();
}
function next() {
  const s = session;
  if (s.i >= s.queue.length) return endSession();
  const id = s.queue[s.i];
  setProgress(s.i, s.queue.length, s.opts.counter?.(s) );
  const isReview = !!st.srs[id] && s.kind !== 'learn';
  startPuzzle(id, {
    showTheme: s.opts.showTheme ? true : false,
    intro: s.opts.introFor?.(id) || (isReview ? '<p class="tx-small">🔁 Review — you have seen this one before.</p>' : ''),
    onDone: r => {
      s.results.push(r);
      const firstTime = !st.srs[id];
      if (s.kind !== 'woodpecker' || firstTime) { recordTheme(id, r.ok, r.ms, s.opts.section); }
      if (firstTime && s.kind !== 'woodpecker' && !explained(id)) updateRating(id, r.ok);
      schedule(id, r.ok);
      st.log.push({ id, ok: r.ok, ms: r.ms, t: Date.now(), k: s.kind }); if (st.log.length > 400) st.log.splice(0, st.log.length - 400);
      // missed: comes back 3 puzzles later in this session (retrieval practice), once
      if (!r.ok && s.kind !== 'woodpecker' && !s.queue.slice(s.i + 1).includes(id)) s.queue.splice(Math.min(s.queue.length, s.i + 4), 0, id);
      s.opts.after?.(r);
      save();
      setActions([{ label: s.i + 1 >= s.queue.length ? 'Finish →' : 'Next →', cls: 'primary', onClick: () => { s.i++; next(); } }]);
      if (r.ok && s.opts.autoNext) setTimeout(() => { if (session === s && cur?.id === id) { s.i++; next(); } }, 900);
    },
  });
}
function endSession() {
  const s = session; const n = s.results.length; const ok = s.results.filter(r => r.ok).length;
  const mins = ((Date.now() - s.started) / 60000).toFixed(1);
  if (ok / Math.max(1, n) >= 0.8 && settings.confetti) confetti();
  s.opts.onEnd?.(s);
  cur = null;
  cg.set({ fen: '8/8/8/8/8/8/8/8 w - - 0 1', lastMove: undefined }); cg.setAutoShapes([]);
  setTag(''); setNote(`<p><b>Session complete.</b> ${ok}/${n} solved first time in ${mins} min. Tactics rating: <b>${st.rating}</b>.</p>${s.opts.summary ? s.opts.summary(s) : ''}`);
  setPrompt('');
  setActions([{ label: 'Back to tactics', cls: 'primary', onClick: () => home() }, s.opts.again && { label: 'Another round', onClick: s.opts.again }]);
  setProgress(1, 1, 'Done');
}

// ---------------------------------------------------------------- modes
function mixed() {
  const due = dueIds().slice(0, 8);
  const ids = [...due];
  let lastTheme = null;
  const avoid = new Set(ids);
  const personal = Object.values(SECTIONS).filter(x => x.kind !== 'pattern');
  let guard = 0;
  while (ids.length < 20 && guard++ < 200) {
    let id = null, t = null;
    if (personal.length && Math.random() < 0.45) {
      // the player's own openings first (more where they make more mistakes), then mistake patterns, then master positions
      const w = personal.map(x => [x, (1.6 - mastery(x.id)) * (x.kind === 'opening' ? 1 + Math.min(4, (x.mistakes || 0) / 6) : x.kind === 'mistake' ? 0.6 : 0.3)]);
      let r = Math.random() * w.reduce((a, b) => a + b[1], 0);
      const sec = (w.find(x => (r -= x[1]) <= 0) || w[0])[0];
      id = pickFromPool(sec.pool, st.rating, avoid); t = sec.id;
    } else { t = pickTheme(lastTheme); id = pickNew([t], st.rating, avoid); }
    if (!id) continue;
    ids.splice((Math.random() * (ids.length + 1)) | 0, 0, id);   // interleave new with reviews
    avoid.add(id); lastTheme = t;
  }
  runSession('mixed', ids, { showTheme: false, again: mixed });
}

function learnTheme(t, sub) {
  const L = SECTIONS[t];
  const seen = seenIds();
  const all = !sub ? L.pool : L.kind === 'opening' ? L.ids[sub] : L.pool.filter(id => themesOf(id).includes(sub));
  const personal = L.kind === 'opening' || L.kind === 'mistake';
  let pool = all.filter(id => !seen.has(id));
  // personal sets are small: when everything has been seen, go round again starting with the ones you got wrong
  if (!pool.length && personal) pool = [...all].sort((a, b) => (st.srs[a]?.lvl ?? 0) - (st.srs[b]?.lvl ?? 0));
  let ids = [];
  const n = L.kind === 'positional' ? 6 : personal ? 8 : 10;
  if (personal) {
    // easier first, but never in a fixed order
    ids = [...pool].sort((a, b) => ratingOf(a) + Math.random() * 250 - ratingOf(b) - Math.random() * 250).slice(0, n);
  } else {
    // a gentle ramp: from below your rating up to it
    const pickNear = r => { let best = null; for (const id of pool) if (!best || Math.abs(ratingOf(id) - r) < Math.abs(ratingOf(best) - r)) best = id; if (best) pool.splice(pool.indexOf(best), 1); return best; };
    for (let k = 0; k < n; k++) { const id = pickNear(st.rating - 350 + k * 45 + (Math.random() - 0.5) * 60); if (id) ids.push(id); }
  }
  if (!ids.length) { toast('You have seen every exercise in this section — they will come back as reviews in mixed training.'); return; }
  const name = !sub ? L.name : L.kind === 'opening' ? `${OWN_KINDS[sub].name} · ${L.name}` : `${LESSON_BY_ID[sub]?.name || sub} in the ${L.name}`;
  const pass = s => s.results.filter(r => r.ok).length >= Math.ceil(s.results.length * 0.6);
  runSession('learn', ids, {
    section: t,
    showTheme: L.kind === 'pattern',
    introFor: () => `<p class="tx-small">${esc(L.icon)} ${L.kind === 'opening' ? 'Opening' : L.kind === 'positional' ? 'Positional theme' : L.kind === 'mistake' ? 'Your pattern' : 'Pattern'}: <b>${esc(name)}</b></p>`,
    onEnd: s => { if (pass(s)) { st.learned[t] = Date.now(); save(); } },
    summary: s => pass(s) ? `<p>✅ <b>${esc(L.name)}</b>: passed this round. Missed ones come back in mixed training.</p>` : `<p>Try this set again — aim for ${Math.ceil(s.results.length * 0.6)}/${s.results.length}.</p>`,
    again: () => learnTheme(t, sub),
  });
}

// Woodpecker: one fixed set of 120 puzzles a bit below your level, solved in cycles
const WOOD_SIZE = 120;
function woodpecker() {
  if (!st.wood) {
    const core = ['hangingPiece', 'fork', 'pin', 'skewer', 'discoveredAttack', 'trappedPiece', 'capturingDefender', 'deflection', 'attraction', 'backRankMate', 'mateIn1', 'mateIn2', 'doubleCheck', 'intermezzo', 'promotion', 'xRayAttack', 'clearance', 'interference', 'smotheredMate', 'sacrifice'];
    const set = new Set();
    let k = 0;
    while (set.size < WOOD_SIZE && k < 5000) {
      const t = core[k % core.length]; k++;
      const pool = (THEME_IDS[t] || []).filter(id => !set.has(id) && ratingOf(id) >= st.rating - 450 && ratingOf(id) <= st.rating - 50 && P[id][1].split(' ').length <= 6);
      if (pool.length) set.add(pool[(Math.random() * pool.length) | 0]);
    }
    st.wood = { set: [...set], cycle: 1, idx: 0, cycles: [], cur: { start: Date.now(), ms: 0, ok: 0 } };
    save();
  }
  openWoodSheet();
}
function openWoodSheet() {
  const w = st.wood;
  const rows = w.cycles.map((c, i) => `<tr><td>Cycle ${i + 1}</td><td>${Math.round(c.ms / 60000)} min</td><td>${Math.round(c.ok / w.set.length * 100)}%</td></tr>`).join('');
  const target = w.cycles.length ? Math.round(w.cycles[w.cycles.length - 1].ms / 2 / 60000) : null;
  openSheet('Woodpecker cycles', `
    <p>The same <b>${w.set.length} puzzles</b>, solved again and again. Each cycle you'll recognise more instantly — aim to finish each cycle in about <b>half the time</b> of the last.</p>
    <div class="tstats"><div class="ttile"><small>Cycle</small><b>${w.cycle}</b></div><div class="ttile"><small>Progress</small><b>${w.idx}/${w.set.length}</b></div><div class="ttile"><small>Target</small><b>${target ? target + ' min' : 'Accuracy'}</b></div></div>
    ${rows ? `<table class="tx-table"><tr><th></th><th>Time</th><th>Accuracy</th></tr>${rows}</table>` : ''}
    <div class="action-row" style="margin-top:14px"><button class="big-btn" id="wood-go">${w.idx ? 'Continue cycle' : 'Start cycle'} ${w.cycle} →</button></div>
    <p class="small-note"><button class="abtn" id="wood-reset">Build a new set</button></p>`, (box, close) => {
    box.querySelector('#wood-go').onclick = () => { close(); woodRun(); };
    box.querySelector('#wood-reset').onclick = () => { if (confirm('Start over with a new Woodpecker set?')) { st.wood = null; save(); close(); woodpecker(); } };
  });
}
function woodRun() {
  const w = st.wood;
  const ids = w.set.slice(w.idx, w.idx + 20);
  const resumeAt = w.idx;
  runSession('woodpecker', ids, {
    showTheme: false, autoNext: true,
    counter: s => `${resumeAt + s.i + 1}/${w.set.length}`,
    after: r => { w.idx++; w.cur.ms += r.ms; if (r.ok) w.cur.ok++; if (w.idx >= w.set.length) { w.cycles.push({ ms: w.cur.ms, ok: w.cur.ok }); w.cycle++; w.idx = 0; w.cur = { start: Date.now(), ms: 0, ok: 0 }; toast('Cycle complete! 🪵'); } },
    summary: () => `<p>Woodpecker: cycle ${w.cycle}, ${w.idx}/${w.set.length} done.</p>`,
    again: woodRun,
  });
}

// Spot the pattern: 8 seconds to name the motif
const SPOT = ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'backRankMate', 'smotheredMate', 'deflection', 'attraction', 'trappedPiece', 'hangingPiece', 'capturingDefender', 'promotion', 'interference', 'clearance', 'intermezzo'];
function spot() {
  let streak = 0, n = 0, right = 0;
  show('play');
  const round = () => {
    n++;
    const t = SPOT[(Math.random() * SPOT.length) | 0];
    const pool = (THEME_IDS[t] || []).filter(id => Math.abs(ratingOf(id) - st.rating) < 400);
    const id = pool[(Math.random() * pool.length) | 0];
    const tags = themesOf(id);
    const correct = SPOT.find(x => tags.includes(x)) || t;
    const distract = SPOT.filter(x => !tags.includes(x)).sort(() => Math.random() - 0.5).slice(0, 3);
    const options = [correct, ...distract].sort(() => Math.random() - 0.5);
    setProgress(n - 1, 20, `🔥 ${streak}`);
    startPuzzle(id, { showTheme: false, keepPrompt: true, prompt: 'What pattern wins here?', onDone: () => {} });
    setActions([]);
    const box = $('#tx-options'); box.classList.remove('hidden');
    let left = 8, answered = false;
    const timer = setInterval(() => { left--; $('#tx-note').innerHTML = `<p class="tx-timer">${'●'.repeat(Math.max(0, left))}${'○'.repeat(8 - Math.max(0, left))}</p>`; if (left <= 0) answer(null); }, 1000);
    box.innerHTML = options.map(o => `<button class="tx-opt" data-o="${o}">${LESSON_BY_ID[o].icon} ${esc(LESSON_BY_ID[o].name)}</button>`).join('');
    const answer = async o => {
      if (answered) return; answered = true; clearInterval(timer);
      const ok = o === correct;
      if (ok) { streak++; right++; buzz('done'); } else { streak = 0; buzz('wrong'); }
      st.spot.best = Math.max(st.spot.best || 0, streak); save();
      box.querySelectorAll('.tx-opt').forEach(b => b.classList.add(b.dataset.o === correct ? 'right' : b.dataset.o === o ? 'wrong' : 'dim'));
      setPrompt(ok ? `✓ ${esc(LESSON_BY_ID[correct].name)}!` : `✗ It was a <b>${esc(LESSON_BY_ID[correct].name.toLowerCase())}</b> — watch:`, ok ? 'good' : 'bad');
      cur.failed = true; await reveal();
      setTag(tagChips(id, true));
      box.classList.add('hidden');
      setActions([{ label: n >= 20 ? 'Finish' : 'Next →', cls: 'primary', onClick: () => n >= 20 ? done() : round() }]);
    };
    box.querySelectorAll('.tx-opt').forEach(b => b.onclick = () => answer(b.dataset.o));
  };
  const done = () => { $('#tx-options').classList.add('hidden'); cur = null; setTag(''); setNote(`<p><b>${right}/20</b> patterns spotted. Best streak ever: <b>${st.spot.best}</b>.</p>`); setPrompt(''); setActions([{ label: 'Back to tactics', cls: 'primary', onClick: home }, { label: 'Play again', onClick: spot }]); };
  round();
}

// ---------------------------------------------------------------- views
function show(view) {
  for (const v of ['home', 'lesson', 'play']) $('#' + v).classList.toggle('hidden', v !== view);
  if (view === 'play') requestAnimationFrame(() => cg.redrawAll());
  window.scrollTo(0, 0);
}
function home() {
  session = null; cur = null; $('#tx-options').classList.add('hidden');
  const due = dueIds().length;
  const last = st.log.slice(-50); const acc = last.length ? Math.round(last.filter(r => r.ok).length / last.length * 100) : null;
  const today = st.log.filter(r => Date.now() - r.t < DAY && new Date(r.t).toDateString() === new Date().toDateString()).length;
  $('#stats').innerHTML = `<div class="tstats"><div class="ttile"><small>Tactics rating</small><b>${st.rating}</b></div><div class="ttile"><small>Due reviews</small><b>${due}</b></div><div class="ttile"><small>Today</small><b>${today}</b></div></div>
    <p class="tx-small" style="margin-top:8px">${acc !== null ? `Last ${last.length} puzzles: ${acc}% first-try accuracy.` : 'Start with a pattern below, or jump into mixed training.'} ${Object.keys(P).length.toLocaleString()} puzzles across ${Object.keys(SECTIONS).length} sections.</p>`;
  $('#mixed-sub').textContent = due ? `${due} reviews due + new puzzles from every pattern, theme hidden` : 'New puzzles from every pattern, theme hidden — missed ones come back';
  $('#wood-sub').textContent = st.wood ? `Cycle ${st.wood.cycle} · ${st.wood.idx}/${st.wood.set.length} done` : 'One fixed set of 120, solved again and again, faster each cycle';
  $('#learned-count').textContent = `${Object.keys(st.learned).length}/${LESSONS.length} learned`;
  const tile = (l, sub) => {
    const m = mastery(l.id), r = st.themes[l.id];
    return `<button class="tx-pat ${st.learned[l.id] ? 'learned' : ''} ${l.kind}" data-t="${l.id}"><span class="ic">${l.icon}</span><b>${esc(l.name)}</b><small>${r ? `${Math.round(r.ok / r.tries * 100)}% · ${r.tries} solved` : sub}</small><span class="mbar"><i style="width:${m * 100}%"></i></span></button>`;
  };
  const secs = Object.values(SECTIONS);
  const ops = secs.filter(x => x.kind === 'opening');
  const mps = secs.filter(x => x.kind === 'mistake').sort((a, b) => b.yours - a.yours);
  const poss = secs.filter(x => x.kind === 'positional');
  let personalHtml = '';
  if (OWN) {
    const o = OWN.overall;
    personalHtml += `<div class="tx-report"><h2>From your last ${o.games} rapid games</h2><p>${esc(o.headline)}</p><button class="tx-link" id="report-more">Full breakdown ›</button></div>`;
    for (const [side, title] of [['white', 'Your openings as White'], ['black', 'What you face as Black']]) {
      const list = ops.filter(x => x.side === side).sort((a, b) => (b.recent || 0) - (a.recent || 0) || (b.games || 0) - (a.games || 0));
      if (list.length) personalHtml += `<div class="sec-h"><h2>${title}</h2><span>Built from games in your own lines</span></div><div class="tx-grid wide">${list.map(x => tile(x, `${x.recent ? x.recent + ' recent game' + (x.recent > 1 ? 's' : '') + ' · ' : ''}${x.pool.length} exercises`)).join('')}</div>`;
    }
    if (mps.length) personalHtml += `<div class="sec-h"><h2>Your mistake patterns</h2><span>Most frequent in your games first</span></div><div class="tx-grid">${mps.map(x => tile(x, `${x.yours}× in your games · ${x.pool.length}`)).join('')}</div>`;
  }
  if (poss.length) personalHtml += `<div class="sec-h"><h2>Positional play: master games</h2><span>Quiet moves, explained in depth</span></div><div class="tx-grid">${poss.map(o => tile(o, `${o.pool.length} position${o.pool.length === 1 ? '' : 's'}`)).join('')}</div>`;
  $('#personal').innerHTML = personalHtml;
  $('#personal').querySelectorAll('.tx-pat').forEach(b => b.onclick = () => lesson(b.dataset.t));
  if ($('#report-more')) $('#report-more').onclick = report;
  const groups = [...new Set(LESSONS.map(l => l.group))];
  $('#patterns').innerHTML = groups.map(g => `<h3 class="tx-group">${esc(g)}</h3><div class="tx-grid">${LESSONS.filter(l => l.group === g && THEME_IDS[l.id]?.length).map(l => tile(SECTIONS[l.id], `${THEME_IDS[l.id].length} puzzles`)).join('')}</div>`).join('');
  $('#patterns').querySelectorAll('.tx-pat').forEach(b => b.onclick = () => lesson(b.dataset.t));
  show('home');
}
const patName = k => OWN_PATTERNS.find(p => p.key === k)?.name || k;
function patBars(by) {
  const rows = Object.entries(by || {}).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]); const max = Math.max(1, ...rows.map(x => x[1]));
  return rows.length ? `<div class="tx-bars">${rows.map(([k, n]) => `<div><span>${esc(patName(k))}</span><i><b style="width:${n / max * 100}%"></b></i><em>${n}</em></div>`).join('')}</div>` : '';
}
function report() {
  const o = OWN.overall;
  openSheet(`Your last ${o.games} rapid games`, `
    <p>${o.wins} wins, ${o.draws} draws, ${o.losses} losses · rating ${o.ratingFrom} → ${o.ratingTo}</p>
    ${o.summary.map(x => `<p>${esc(x)}</p>`).join('')}
    <h3>Mistakes by kind</h3>${patBars(o.byPattern)}
    ${o.habits?.length ? `<h3>Habits that recur in every opening</h3><ul>${o.habits.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <h3>When they happen</h3><p>${esc(o.when)}</p>
    <p class="tx-small">Every one of your moves was checked with Stockfish. Only counts and descriptions are stored here: none of your own positions are used as exercises.</p>`);
}
function lesson(t) {
  const L = SECTIONS[t]; const r = st.themes[t];
  let body = '', go = '', note = '';
  if (L.kind === 'opening') {
    const rec = L.record ? `${L.record[0]}W ${L.record[1]}D ${L.record[2]}L` : '';
    body = `<p class="tx-line">${esc(L.line)}</p>
      <p class="tx-small">You play this as <b>${esc(L.side)}</b>${L.recent ? ` · ${L.recent} rapid game${L.recent > 1 ? 's' : ''} in the last 30 days (${rec})` : ''}${L.games ? ` · ${L.games} games in six months` : ''}.</p>
      ${L.summary?.length ? `<h3>What goes wrong for you here</h3>${L.summary.map(x => `<p>${esc(x)}</p>`).join('')}${patBars(L.byPattern)}` : ''}
      ${L.focus?.length ? `<h3>What to look for</h3><ul>${L.focus.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <h3>Practise</h3>
      <div class="tx-kinds">${Object.entries(OWN_KINDS).filter(([k]) => L.ids[k].length).map(([k, K]) => `<button class="tx-kind" data-sub="${k}"><span class="ic">${K.icon}</span><span><b>${esc(K.name)}</b><small>${esc(K.blurb)}</small></span><em>${L.ids[k].length}</em></button>`).join('')}</div>`;
    go = `Mixed set of ${Math.min(8, L.pool.length)} from this opening →`;
    note = 'Every position comes from a real game that followed your own opening moves. Each one has a written explanation after you solve it.';
  } else if (L.kind === 'mistake') {
    body = `<p class="tx-idea">${esc(L.idea)}</p>${L.yours ? `<p class="tx-personal">This happened ${L.yours} time${L.yours > 1 ? 's' : ''} in your last ${OWN.overall.games} rapid games.</p>` : ''}
      <h3>What to look for</h3><ul>${L.look.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    go = `Practise ${Math.min(8, L.pool.length)} from all your openings →`;
    note = 'Positions come from real games in your opening lines, mixed across openings.';
  } else {
    body = `<p class="tx-idea">${esc(L.idea)}</p>${L.kind === 'positional' ? L.paras.map(x => `<p>${esc(x)}</p>`).join('') : ''}
      <h3>What to look for</h3><ul>${L.look.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const n = L.kind === 'positional' ? Math.min(6, L.pool.length) : 10;
    go = L.kind === 'positional' ? `Practise ${n} positions →` : `Practise ${n} ${esc(L.name.toLowerCase())} puzzles →`;
    note = L.kind === 'positional' ? 'There is no winning tactic in these positions. After each one you get a full explanation of why the move is best.' : 'The theme is shown while you learn it. Score 6/10 and it is marked as learned.';
  }
  $('#lesson').innerHTML = `
    <button class="back tx-back" id="lesson-back">← Tactics</button>
    <div class="tx-lesson-card">
      <div class="tx-lesson-ic">${L.icon}</div>
      <h1>${esc(L.name)}</h1>
      ${body}
      ${r ? `<p class="tx-small">Your record: ${r.ok}/${r.tries} first-try (${Math.round(r.ok / r.tries * 100)}%), avg ${(r.ms / r.tries / 1000).toFixed(1)}s.</p>` : ''}
      <button class="big-btn" id="lesson-go">${go}</button>
      <p class="small-note">${note}</p>
    </div>`;
  $('#lesson-back').onclick = home;
  $('#lesson-go').onclick = () => learnTheme(t);
  $('#lesson').querySelectorAll('.tx-kind').forEach(b => b.onclick = () => learnTheme(t, b.dataset.sub));
  show('lesson');
}

function openSheet(title, html, onMount) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="sheet-back"><div class="sheet"><div class="grab"></div><header><h3>${esc(title)}</h3><button class="x" aria-label="Close">✕</button></header><div class="content">${html}</div></div></div>`;
  const close = () => { root.innerHTML = ''; };
  root.querySelector('.x').onclick = close;
  root.querySelector('.sheet-back').onclick = e => { if (e.target.classList.contains('sheet-back')) close(); };
  onMount?.(root.querySelector('.content'), close);
}
function why() {
  openSheet('How this works', `<div class="help">
    <h4>Pattern recognition is the skill</h4><p>Strong players don't calculate everything — they recognise familiar patterns ("chunks") and calculate only the promising ideas. The aim is to see each motif so many times, in so many settings, that you spot it instantly.</p>
    <h4>1 · Learn a pattern (themed practice)</h4><p>New motifs are easiest to learn in a block of similar puzzles with the theme named. Each lesson gives the idea and what to look for, then 10 puzzles ramping up to your level.</p>
    <h4>2 · Mixed training (interleaving + spaced retrieval)</h4><p>Once you know a pattern, practise it mixed with everything else and the theme hidden — in a game nobody tells you which tactic is there. Mixed practice feels harder but is remembered better. Puzzles you miss come back a few puzzles later, then again after 1, 3, 7, 16… days. Weak patterns show up more often.</p>
    <h4>3 · Woodpecker cycles (repetition to automaticity)</h4><p>Solve one fixed set of 120 puzzles, then do it again faster, and again. Repetition turns slow calculation into instant recognition.</p>
    <h4>4 · Spot the pattern (recognition speed)</h4><p>Eight seconds to name the tactic. This trains the "what's going on here?" step that comes before calculating.</p>
    <h4>Tips</h4><ul><li>Little and often beats one long session — 15–20 minutes a day.</li><li>Before moving, check every check, capture and threat.</li><li>When you miss one, read why: the note names the pattern.</li></ul>
  </div>`);
}

document.querySelectorAll('.tx-mode').forEach(b => b.onclick = () => { buzz('tap'); ({ mixed, woodpecker, spot, why })[b.dataset.go](); });
$('#play-back').onclick = () => { if (session && session.results.length && !confirm('Leave this session? Your progress so far is saved.')) return; home(); };
home();
window.__txCur = () => cur && { id: cur.id, ply: cur.ply, moves: cur.moves, color: cur.color, done: cur.done, wrong: Object.keys(P[cur.id][6] || {})[0] };  // read-only hook for automated tests
