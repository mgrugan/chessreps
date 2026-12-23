// The player's repertoire, split into sections by the openings they play and face.
// sectionOf(side, sanMoves) -> section key
export const SECTIONS = [
  { key: 'w-giuoco', side: 'white', name: 'Giuoco Piano: c3 and d4', icon: '🇮🇹', line: '1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3' },
  { key: 'w-two-knights', side: 'white', name: 'Italian: Two Knights', icon: '🐴', line: '1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6' },
  { key: 'w-italian-side', side: 'white', name: 'Italian: ...h6, ...Be7, ...d6 sidelines', icon: '🚪', line: '1.e4 e5 2.Nf3 Nc6 3.Bc4 h6 / Be7 / d6 4.d4' },
  { key: 'w-philidor', side: 'white', name: 'Against the Philidor', icon: '🧱', line: '1.e4 e5 2.Nf3 d6 3.d4' },
  { key: 'w-petrov', side: 'white', name: 'Against the Petrov', icon: '🪞', line: '1.e4 e5 2.Nf3 Nf6 3.d4' },
  { key: 'w-scandi', side: 'white', name: 'Against the Scandinavian', icon: '🛡️', line: '1.e4 d5 2.exd5' },
  { key: 'w-caro-french', side: 'white', name: 'Against the Caro-Kann and French', icon: '⛓️', line: '1.e4 c6 / e6 2.d4 d5' },
  { key: 'w-sicilian', side: 'white', name: 'Against the Sicilian', icon: '🐉', line: '1.e4 c5' },
  { key: 'w-modern', side: 'white', name: 'Against ...g6, ...d6 and ...b6 setups', icon: '🏹', line: '1.e4 g6 / d6 / b6 2.d4' },
  { key: 'b-italian', side: 'black', name: 'Black vs the Italian and Bishop\'s Opening', icon: '♝', line: '1.e4 e5 with Bc4' },
  { key: 'b-ruy', side: 'black', name: 'Black vs the Ruy Lopez', icon: '🇪🇸', line: '1.e4 e5 2.Nf3 Nc6 3.Bb5' },
  { key: 'b-open-other', side: 'black', name: 'Black vs the Scotch, Four Knights and gambits', icon: '⚔️', line: '1.e4 e5: d4, Nc3, f4' },
  { key: 'b-caro', side: 'black', name: 'Black: Caro-Kann', icon: '🪨', line: '1.e4 c6' },
  { key: 'b-qg', side: 'black', name: 'Black vs the Queen\'s Gambit', icon: '♛', line: '1.d4 d5 2.c4' },
  { key: 'b-d4-systems', side: 'black', name: 'Black vs the London, Torre and other d4 systems', icon: '🏰', line: '1.d4 d5 without c4' },
  { key: 'b-english-flank', side: 'black', name: 'Black vs the English and flank openings', icon: '🌊', line: '1.c4, 1.b3, 1.f4, 1.Nf3' },
];
export function sectionOf(side, m) {
  const s = m.slice(0, 12).join(' ') + ' ';
  const white = m.filter((_, i) => i % 2 === 0), black = m.filter((_, i) => i % 2 === 1);
  if (side === 'white') {
    if (m[0] !== 'e4') return null;
    if (s.startsWith('e4 e5 Nf3 Nc6 Bc4 Bc5 ')) return 'w-giuoco';
    if (s.startsWith('e4 e5 Nf3 Nc6 Bc4 Nf6 ')) return 'w-two-knights';
    if (s.startsWith('e4 e5 Nf3 Nc6 Bc4 ')) return 'w-italian-side';
    if (s.startsWith('e4 e5 Nf3 d6 ')) return 'w-philidor';
    if (s.startsWith('e4 e5 Nf3 Nf6 ')) return 'w-petrov';
    if (s.startsWith('e4 d5 ')) return 'w-scandi';
    if (s.startsWith('e4 c6 ') || s.startsWith('e4 e6 ')) return 'w-caro-french';
    if (s.startsWith('e4 c5 ')) return 'w-sicilian';
    if (/^e4 (g6|d6|b6|Nf6|Nc6|a6) /.test(s)) return 'w-modern';
    return null;
  }
  if (m[0] === 'e4') {
    if (m[1] === 'c6') return 'b-caro';
    if (m[1] !== 'e5') return null;
    if (white.slice(1, 4).includes('Bc4')) return 'b-italian';
    if (s.startsWith('e4 e5 Nf3 Nc6 Bb5 ')) return 'b-ruy';
    return 'b-open-other';
  }
  if (m[0] === 'd4') {
    if (m[1] !== 'd5' && !(m[1] === 'Nf6' && black.slice(0, 3).includes('d5')) && !(m[1] === 'e6' && black.slice(0, 3).includes('d5'))) return null;
    return white.slice(1, 3).includes('c4') ? 'b-qg' : 'b-d4-systems';
  }
  return 'b-english-flank';
}
