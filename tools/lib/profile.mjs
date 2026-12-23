// Labels the player's reviewed mistakes with the same pattern names the exercises use.
import { Chess } from '../../vendor/chess.js';
import { sectionOf } from './sections.mjs';
import { lineFeatures } from './features.mjs';
export const PATTERNS = ['quiet', 'deep', 'sacrifice', 'defend-deep', 'defend-now', 'positional'];
export function mistakePattern(m) {
  const b = m.best, p = m.playedCp;
  if (b.cp < -250 && p < -250) return 'lost';                       // already lost: not a pattern worth training
  if (b.cp >= 150 && b.cp - p >= 100 && p < 400) {                   // something strong was available
    const f = b.feat;
    if (f.sacrifice) return 'sacrifice';
    if (f.firstQuiet) return 'quiet';
    return (f.gainMove ?? 9) >= 2 ? 'deep' : 'short';
  }
  if (p <= -120 && b.cp - p >= 120 && b.cp > -120) return (m.punish.feat.gainMove ?? 9) <= 1 ? 'defend-now' : 'defend-deep';
  return 'positional';
}
export function labelMistakes(review) {
  const gameSec = Object.fromEntries(review.games.map(g => [g.game, sectionOf(g.side, g.first)]));
  for (const m of review.mistakes) {
    m.best.feat = lineFeatures(m.fen, m.best.line);
    try { const ch = new Chess(m.fen); ch.move(m.played); m.punish.feat = lineFeatures(ch.fen(), m.punish.line); } catch {}
    m.pattern = mistakePattern(m); m.section = gameSec[m.game];
  }
  return review;
}
