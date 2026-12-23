"""Collects real games that follow a player's own opening lines from a Lichess database dump (CC0).
   curl -s <lichess_db_standard_rated_YYYY-MM.pgn.zst> | zstd -dc | mawk -f tools/prefilter-pool.awk | python3 -I tools/collect-pool.py userlines.json pool.jsonl
userlines.json: [{ side, section, moves: [SAN...], w }]  (the player's games, first 24 plies)
A game is kept when it is rapid or classical, both players are rated 1500-2150 (Lichess scale),
and its first plies repeat one of the player's own games for at least 8 plies (6 for rare flank lines)."""
import sys, json, re
lines = json.load(open(sys.argv[1])); out = open(sys.argv[2], 'a')
trie = {}
for l in lines:
    if not l['section'] or l['section'] == 'b-caro': continue
    node = trie
    for mv in l['moves'][:20]:
        node = node.setdefault(mv, {'#': {}})
        node['#'][l['section']] = node['#'].get(l['section'], 0) + l['w']
MIN = {'b-english-flank': 6, 'w-modern': 6, 'b-qg': 6, 'b-d4-systems': 6, 'w-petrov': 6}
CAP = 7000
count = {}
strip = re.compile(r'\{[^}]*\}|\d+\.+|[?!]+|\$\d+')
hdr = {}; ok = True; n = kept = 0
for raw in sys.stdin.buffer:
    if raw[0:1] == b'[':
        if raw.startswith(b'[Event '):
            hdr = {}; n += 1
            ok = b'Rapid' in raw or b'Classical' in raw
            if n % 100000 == 0: sys.stderr.write('%d games scanned, %d kept %s\n' % (n, kept, json.dumps(count))); sys.stderr.flush(); out.flush()
        elif ok:
            if raw.startswith(b'[WhiteElo') or raw.startswith(b'[BlackElo'):
                try: e = int(raw.split(b'"')[1])
                except ValueError: e = 0
                if e < 1500 or e > 2150: ok = False
                hdr[raw[1:9].decode()] = e
            elif raw.startswith(b'[Site'): hdr['site'] = raw.split(b'"')[1].decode().rsplit('/', 1)[-1]
            elif raw.startswith(b'[Termination') and b'Normal' not in raw: ok = False
        continue
    if not ok or raw[0:2] != b'1.': continue
    text = raw.decode('utf8', 'replace')
    has_eval = '%eval' in text
    head = strip.sub(' ', text[:1400] if not has_eval else text[:2600]).split()
    node = trie; d = 0; sec = None
    for mv in head[:20]:
        nxt = node.get(mv)
        if nxt is None: break
        node = nxt; d += 1
    if d < 6: continue
    sec = max(node['#'].items(), key=lambda kv: kv[1])[0]
    if d < MIN.get(sec, 8): continue
    if count.get(sec, 0) >= CAP: continue
    moves = strip.sub(' ', text).split()
    if moves and moves[-1] in ('1-0', '0-1', '1/2-1/2', '*'): moves.pop()
    if len(moves) < 44: continue
    evals = None
    if has_eval:
        evals = re.findall(r'%eval (#?-?[\d.]+)', text)
    count[sec] = count.get(sec, 0) + 1; kept += 1
    out.write(json.dumps({'id': hdr.get('site'), 'sec': sec, 'd': d, 'we': hdr.get('WhiteElo'), 'be': hdr.get('BlackElo'), 'moves': moves, 'evals': evals}) + '\n')
sys.stderr.write('done: %d games scanned, %d kept %s\n' % (n, kept, json.dumps(count)))
