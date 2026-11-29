// Turns what speech recognition heard into a chess move or a command.
// Works on chess.js positions; no network needed.

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const PIECE_NAMES = NAMES;

// words speech recognition produces for chess vocabulary
const REPLACE = [
  // pieces
  [/\b(knights?|nights?|nite|knite|horse)\b/g, ' N '],
  [/\b(bishops?|bishup)\b/g, ' B '],
  [/\b(rooks?|rock|rocks|brook|ruk|castle piece)\b/g, ' R '],
  [/\b(queens?|queenie)\b/g, ' Q '],
  [/\b(kings?)\b/g, ' K '],
  [/\b(pawns?|porn|pond|pon|paun)\b/g, ' P '],
  // capture
  [/\b(takes|take|taking|captures|capture|capturing|times|by|eats)\b/g, ' x '],
  // NATO / phonetic files
  [/\b(alpha|alfa)\b/g, ' a '], [/\bbravo\b/g, ' b '], [/\bcharlie\b/g, ' c '], [/\bdelta\b/g, ' d '],
  [/\becho\b/g, ' e '], [/\bfoxtrot\b/g, ' f '], [/\bgolf\b/g, ' g '], [/\bhotel\b/g, ' h '],
  // letter homophones
  [/\b(bee|be)\b/g, ' b '], [/\b(see|sea|si|cee)\b/g, ' c '], [/\b(dee)\b/g, ' d '],
  [/\b(ee)\b/g, ' e '], [/\b(ef|eff)\b/g, ' f '], [/\b(gee|jee)\b/g, ' g '], [/\b(aitch|haitch|age|each)\b/g, ' h '],
  // numbers that are never ordinary words
  [/\b(one)\b/g, ' 1 '], [/\b(two)\b/g, ' 2 '], [/\b(three)\b/g, ' 3 '], [/\b(four)\b/g, ' 4 '],
  [/\b(five)\b/g, ' 5 '], [/\b(six)\b/g, ' 6 '], [/\b(seven)\b/g, ' 7 '], [/\b(eight)\b/g, ' 8 '],
];

export function normalize(text) {
  let s = ' ' + String(text).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9=+# -]/g, ' ') + ' ';
  // castling first (before "king"/"queen" become piece letters)
  if (/\b(castles?|castling|castle)\b/.test(s) || /\bo\s*-?\s*o\b/.test(s)) {
    if (/\b(queen ?side|long|big|o\s*-?\s*o\s*-?\s*o)\b/.test(s)) return { castle: 'q', text: s };
    return { castle: 'k', text: s };
  }
  let promo = null;
  const pm = s.match(/\b(promot\w*|equals|=|becomes|make it|makes?)\s+(?:to\s+|a\s+|an\s+|into\s+)?(queen|rook|bishop|knight|night)\b/);
  if (pm) { promo = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n', night: 'n' }[pm[2]]; s = s.replace(pm[0], ' '); }
  for (const [re, rep] of REPLACE) s = s.replace(re, rep);
  // sound-alike numbers only count right after a file letter: "e to" -> e2, "f for" -> f4
  const HOMO = { won: 1, to: 2, too: 2, tree: 3, free: 3, for: 4, fore: 4, sex: 6, ate: 8 };
  s = s.replace(/\b([a-h])\s+(won|to|too|tree|free|for|fore|sex|ate)\b(?!\s+[a-h]\s*-?\s*[1-8]\b)(?!\s+[a-h]\s+(one|two|three|four|five|six|seven|eight|[1-8])\b)/g, (_, f, w) => ` ${f}${HOMO[w]} `);
  s = s.replace(/\b(to|too|for|the|a|my|your|square|on|from|move|play|go|goes)\b/g, m => (/^[a-h]$/.test(m) ? m : ' '));
  // "e - 4" / "e 4" / "E4" -> e4
  s = s.replace(/\b([a-h])\s*-?\s*([1-8])\b/g, ' $1$2 ');
  return { text: s.replace(/\s+/g, ' ').trim(), promo };
}

// Returns { type: 'move', move } | { type: 'ambiguous', options: [moves], say } | { type: 'none' }
export function parseMove(heard, chess) {
  const legal = chess.moves({ verbose: true });
  const n = normalize(heard);
  if (n.castle) {
    const m = legal.find(x => x.flags.includes(n.castle));
    return m ? { type: 'move', move: m } : { type: 'illegal', say: 'You cannot castle there right now.' };
  }
  const t = n.text;
  // plain SAN typed or heard exactly (e.g. "nf3", "exd5", "o-o")
  const compact = t.replace(/\s+/g, '');
  for (const m of legal) {
    const san = m.san.toLowerCase().replace(/[+#]/g, '');
    if (compact === san || compact === san.replace('x', '')) return { type: 'move', move: m };
  }
  const squares = [...t.matchAll(/\b([a-h][1-8])\b/g)].map(x => x[1]);
  const pieceTok = [...t.matchAll(/\b([NBRQKP])\b/g)].map(x => x[1]);
  let piece = pieceTok.length ? pieceTok[0].toLowerCase() : null;
  // "a8 queen" / "e8 knight": a piece named after the square of a promoting pawn means the promotion piece
  if (piece && piece !== 'p' && squares.length && !n.promo) {
    const target = squares[squares.length - 1];
    const after = t.indexOf(target) < t.lastIndexOf(pieceTok[pieceTok.length - 1]);
    if (after && legal.some(m => m.piece === 'p' && m.to === target && m.promotion === piece)) { n.promo = piece; piece = 'p'; }
  }
  const capture = /\bx\b/.test(t);
  if (!squares.length) return { type: 'none' };

  let cands;
  if (squares.length >= 2) {
    // "e2 e4" or "knight g1 f3"
    const [from, to] = squares.slice(-2);
    cands = legal.filter(m => m.from === from && m.to === to);
    if (!cands.length) cands = legal.filter(m => m.to === squares[squares.length - 1]);
  } else {
    cands = legal.filter(m => m.to === squares[0]);
  }
  if (piece) cands = cands.filter(m => m.piece === piece);
  if (capture && cands.some(m => m.captured)) cands = cands.filter(m => m.captured);
  if (n.promo) cands = cands.filter(m => !m.promotion || m.promotion === n.promo);
  else if (cands.some(m => m.promotion)) cands = cands.filter(m => !m.promotion || m.promotion === 'q');

  // disambiguation words like "knight b d2" / "rook 1 e1" / "the one on b1"
  if (cands.length > 1) {
    const rest = t.replace(/\b[a-h][1-8]\b/g, ' ');
    const file = rest.match(/\b([a-h])\b/)?.[1];
    const rank = rest.match(/\b([1-8])\b/)?.[1];
    let narrowed = cands;
    if (file) narrowed = narrowed.filter(m => m.from[0] === file);
    if (rank) narrowed = narrowed.filter(m => m.from[1] === rank);
    if (narrowed.length) cands = narrowed;
  }
  // a bare square with no piece named means a pawn move, if there is one
  if (!piece && cands.length > 1 && cands.some(m => m.piece === 'p')) cands = cands.filter(m => m.piece === 'p');

  if (cands.length === 1) return { type: 'move', move: cands[0] };
  if (cands.length > 1) {
    const opts = cands.map(m => `the ${NAMES[m.piece]} on ${m.from}`);
    return { type: 'ambiguous', options: cands, say: `Which one: ${opts.slice(0, -1).join(', ')} or ${opts[opts.length - 1]}?` };
  }
  return { type: 'illegal', say: piece ? `Your ${NAMES[piece]} can't go to ${squares[squares.length - 1]}.` : `Nothing of yours can go to ${squares[squares.length - 1]}.` };
}

// Commands that don't need an AI. Returns { cmd, arg } or null.
export function parseCommand(heard) {
  const s = ' ' + String(heard).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const has = re => re.test(s);
  if (has(/\b(repeat|say (that|it) again|again please|what did you (play|do|move)|your (last )?move|last move)\b/)) return { cmd: 'repeat' };
  if (has(/\b(help|commands|what can i say)\b/)) return { cmd: 'help' };
  if (has(/\b(undo|take ?back|takeback|go back)\b/)) return { cmd: 'undo' };
  if (has(/\bresign\b/)) return { cmd: 'resign' };
  if (has(/\b(new game|start over|restart)\b/)) return { cmd: 'new' };
  if (has(/\b(show|peek|reveal)\b.*\bboard\b|\bpeek\b/)) return { cmd: 'show' };
  if (has(/\bhide\b.*\bboard\b/)) return { cmd: 'hide' };
  if (has(/\b(whose (turn|move)|who (is|s) to move|is it my (turn|move))\b/)) return { cmd: 'turn' };
  if (has(/\b(read|list|say|what are) (the |all )?(moves|move list|game)\b|\bmove list\b/)) return { cmd: 'moves' };
  if (has(/\b(eval|evaluation|who is (better|winning)|whos (better|winning)|score)\b/)) return { cmd: 'eval' };
  const sq = s.replace(/\b([a-h])\s([1-8])\b/g, '$1$2').match(/\b(what|whats|who|which piece)\b.*\b(on|at|in)\s+([a-h][1-8])\b/);
  if (sq) return { cmd: 'square', arg: sq[3] };
  const whose = has(/\b(opponents?|your|black|white|enemy|their|bots?|computers?)\b/) && !has(/\bmy\b/) ? 'theirs' : 'mine';
  const pm = s.match(/\bwhere (is|are|s)\b.*?\b(king|queens?|rooks?|bishops?|knights?|pawns?|pieces?)\b/);
  if (pm) {
    const w = pm[2].replace(/s$/, '');
    const forced = /\b(black|white)\b/.exec(s)?.[1];
    return { cmd: 'where', arg: w === 'piece' ? 'all' : w, whose, color: forced || null };
  }
  if (has(/\b(list|what are|tell me) (all )?(my|the|your|their|black|white|opponents?)? ?pieces\b|\bmy pieces\b|\bposition\b/)) {
    const forced = /\b(black|white)\b/.exec(s)?.[1];
    return { cmd: 'where', arg: 'all', whose, color: forced || null };
  }
  const can = s.match(/\bwhere can (my )?(the )?(king|queen|rook|bishop|knight|pawn)( on ([a-h])\s?([1-8]))? (go|move)\b/);
  if (can) return { cmd: 'canmove', arg: can[3], from: can[5] ? can[5] + can[6] : null };
  return null;
}

// "Knight takes e5, check" — how a move is read aloud
export function moveToSpeech(m, { nato = false } = {}) {
  const FILES = { a: 'alpha', b: 'bravo', c: 'charlie', d: 'delta', e: 'echo', f: 'foxtrot', g: 'golf', h: 'hotel' };
  const sq = x => `${nato ? FILES[x[0]] : x[0].toUpperCase()} ${x[1]}`;
  const tail = m.san.endsWith('#') ? ', checkmate' : m.san.endsWith('+') ? ', check' : '';
  if (m.san.startsWith('O-O-O')) return 'Castles queenside' + tail;
  if (m.san.startsWith('O-O')) return 'Castles kingside' + tail;
  let s;
  if (m.piece === 'p') s = m.captured ? `${nato ? FILES[m.from[0]] : m.from[0].toUpperCase()} pawn takes ${sq(m.to)}` : sq(m.to);
  else {
    const name = NAMES[m.piece][0].toUpperCase() + NAMES[m.piece].slice(1);
    const dis = m.san.match(/^[NBRQK]([a-h]?[1-8]?)x?[a-h][1-8]/)?.[1] || '';
    s = `${name}${dis ? ` from ${dis.length === 2 ? sq(dis) : dis.toUpperCase()}` : ''} ${m.captured ? 'takes' : 'to'} ${sq(m.to)}`;
  }
  if (m.promotion) s += `, promotes to ${NAMES[m.promotion]}`;
  return s + tail;
}
