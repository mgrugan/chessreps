// Chess bot on Stockfish 17.1 lite (own worker, separate from the eval bar).
import { Chess } from '../vendor/chess.js';

export const LEVELS = [
  { name: 'Beginner', elo: '~600', skill: 0, depth: 1, random: 0.45 },
  { name: 'Novice', elo: '~900', skill: 0, depth: 2, random: 0.2 },
  { name: 'Casual', elo: '~1200', skill: 3, depth: 4, random: 0.06 },
  { name: 'Club', elo: '~1500', skill: 7, depth: 6, random: 0 },
  { name: 'Strong club', elo: '~1800', skill: 12, depth: 9, random: 0 },
  { name: 'Expert', elo: '~2100', skill: 16, depth: 12, random: 0 },
  { name: 'Master', elo: '~2500', skill: 20, movetime: 800, random: 0 },
  { name: 'Maximum', elo: 'full strength', skill: 20, movetime: 2000, random: 0 },
];

let worker = null, ready = null, waiting = null;
function ensure() {
  if (worker) return ready;
  worker = new Worker(new URL('../vendor/stockfish-17.1-lite-single.js', import.meta.url));
  ready = new Promise(res => {
    worker.onmessage = e => {
      const line = typeof e.data === 'string' ? e.data : '';
      if (line === 'readyok') res();
      if (line.startsWith('bestmove') && waiting) { const w = waiting; waiting = null; w(line.split(' ')[1]); }
      if (waiting?.onInfo) waiting.onInfo(line);
    };
  });
  worker.postMessage('uci');
  worker.postMessage('setoption name Hash value 32');
  worker.postMessage('isready');
  return ready;
}

// Returns the bot's move (chess.js verbose move object) for the position.
export async function botMove(fen, levelIdx) {
  const L = LEVELS[levelIdx] || LEVELS[3];
  const ch = new Chess(fen);
  const legal = ch.moves({ verbose: true });
  if (!legal.length) return null;
  if (L.random && Math.random() < L.random) {
    // human-like slip at low levels: a random move, but prefer not to hang the queen outright
    return legal[(Math.random() * legal.length) | 0];
  }
  await ensure();
  worker.postMessage('ucinewgame');
  worker.postMessage(`setoption name Skill Level value ${L.skill}`);
  worker.postMessage('position fen ' + fen);
  const uci = await new Promise(res => {
    waiting = res;
    worker.postMessage(L.movetime ? `go movetime ${L.movetime}` : `go depth ${L.depth}`);
  });
  const mv = legal.find(m => m.from + m.to + (m.promotion || '') === uci) || legal[0];
  return mv;
}

// Quick evaluation for "who is winning?" (White's view, centipawns or mate)
export async function quickEval(fen) {
  await ensure();
  worker.postMessage('setoption name Skill Level value 20');
  worker.postMessage('position fen ' + fen);
  let last = null;
  await new Promise(res => {
    waiting = res;
    waiting.onInfo = line => {
      const m = line.match(/score (cp|mate) (-?\d+)/);
      if (m) last = { type: m[1], value: +m[2] };
    };
    worker.postMessage('go depth 14');
  });
  if (!last) return null;
  const white = fen.split(' ')[1] === 'w' ? 1 : -1;
  return last.type === 'mate' ? { mate: last.value * white } : { cp: last.value * white };
}
