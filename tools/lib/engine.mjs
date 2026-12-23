// Minimal Stockfish UCI wrapper shared by the analysis tools.
import { spawn } from 'node:child_process';

export async function startEngine({ threads = 1, hash = 128, path = '/usr/games/stockfish' } = {}) {
  const sf = spawn(path);
  let out = '';
  sf.stdout.on('data', d => { out += d; });
  const send = s => sf.stdin.write(s + '\n');
  const waitFor = re => new Promise(res => { const t = setInterval(() => { if (re.test(out)) { clearInterval(t); res(); } }, 2); });
  send('uci'); send(`setoption name Threads value ${threads}`); send(`setoption name Hash value ${hash}`); send('isready');
  await waitFor(/readyok/);
  let curPv = 0;
  // returns [{ uci, cp, mate, pv[] }] best first; cp from the side to move (mate = ±(100000 - n))
  async function analyse(fen, depth, multipv = 1, searchmoves = null) {
    if (multipv !== curPv) { send(`setoption name MultiPV value ${multipv}`); curPv = multipv; }
    out = '';
    send('position fen ' + fen);
    send(`go depth ${depth}` + (searchmoves ? ' searchmoves ' + searchmoves.join(' ') : ''));
    await waitFor(/bestmove/);
    const lines = new Map();
    for (const line of out.split('\n')) {
      const m = line.match(/^info depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
      if (!m) continue;
      const v = +m[4];
      const cp = m[3] === 'mate' ? (v > 0 ? 100000 - v : -100000 - v) : v;
      lines.set(+m[2], { depth: +m[1], cp, mate: m[3] === 'mate' ? v : null, pv: m[5].trim().split(' ') });   // last (deepest) line per multipv wins
    }
    return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => ({ uci: l.pv[0], ...l }));
  }
  return { analyse, newGame: () => send('ucinewgame'), quit: () => send('quit') };
}
export const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
