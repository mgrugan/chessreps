// Lessons for the personalised sections of the tactics trainer.
// OWN_PATTERNS: the kinds of mistake the exercises in tactics/own.json are built around.
// POSITIONAL_LESSONS: themes of the master-game positions in tactics/positional.json.

export const OWN_PATTERNS = [
  { key: 'quiet', icon: '🤫', name: 'The quiet winning move',
    idea: 'The strongest move is not a capture or a check. It improves one piece or makes one threat, and the win only shows up two or three moves later. These are the moves that get skipped because nothing on the board is shouting.',
    look: ['Before you take or check, ask which of their pieces or squares cannot be defended a second time.', 'Look for a move that makes two threats at once, even if neither wins on the spot.', 'If your attack needs one more piece, bringing it in is usually stronger than cashing in early.', 'Check their best reply to your quiet move. If they have no useful move, it works.'] },
  { key: 'deep', icon: '🔭', name: 'Combinations three moves deep',
    idea: 'A forcing line where every move has to be exact and the material only falls at the end. The first move is easy to find. Seeing why move three works is the exercise.',
    look: ['Count the forcing moves for both sides: checks, captures, then threats.', 'Calculate until the position is quiet, not until you have won something.', 'When your line seems to fail, look for an in-between move for either side at each step.', 'Their most stubborn defence is the one to calculate, not the most cooperative.'] },
  { key: 'sacrifice', icon: '🔥', name: 'Sacrifices that pay off later',
    idea: 'You give material first and get it back with interest, or mate, a few moves on. You do not need to see everything, but you need to see why the opponent cannot simply take and defend.',
    look: ['A king with few defenders, or pinned or overloaded defenders, is the signal.', 'After the sacrifice, count attackers and defenders around the target again.', 'Look at declining too: a good sacrifice still works when they do not take.', 'If the follow-up needs a quiet move, make sure they have no counter-threat in that moment.'] },
  { key: 'defend-deep', icon: '🛡️', name: 'See their idea two moves ahead',
    idea: 'Only one move holds. The natural move, the one a real player chose in this position, loses to a line that is two or three moves long. The threat is not on the board yet, so you have to find it for them.',
    look: ['Ask what their last move changed: which line opened, which piece now looks at your king or queen.', 'Give them two moves in a row in your head. If that wins something, deal with it now.', 'Before your intended move, check every forcing reply to it, not just the obvious one.', 'The safe move is often modest: a king step, a defended square, a piece brought back.'] },
  { key: 'defend-now', icon: '🧯', name: 'Check what is loose before you move',
    idea: 'One move holds and the natural move drops material at once: a piece left undefended, a defender moved away, a capture that cannot be recaptured. These are fast-move mistakes, and the cure is a five-second check.',
    look: ['List your undefended pieces before every move. Anything loose is a tactic waiting to happen.', 'If the piece you want to move is defending something, find out what.', 'After a capture, count the whole exchange on that square, not just the first recapture.', 'A pinned piece is not a defender.'] },
  { key: 'positional', icon: '🧭', name: 'No tactic: find the plan',
    idea: 'Nothing wins by force. One calm move is clearly better than the natural-looking one because it fixes what the position needs: a bad piece, a pawn break, the opponent\'s only active idea.',
    look: ['Find your worst piece and ask where it wants to be.', 'Ask what your opponent would play with a free move, and whether you should stop it.', 'Which pawn break opens the position for your pieces, and is it ready?', 'Trades: keep the pieces that do work, offer the ones that do not.'] },
];
export const OWN_KINDS = {
  tactic: { name: 'Find the win', icon: '🎯', blurb: 'There is a win, but it takes several exact moves or starts with a quiet one.' },
  defend: { name: 'Hold the position', icon: '🛡️', blurb: 'One move holds. The move a real player chose here loses.' },
  positional: { name: 'Best move', icon: '🧭', blurb: 'No tactic. One calm move is clearly best.' },
};


// ---------------------------------------------------------------- positional play
// `paras` is shown in full on the lesson page: these ideas need more explanation than a tactic.
export const POSITIONAL_LESSONS = [
  { id: 'worstPiece', name: 'Improve your worst piece', icon: '🔧',
    idea: 'When there is no tactic, find the piece that is doing the least and give it a better job.',
    paras: [
      'In a quiet position every piece should be doing something: controlling central squares, pointing at a weakness, or defending something that needs it. Usually one piece is clearly doing less than the others, such as a knight on the rim, a bishop blocked by its own pawns, or a rook with no open file.',
      'Improving that piece is almost never a mistake, because it raises the level of your whole position without committing your pawns. A typical manoeuvre takes two or three moves (Nf3-d2-f1-g3, or ...Bc8-d7-e8-h5). Decide the destination square first, then find the route.',
      'Compare this with a "busy" move such as a one-move threat that is easily parried. After the opponent answers, your piece is often worse placed than before and you have used a tempo.',
    ],
    look: ['Which of my pieces would I least miss if it vanished? That one needs a new square.', 'Where would it be perfect? Find the square first, then the route.', 'Does the move also stop something the opponent wants?'] },
  { id: 'outpost', name: 'Outposts and strong squares', icon: '🗼',
    idea: 'A square in the enemy half that no enemy pawn can ever attack is a permanent home for a knight.',
    paras: [
      'An outpost is a square, usually on the fourth to sixth rank, that the opponent can no longer attack with a pawn and that you can support with one of yours. A knight there cannot be driven away cheaply: the opponent must give up a bishop or rook for it, or live with it.',
      'From an outpost a knight attacks up to eight squares in the enemy camp, blocks a file, and often ties pieces down to defending pawns. That is why strong players will spend three moves bringing a knight to d5, e5, f5 or their mirror squares.',
      'The same thinking works in reverse: before you push a pawn, ask which square it stops guarding for ever. Pawn moves cannot be taken back, and the hole they leave is the opponent\'s outpost.',
    ],
    look: ['Which squares in their half can no enemy pawn attack?', 'Can a knight reach one in two or three moves?', 'Can I trade off the one piece that could challenge it (usually a bishop of that colour or a knight)?'] },
  { id: 'pawnBreak', name: 'Pawn breaks', icon: '🔨',
    idea: 'Pawn breaks open lines for your pieces. The right one, at the right moment, changes the whole position.',
    paras: [
      'When pawns are locked, pieces have nothing to attack. A pawn break is a pawn move that offers an exchange and so opens a file or diagonal. Every structure has its standard breaks, for example ...c5 and ...f6 against a white pawn chain on d4/e5, d4 in the Italian, ...d5 in the Sicilian, c4 or e4 against a d5 centre.',
      'A break is right when your pieces are ready to use the lines it opens: rooks behind the pawn, the king safe, and development complete. The same break a move too early just loses a pawn or opens the position for the opponent.',
      'If you do not know what to do in a closed position, ask which break you are playing for and put your pieces where they will be best once it happens.',
    ],
    look: ['Which pawn moves offer an exchange and open a line?', 'Who benefits from the open line: whose rooks and bishops are closer to it?', 'What must I prepare first (a rook move, king safety, a defender of the pawn)?'] },
  { id: 'rightTrade', name: 'Trade the right pieces', icon: '⚖️',
    idea: 'Every exchange changes who is better. Trade the opponent\'s best piece and keep your own.',
    paras: [
      'Pieces are not equal just because they have the same name. A bishop hemmed in by its own pawns is worth less than a knight on a strong square; a defender of the king is worth more than an idle piece on the other wing. Before any exchange, compare the two pieces that leave the board and the ones that stay.',
      'Good reasons to trade: you are ahead in material, you are cramped, the opponent\'s piece is their best attacker or defender, or the exchange damages their pawns. Good reasons not to: you have more space, you are attacking, or your piece is simply better than theirs.',
      'A common slip is the automatic trade that helps the opponent: it develops their piece with the recapture, gives up the bishop pair for nothing, or swaps off your only active piece.',
    ],
    look: ['Which is their best piece? Can I exchange it?', 'After the trade, whose remaining pieces are better?', 'Does the recapture improve their position (development, open file) or damage it (doubled pawns)?'] },
  { id: 'prophylaxis', name: 'Stop their plan first', icon: '🚫',
    idea: 'Ask what the opponent wants to do next. If you can stop it with a useful move, do that before your own plan.',
    paras: [
      'Prophylaxis means preventing the opponent\'s idea before it happens. It is the habit that most separates strong players from improving ones: before choosing a move, ask "if it were their turn, what would they play?"',
      'Typical prophylactic moves are small: h3 to stop a pin or a knight jump, Kh1 or Kb1 to step off a diagonal, a3 to keep a piece out of b4, a rook move that defends a pawn before it is attacked. The best ones also improve your own position.',
      'Prophylaxis also covers king safety. Making luft, removing the king from an open line, or keeping a defender near the king costs one move now and saves a piece later.',
    ],
    look: ['What is their most useful next move? Can I prevent it?', 'Which of my pieces or pawns will be attacked soon?', 'Is my king on the same line as an enemy queen, rook or bishop?'] },
  { id: 'openFile', name: 'Rooks: files and the seventh rank', icon: '🗄️',
    idea: 'Rooks need open lines. Take the open file first, double on it, and aim for the seventh rank.',
    paras: [
      'A rook behind its own pawn does little. On an open file it controls the whole line and can enter the enemy position, usually on the seventh rank, where it attacks pawns from the side and confines the king.',
      'When only one file is open, whoever controls it has a lasting advantage, so the fight is about tempo: put a rook there first, double before the opponent can challenge, and cover the entry squares so their rooks cannot contest it.',
      'Semi-open files matter too. A rook facing an enemy pawn on a half-open file ties a piece to its defence, and a rook lifted to the third rank can swing over to an attack.',
    ],
    look: ['Which files are open or about to open?', 'Can I get a rook there before they do, and double?', 'Is there an entry square on the seventh rank?'] },
  { id: 'space', name: 'Space and restriction', icon: '📐',
    idea: 'More space means more room for your pieces and less for theirs. Use pawns to take squares away from enemy pieces.',
    paras: [
      'A pawn advance that is safe gains squares behind it for your pieces and takes squares away from the opponent\'s. A knight that has no good square, or a bishop staring at a pawn wall, is a long-term problem for its owner.',
      'With more space, avoid exchanges: the cramped side is relieved by every trade. Keep the pieces on, improve yours behind the pawns, and wait for the cramped position to crack.',
      'Restriction can be very concrete: a pawn to a4 or h4 that stops ...b5 or ...g5, a pawn to e5 that takes f6 from a knight, or a bishop placed to stop an enemy piece from developing.',
    ],
    look: ['Which enemy piece has the fewest good squares? Can a pawn move take away another?', 'Is the advance safe, or does it leave a hole behind it?', 'If I have more space, am I avoiding unnecessary trades?'] },
  { id: 'development', name: 'Finish development and coordinate', icon: '🧩',
    idea: 'Before starting anything, bring the last piece into play, connect the rooks and put the king somewhere safe.',
    paras: [
      'Many early-middlegame mistakes are attacks started with half the army. An attack with three pieces against a fully developed position fails and leaves your pieces offside; the same attack with every piece in play wins.',
      'The checklist is short: are both rooks connected and on useful files, is the king castled, is the queen on a square where she cannot be harassed, and is every minor piece off the back rank? If any answer is no, that is usually the move.',
      'Coordination means pieces protect each other and aim at the same area. Loose, uncoordinated pieces are what tactics feed on, for both sides.',
    ],
    look: ['Is any piece still on its starting square?', 'Are my rooks connected?', 'Are my pieces defending each other, or are some loose?'] },
];
