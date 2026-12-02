// Blindfold chess by voice: the bot speaks its moves, you speak yours.
import { Chessground } from '../vendor/chessground.min.js';
import { Chess } from '../vendor/chess.js';
import { parseMove, parseCommand, moveToSpeech, PIECE_NAMES } from './speech-parse.js';
import { LEVELS, botMove, quickEval } from './bot.js';
import { getSettings } from './store.js';
import { applyTheme } from './theme.js';
import { haptic } from './fx.js';
import { startTimer } from './timer.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KEY = 'openreps:blindfold';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const store = o => { try { localStorage.setItem(KEY, JSON.stringify({ ...load(), ...o })); } catch {} };

const siteSettings = getSettings();
applyTheme(siteSettings);
startTimer();
const buzz = k => { if (siteSettings.haptics) haptic(k); };

let opts = { level: 2, color: 'white', nato: false, rate: 1, voice: '', ai: '', ...load().opts };
if (!opts.ai && /vercel\.app$/.test(location.hostname)) opts.ai = '/api/blindfold';

// ---------------------------------------------------------------- setup screen
$('#levels').innerHTML = LEVELS.map((l, i) => `<button class="bf-level ${i === opts.level ? 'on' : ''}" data-i="${i}"><b>${l.name}</b><small>${l.elo}</small></button>`).join('');
$('#levels').onclick = e => {
  const b = e.target.closest('.bf-level'); if (!b) return;
  opts.level = +b.dataset.i; saveOpts();
  document.querySelectorAll('.bf-level').forEach(x => x.classList.toggle('on', x === b));
};
document.querySelectorAll('#color-tiles .tile').forEach(t => {
  t.classList.toggle('on', t.dataset.color === opts.color);
  t.onclick = () => { opts.color = t.dataset.color; saveOpts(); document.querySelectorAll('#color-tiles .tile').forEach(x => x.classList.toggle('on', x === t)); };
});
$('#opt-nato').checked = opts.nato; $('#opt-nato').onchange = e => { opts.nato = e.target.checked; saveOpts(); };
$('#opt-rate').value = opts.rate; $('#opt-rate').oninput = e => { opts.rate = +e.target.value; saveOpts(); };
$('#opt-ai').value = opts.ai; $('#opt-ai').onchange = e => { opts.ai = e.target.value.trim(); saveOpts(); aiState(); };
function aiState() { $('#ai-state').textContent = opts.ai ? '● on' : 'off'; $('#ai-state').className = 'bf-ai-state ' + (opts.ai ? 'on' : ''); }
aiState();
function saveOpts() { store({ opts }); }

function fillVoices() {
  const voices = (window.speechSynthesis?.getVoices() || []).filter(v => /^en/i.test(v.lang));
  $('#opt-voice').innerHTML = `<option value="">Default voice</option>` + voices.map(v => `<option value="${esc(v.name)}" ${v.name === opts.voice ? 'selected' : ''}>${esc(v.name)} (${v.lang})</option>`).join('');
}
fillVoices();
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = fillVoices;
$('#opt-voice').onchange = e => { opts.voice = e.target.value; saveOpts(); };

// ---------------------------------------------------------------- game state
let chess = new Chess();
let me = 'w';
let lastBot = null;          // last bot move (verbose)
let over = false;
let pending = null;          // ambiguous move options awaiting "which one"
let thinking = false;

const cg = Chessground($('#board'), {
  coordinates: true, viewOnly: false,
  movable: { free: false, events: { after: (o, d) => onBoardMove(o, d) } },
  highlight: { lastMove: true, check: true }, animation: { duration: 200 },
});
function syncBoard() {
  const h = chess.history({ verbose: true }); const last = h[h.length - 1];
  const myTurn = chess.turn() === me && !over && !thinking;
  const dests = new Map();
  if (myTurn) for (const m of chess.moves({ verbose: true })) { if (!dests.has(m.from)) dests.set(m.from, []); dests.get(m.from).push(m.to); }
  cg.set({ fen: chess.fen(), orientation: me === 'w' ? 'white' : 'black', turnColor: chess.turn() === 'w' ? 'white' : 'black',
    lastMove: last ? [last.from, last.to] : undefined, check: chess.inCheck() ? (chess.turn() === 'w' ? 'white' : 'black') : false,
    movable: { color: myTurn ? (me === 'w' ? 'white' : 'black') : undefined, dests } });
}
function onBoardMove(orig, dest) {
  const m = chess.moves({ verbose: true }).find(x => x.from === orig && x.to === dest && (!x.promotion || x.promotion === 'q'));
  if (m) playUser(m); else syncBoard();
}

function saveGame() { store({ game: { pgn: chess.pgn(), me, level: opts.level, over } }); }

function ui() {
  $('#bf-opp').textContent = `${LEVELS[opts.level].name} bot · ${LEVELS[opts.level].elo}`;
  $('#bf-turn').textContent = over ? 'Game over' : thinking ? 'Bot is thinking…' : chess.turn() === me ? 'Your move' : 'Bot to move';
  $('#bf-turn').classList.toggle('mine', !over && !thinking && chess.turn() === me);
  $('#pgn').textContent = chess.pgn() ? chess.pgn().replace(/\[.*?\]\s*/g, '') : '';
  syncBoard();
}
function msg(t, cls = '') { $('#bf-msg').textContent = t; $('#bf-msg').className = 'bf-msg ' + cls; }

// ---------------------------------------------------------------- speech out
let speaking = false;
function speak(text, after) {
  msg(text);
  if (!window.speechSynthesis) { after?.(); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = opts.rate; u.lang = 'en-US';
  const v = speechSynthesis.getVoices().find(x => x.name === opts.voice); if (v) u.voice = v;
  speaking = true;
  let done = false;
  const finish = () => { if (done) return; done = true; speaking = false; after?.(); };
  u.onend = u.onerror = finish;
  // some browsers never fire onend (no voices / background tab): don't get stuck
  setTimeout(finish, 1500 + text.length * 85 / opts.rate);
  speechSynthesis.speak(u);
}
const say = m => moveToSpeech(m, { nato: opts.nato });

// ---------------------------------------------------------------- speech in: push-to-talk
// Browsers (iOS Safari especially) only let the microphone start from a direct tap, so
// listening always starts from the mic button: hold to talk, or tap to start and tap to stop.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, listening = false, heardFinal = false, lastAlts = [];
const IDLE_LABEL = 'Hold to talk · or tap to start / stop';
$('#mic-label').textContent = IDLE_LABEL;
if (!SR) { $('#mic-label').textContent = 'Voice input not supported in this browser — type below (Chrome, Edge or Safari support it)'; $('#mic').disabled = true; }
function setMic(on, label) { $('#mic').classList.toggle('on', on); $('#mic-label').textContent = label || (on ? 'Listening… release when done' : IDLE_LABEL); }
function startListening() {
  if (!SR || listening) return;
  // pressing the mic interrupts the bot if it is still talking
  if (window.speechSynthesis) speechSynthesis.cancel();
  speaking = false;
  heardFinal = false; lastAlts = [];
  rec = new SR();
  rec.lang = 'en-US'; rec.interimResults = true; rec.maxAlternatives = 5; rec.continuous = true;
  rec.onresult = e => {
    // collect everything said during this press
    const finals = [], interim = [];
    for (const r of e.results) (r.isFinal ? finals : interim).push(r);
    const parts = [...finals, ...interim];
    const best = parts.map(r => r[0].transcript.trim()).join(' ').trim();
    const last = parts[parts.length - 1];
    lastAlts = [best, ...[...(last || [])].slice(1).map(a => (parts.slice(0, -1).map(r => r[0].transcript.trim()).join(' ') + ' ' + a.transcript.trim()).trim())].filter(Boolean);
    $('#bf-you').textContent = best || '…';
  };
  rec.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') msg('Microphone blocked — allow it for this site in your browser settings (on iPhone, also turn on Siri & Dictation), or type moves below.', 'bad');
    else if (e.error === 'no-speech') msg("I didn't hear anything — hold the mic while you speak.", 'bad');
  };
  rec.onend = () => {
    listening = false; setMic(false);
    if (!heardFinal && lastAlts.length) { heardFinal = true; handleHeard(lastAlts); }
  };
  try { rec.start(); listening = true; setMic(true); buzz('tap'); } catch { listening = false; setMic(false); }
}
// stop() (not abort) so the browser delivers what was said
function stopListening() { if (rec && listening) { try { rec.stop(); } catch {} setMic(false, 'Working…'); } }

// hold-to-talk with tap-to-toggle: a press shorter than 350 ms keeps listening until the next tap
let pressStart = 0, tapMode = false;
const mic = $('#mic');
mic.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (listening && tapMode) { tapMode = false; stopListening(); return; }
  pressStart = Date.now(); tapMode = false;
  startListening();
});
const release = () => {
  if (!listening || tapMode) return;
  if (Date.now() - pressStart < 350) { tapMode = true; setMic(true, 'Listening… tap again when done'); return; }
  stopListening();
};
mic.addEventListener('pointerup', release);
mic.addEventListener('pointercancel', release);
mic.addEventListener('contextmenu', e => e.preventDefault());
// desktop: hold the space bar to talk
let spaceDown = false;
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || e.repeat || e.target.closest('input, textarea, select') || $('#game').classList.contains('hidden')) return;
  e.preventDefault(); spaceDown = true; pressStart = Date.now(); tapMode = false; startListening();
});
document.addEventListener('keyup', e => { if (e.code === 'Space' && spaceDown) { spaceDown = false; e.preventDefault(); stopListening(); } });

// ---------------------------------------------------------------- understanding the player
async function handleHeard(alts) {
  if (!alts.length) return;
  $('#bf-you').textContent = alts[0];
  for (const a of alts) { const c = parseCommand(a); if (c) return runCommand(c); }
  if (over) return speak('The game is over. Say new game to play again.');
  if (chess.turn() !== me) return speak("It's my move — one moment.");

  // answering "which one?"
  if (pending) {
    for (const a of alts) {
      const t = a.toLowerCase();
      const pick = pending.find(m => t.includes(m.from) || new RegExp(`\\b${m.from[0]}\\b`).test(t.replace(/[^a-h1-8 ]/g, ' ')));
      if (pick) { pending = null; return playUser(pick); }
    }
  }
  let firstProblem = null;
  for (const a of alts) {
    const r = parseMove(a, chess);
    if (r.type === 'move') { pending = null; return playUser(r.move); }
    if (!firstProblem && (r.type === 'ambiguous' || r.type === 'illegal')) firstProblem = r;
  }
  if (opts.ai) return askAI(alts, firstProblem);
  if (firstProblem?.type === 'ambiguous') { pending = firstProblem.options; return speak(firstProblem.say); }
  if (firstProblem) return speak(firstProblem.say + ' Try again.');
  speak(`Sorry, I heard "${alts[0]}". Say a move like knight f3, or say help.`);
}

function piecesText(color) {
  const by = {};
  for (const row of chess.board()) for (const sq of row) if (sq && sq.color === color) (by[sq.type] ||= []).push(sq.square);
  return ['k', 'q', 'r', 'b', 'n', 'p'].filter(t => by[t]).map(t => `${PIECE_NAMES[t]}${by[t].length > 1 ? 's' : ''} ${by[t].join(' ')}`).join(', ');
}

async function askAI(alts, problem) {
  msg('Thinking about what you said…');
  try {
    const res = await fetch(opts.ai, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        heard: alts, fen: chess.fen(), color: me === 'w' ? 'white' : 'black', turn: chess.turn() === 'w' ? 'white' : 'black',
        legal: chess.turn() === me ? chess.moves() : [], history: chess.history().join(' '),
        pieces: { white: piecesText('w'), black: piecesText('b') },
      }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || res.status);
    if (out.type === 'move') {
      const m = chess.moves({ verbose: true }).find(x => x.san === out.san);
      if (m) return playUser(m);
    }
    return speak(out.say || 'Sorry, could you say that again?');
  } catch (e) {
    console.warn('AI helper failed', e);
    if (problem?.type === 'ambiguous') { pending = problem.options; return speak(problem.say); }
    speak(problem ? problem.say + ' Try again.' : `Sorry, I didn't catch that. Say a move like knight f3, or say help.`);
  }
}

// ---------------------------------------------------------------- commands
async function runCommand(c) {
  buzz('tap');
  const mine = me, theirs = me === 'w' ? 'b' : 'w';
  const colorOf = (whose, forced) => forced ? forced[0] : whose === 'theirs' ? theirs : mine;
  const label = col => (col === mine ? 'Your' : col === 'w' ? "White's" : "Black's");
  switch (c.cmd) {
    case 'repeat':
      return speak(lastBot ? `I played ${say(lastBot)}.` : chess.history().length ? 'I have not moved yet.' : 'No moves yet. ' + (chess.turn() === me ? 'Your move.' : ''));
    case 'help':
      return speak('Say a move like e4, knight f3, bishop takes c6, or castles. You can also say: repeat, where are my pieces, where is your queen, what is on e5, where can my knight go, read the moves, who is winning, take back, peek, resign, or new game.');
    case 'undo': {
      if (chess.history().length < 1) return speak('Nothing to take back.');
      if (chess.turn() === me && chess.history().length >= 2) { chess.undo(); chess.undo(); }
      else if (chess.turn() !== me) chess.undo();
      over = false; lastBot = null; saveGame(); ui();
      return speak(`Took back. ${chess.turn() === me ? 'Your move.' : ''}`, () => { if (chess.turn() !== me) botTurn(); });
    }
    case 'resign': over = true; saveGame(); ui(); return speak('You resigned. Good game! Say new game to play again.');
    case 'new': if (rec && listening) { try { rec.abort(); } catch {} } speechSynthesis?.cancel(); return showSetup();
    case 'show': return peek(true);
    case 'hide': return peek(false);
    case 'turn': return speak(over ? 'The game is over.' : chess.turn() === me ? 'It is your move.' : 'It is my move.');
    case 'moves': {
      const h = chess.history({ verbose: true });
      if (!h.length) return speak('No moves yet.');
      const start = Math.max(0, h.length - 8);
      const parts = h.slice(start).map((m, i) => { const k = start + i; return `${k % 2 === 0 ? `${k / 2 + 1}, ` : ''}${say(m)}`; });
      return speak((start ? 'The last moves: ' : '') + parts.join('. ') + '.');
    }
    case 'eval': {
      msg('Checking the position…');
      const e = await quickEval(chess.fen());
      if (!e) return speak('I could not evaluate that.');
      const sign = me === 'w' ? 1 : -1;
      if (e.mate) return speak(e.mate * sign > 0 ? `You have a forced mate in ${Math.abs(e.mate)}.` : `I have a forced mate in ${Math.abs(e.mate)}.`);
      const p = (e.cp * sign) / 100;
      return speak(Math.abs(p) < 0.4 ? 'The position is roughly equal.' : p > 0 ? `You are better, by about ${p.toFixed(1)} pawns.` : `I am better, by about ${(-p).toFixed(1)} pawns.`);
    }
    case 'square': {
      const p = chess.get(c.arg);
      return speak(p ? `${label(p.color)} ${PIECE_NAMES[p.type]} is on ${c.arg}.` : `${c.arg} is empty.`);
    }
    case 'where': {
      const col = colorOf(c.whose, c.color);
      if (c.arg === 'all') return speak(`${label(col)} pieces: ${piecesText(col)}.`);
      const type = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' }[c.arg];
      const sqs = chess.board().flat().filter(s => s && s.color === col && s.type === type).map(s => s.square);
      if (!sqs.length) return speak(`${label(col)} side has no ${c.arg}.`);
      return speak(`${label(col)} ${c.arg}${sqs.length > 1 ? 's are' : ' is'} on ${sqs.join(', ')}.`);
    }
    case 'canmove': {
      if (chess.turn() !== me) return speak('Ask me again on your move.');
      const type = { king: 'k', queen: 'q', rook: 'r', bishop: 'b', knight: 'n', pawn: 'p' }[c.arg];
      const ms = chess.moves({ verbose: true }).filter(m => m.piece === type && (!c.from || m.from === c.from));
      if (!ms.length) return speak(`Your ${c.arg} has no legal moves.`);
      const byFrom = {};
      ms.forEach(m => (byFrom[m.from] ||= []).push(m.to));
      return speak(Object.entries(byFrom).map(([f, ts]) => `The ${c.arg} on ${f} can go to ${[...new Set(ts)].join(', ')}`).join('. ') + '.');
    }
  }
}

let peekTimer = null;
function peek(on) {
  clearTimeout(peekTimer);
  $('#board-box').classList.toggle('hidden', !on);
  if (on) { cg.redrawAll(); peekTimer = setTimeout(() => peek(false), 8000); msg('Board shown for 8 seconds.'); }
}
$('#peek').onclick = () => peek($('#board-box').classList.contains('hidden'));

// ---------------------------------------------------------------- moves
function playUser(m) {
  chess.move(m.san); buzz(m.captured ? 'capture' : 'move');
  $('#bf-you').textContent = m.san;
  saveGame(); ui();
  if (endCheck(`You played ${say(m)}.`)) return;
  botTurn(`You played ${say(m)}.`);
}
async function botTurn(prefix = '') {
  thinking = true; ui();
  const t0 = Date.now();
  const m = await botMove(chess.fen(), opts.level);
  await new Promise(r => setTimeout(r, Math.max(0, 450 - (Date.now() - t0))));
  thinking = false;
  if (!m) return;
  chess.move(m.san); lastBot = m;
  $('#bf-bot').textContent = m.san;
  buzz('move'); saveGame(); ui();
  if (endCheck(`${prefix} I play ${say(m)}.`)) return;
  speak(`${prefix} I play ${say(m)}.`.trim());
}
function endCheck(prefix) {
  if (!chess.isGameOver()) return false;
  over = true; saveGame(); ui();
  let r;
  if (chess.isCheckmate()) r = chess.turn() === me ? 'Checkmate. I win this one — good game!' : 'Checkmate! You win. Well played!';
  else if (chess.isStalemate()) r = 'Stalemate. The game is a draw.';
  else if (chess.isThreefoldRepetition()) r = 'Draw by threefold repetition.';
  else if (chess.isInsufficientMaterial()) r = 'Draw, insufficient material.';
  else r = 'The game is a draw.';
  buzz('done');
  speak(`${prefix} ${r} Say new game to play again.`);
  peek(true);
  return true;
}

$('#type-form').onsubmit = e => {
  e.preventDefault();
  const v = $('#type-input').value.trim(); if (!v) return;
  $('#type-input').value = '';
  handleHeard([v]);
};
document.querySelectorAll('.bf-quick [data-say]').forEach(b => b.onclick = () => handleHeard([b.dataset.say]));

// ---------------------------------------------------------------- start / resume
function showSetup() {
  $('#game').classList.add('hidden'); $('#setup').classList.remove('hidden');
  const g = load().game;
  $('#resume').hidden = !(g && g.pgn && !g.over);
}
function startGame(resume) {
  $('#setup').classList.add('hidden'); $('#game').classList.remove('hidden');
  pending = null; lastBot = null;
  if (resume) {
    const g = load().game;
    chess = new Chess(); chess.loadPgn(g.pgn); me = g.me; opts.level = g.level; over = !!g.over;
    const h = chess.history({ verbose: true });
    lastBot = [...h].reverse().find(m => m.color !== me) || null;
  } else {
    chess = new Chess(); over = false;
    me = opts.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : opts.color[0];
  }
  saveGame(); ui(); peek(false);
  $('#bf-bot').textContent = lastBot?.san || '—'; $('#bf-you').textContent = '—';
  const intro = resume ? `Resuming. ${lastBot ? `My last move was ${say(lastBot)}.` : ''}` : `New game against the ${LEVELS[opts.level].name} bot. You play ${me === 'w' ? 'White' : 'Black'}.`;
  if (chess.turn() !== me && !over) { speak(intro); setTimeout(() => botTurn(), 300); }
  else speak(`${intro} ${over ? '' : 'Your move.'}`);
}
$('#start').onclick = () => { buzz('tap'); startGame(false); };
$('#resume').onclick = () => { buzz('tap'); startGame(true); };
showSetup();
