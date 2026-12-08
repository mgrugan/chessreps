"""Selects a training set from the Lichess puzzle database (public domain).

    zstd -dc lichess_db_puzzle.csv.zst | python3 -I tools/select-puzzles.py > tactics/puzzles.json

Keeps well-tested, popular puzzles, spread over rating bands, for each training theme.
Output: {"themes": {theme: [ids...]}, "puzzles": {id: [fen, moves, rating, "theme theme ..."]}}
"""
import csv
import json
import random
import sys

random.seed(7)

THEMES = [
    'hangingPiece', 'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'trappedPiece',
    'capturingDefender', 'deflection', 'attraction', 'clearance', 'interference', 'intermezzo',
    'xRayAttack', 'sacrifice', 'quietMove', 'defensiveMove', 'backRankMate', 'smotheredMate',
    'mateIn1', 'mateIn2', 'mateIn3', 'kingsideAttack', 'exposedKing', 'promotion', 'advancedPawn',
    'zugzwang', 'endgame', 'anastasiaMate', 'arabianMate', 'hookMate', 'bodenMate', 'doubleBishopMate',
]
# rating bands and how many puzzles per theme per band (weighted to ~1000-1900)
BANDS = [(600, 900, 25), (900, 1200, 50), (1200, 1500, 70), (1500, 1800, 70), (1800, 2100, 45), (2100, 2500, 20)]
MIN_PLAYS, MAX_RD, MIN_POP = 800, 85, 85

def band_of(r):
    for i, (lo, hi, _) in enumerate(BANDS):
        if lo <= r < hi:
            return i
    return None

# reservoir per (theme, band)
res = {(t, b): [] for t in THEMES for b in range(len(BANDS))}
seen = {(t, b): 0 for t in THEMES for b in range(len(BANDS))}
rows = {}
reader = csv.reader(sys.stdin)
header = next(reader)
idx = {h: i for i, h in enumerate(header)}
n = 0
for row in reader:
    n += 1
    try:
        rating = int(row[idx['Rating']]); rd = int(row[idx['RatingDeviation']])
        pop = int(row[idx['Popularity']]); plays = int(row[idx['NbPlays']])
    except ValueError:
        continue
    if plays < MIN_PLAYS or rd > MAX_RD or pop < MIN_POP:
        continue
    b = band_of(rating)
    if b is None:
        continue
    themes = row[idx['Themes']].split()
    moves = row[idx['Moves']].split()
    if len(moves) < 2 or len(moves) > 10:
        continue
    for t in themes:
        if t not in THEMES:
            continue
        key = (t, b)
        cap = BANDS[b][2]
        seen[key] += 1
        item = row[idx['PuzzleId']]
        if len(res[key]) < cap:
            res[key].append(item)
        else:
            j = random.randrange(seen[key])
            if j < cap:
                res[key][j] = item
        rows[item] = [row[idx['FEN']], row[idx['Moves']], rating, row[idx['Themes']]]
    if n % 500000 == 0:
        # drop rows no longer referenced to keep memory small
        keep = {i for v in res.values() for i in v}
        rows = {k: v for k, v in rows.items() if k in keep}
        print(f'{n} rows scanned', file=sys.stderr)

keep = {i for v in res.values() for i in v}
out = {'themes': {}, 'puzzles': {k: rows[k] for k in keep}}
for t in THEMES:
    ids = [i for b in range(len(BANDS)) for i in res[(t, b)]]
    ids.sort(key=lambda i: rows[i][2])
    out['themes'][t] = ids
print(json.dumps(out, separators=(',', ':')))
print(f'scanned {n}, kept {len(keep)} puzzles; per theme: ' + ', '.join(f'{t}={len(out["themes"][t])}' for t in THEMES), file=sys.stderr)
