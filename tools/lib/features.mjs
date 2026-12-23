// Position / line features used to describe mistakes and to pick exercises.
import { Chess } from '../../vendor/chess.js';

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const uciMove = (ch, u) => ch.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
export const toUci = m => m.from + m.to + (m.promotion || '');
export function balance(ch, color) {
  let s = 0;
  for (const p of ch.board().flat()) if (p) s += (p.color === color ? 1 : -1) * VAL[p.type];
  return s;
}
export function totalMaterial(ch) { let s = 0; for (const p of ch.board().flat()) if (p) s += VAL[p.type]; return s; }
export function sanLine(fen, ucis) {
  const ch = new Chess(fen); const out = [];
  for (const u of ucis) { try { out.push(uciMove(ch, u).san); } catch { break; } }
  return out;
}
// Describe a forcing line from the mover's point of view.
// gainMove: the mover's move number (1-based) after which the material gain is banked for good.
export function lineFeatures(fen, pv) {
  const ch = new Chess(fen); const me = ch.turn();
  const b = [balance(ch, me)]; const moves = [];
  for (const u of pv) { let m; try { m = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u) ? uciMove(ch, u) : ch.move(u); } catch { break; } moves.push(m); b.push(balance(ch, me)); }
  const n = moves.length - (moves.length % 2);          // judge after the opponent's replies
  const first = moves[0];
  const final = b[n] - b[0];
  let gainMove = null;
  if (final >= 1) for (let k = 1; 2 * k <= n; k++) { let ok = true; for (let j = 2 * k; j <= n; j += 2) if (b[j] - b[0] < Math.min(final, 1)) { ok = false; break; } if (ok) { gainMove = k; break; } }
  // a real investment: still at least two points down after the mover's own next move
  // (so a trade the opponent starts and the mover simply recaptures does not count)
  let low = 0; for (let j = 2; j + 1 <= moves.length; j += 2) low = Math.min(low, Math.max(b[j], b[j + 1]) - b[0]);
  const mate = ch.isCheckmate();
  return {
    first: first ? first.san : null,
    firstQuiet: !!first && !first.captured && !/[+#]/.test(first.san) && !first.promotion,
    firstCapture: !!first?.captured, firstCheck: !!first && /[+#]/.test(first.san),
    firstPiece: first?.piece, plies: moves.length, final, gainMove, sacrifice: low <= -2, investment: -low, endsInMate: mate,
    quietMoves: moves.filter((m, i) => i % 2 === 0 && !m.captured && !/[+#]/.test(m.san)).length,
  };
}
// pawn skeleton, used to compare how similar two positions are
export function pawnKey(fen) {
  const rows = fen.split(' ')[0].split('/'); const w = [], b = [];
  rows.forEach((row, r) => { let f = 0; for (const c of row) { if (/\d/.test(c)) f += +c; else { if (c === 'P') w.push('abcdefgh'[f] + (8 - r)); if (c === 'p') b.push('abcdefgh'[f] + (8 - r)); f++; } } });
  return { w, b };
}
export function pawnDistance(a, b) {
  const d = (x, y) => x.filter(s => !y.includes(s)).length + y.filter(s => !x.includes(s)).length;
  return d(a.w, b.w) + d(a.b, b.b);
}
export function phaseOf(ch, ply) {
  const t = totalMaterial(ch);
  const queens = ch.board().flat().filter(p => p && p.type === 'q').length;
  if (t <= 26 || (queens === 0 && t <= 34)) return 'endgame';
  return ply < 24 ? 'opening' : 'middlegame';
}
