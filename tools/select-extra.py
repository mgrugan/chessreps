"""Selects opening-specific and middlegame puzzles from the Lichess puzzle database.

    zstd -dc lichess_db_puzzle.csv.zst | python3 -I tools/select-extra.py tools/my-openings.json tactics/puzzles.json > tactics/extra.json

Opening sections: puzzles whose OpeningTags match the player's openings, from the opening or
early middlegame (move <= 22), with the solver on the player's side of that opening.
Middlegame: extra 'middlegame' puzzles per tactical pattern.
Output: {"puzzles": {id: [fen, moves, rating, themes]}, "openings": {key: [ids]}, "middlegame": {theme: [ids]}}
"""
import csv
import json
import random
import sys

random.seed(11)
openings = json.load(open(sys.argv[1]))
base = set(json.load(open(sys.argv[2]))['puzzles'].keys())

MG_THEMES = ['sacrifice', 'fork', 'pin', 'skewer', 'discoveredAttack', 'hangingPiece', 'trappedPiece',
             'capturingDefender', 'deflection', 'attraction', 'intermezzo', 'clearance', 'interference',
             'quietMove', 'defensiveMove', 'kingsideAttack', 'queensideAttack', 'exposedKing', 'attackingF2F7',
             'doubleCheck', 'xRayAttack', 'backRankMate', 'mateIn2', 'mateIn3']
BANDS = [(600, 1000, 0.6), (1000, 1300, 1.0), (1300, 1600, 1.3), (1600, 1900, 1.2), (1900, 2200, 0.7), (2200, 2600, 0.3)]
OP_CAP, MG_CAP = 300, 170

def band_weight(r):
    for lo, hi, w in BANDS:
        if lo <= r < hi:
            return w
    return 0

class Reservoir:
    """Weighted reservoir sample (Efraimidis-Spirakis): keep the `cap` items with the largest keys."""
    def __init__(self, cap):
        self.cap, self.items = cap, []
    def add(self, item, weight):
        key = random.random() ** (1.0 / weight)
        if len(self.items) < self.cap:
            self.items.append((key, item))
            if len(self.items) == self.cap:
                self.items.sort()
        elif key > self.items[0][0]:
            self.items[0] = (key, item)
            self.items.sort()
    def ids(self):
        return [i for _, i in self.items]

op_res = {o['key']: Reservoir(OP_CAP) for o in openings}
mg_res = {t: Reservoir(MG_CAP) for t in MG_THEMES}
tag_to_key = {}
for o in openings:
    for t in o['tags']:
        tag_to_key[t] = o
rows = {}
reader = csv.reader(sys.stdin)
header = next(reader)
ix = {h: i for i, h in enumerate(header)}
n = 0
for row in reader:
    n += 1
    try:
        rating = int(row[ix['Rating']]); rd = int(row[ix['RatingDeviation']])
        pop = int(row[ix['Popularity']]); plays = int(row[ix['NbPlays']])
    except ValueError:
        continue
    pid = row[ix['PuzzleId']]
    if pid in base or rd > 95 or pop < 80:
        continue
    w = band_weight(rating)
    if not w:
        continue
    moves = row[ix['Moves']].split()
    if len(moves) < 2 or len(moves) > 10:
        continue
    themes = row[ix['Themes']].split()
    fen = row[ix['FEN']]
    parts = fen.split()
    entry = [fen, row[ix['Moves']], rating, row[ix['Themes']]]
    # opening sections
    otags = row[ix['OpeningTags']].split()
    if otags and plays >= 200:
        fullmove = int(parts[5])
        early = 'opening' in themes or ('middlegame' in themes and fullmove <= 22)
        if early:
            solver = 'black' if parts[1] == 'w' else 'white'   # the side to move in the FEN is the opponent
            for t in otags[:1]:
                o = tag_to_key.get(t)
                if o and (o['color'] == 'both' or o['color'] == solver):
                    op_res[o['key']].add(pid, w)
                    rows[pid] = entry
    # middlegame patterns
    if 'middlegame' in themes and plays >= 1500 and pop >= 88 and rd <= 85:
        for t in themes:
            if t in mg_res:
                mg_res[t].add(pid, w)
                rows[pid] = entry
    if n % 500000 == 0:
        keep = {i for r in list(op_res.values()) + list(mg_res.values()) for i in r.ids()}
        rows = {k: v for k, v in rows.items() if k in keep}
        print(f'{n} rows scanned', file=sys.stderr)

keep = {i for r in list(op_res.values()) + list(mg_res.values()) for i in r.ids()}
by_rating = lambda ids: sorted(ids, key=lambda i: rows[i][2])
out = {
    'puzzles': {k: rows[k] for k in keep},
    'openings': {k: by_rating(r.ids()) for k, r in op_res.items()},
    'middlegame': {t: by_rating(r.ids()) for t, r in mg_res.items()},
}
print(json.dumps(out, separators=(',', ':')))
print(f'scanned {n}, kept {len(keep)}; openings: ' + ', '.join(f'{k}={len(v)}' for k, v in out['openings'].items()) +
      '; middlegame: ' + ', '.join(f'{k}={len(v)}' for k, v in out['middlegame'].items()), file=sys.stderr)
