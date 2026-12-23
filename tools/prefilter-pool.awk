# Fast first pass over a Lichess PGN dump: keeps rapid/classical games between 1500-2150 rated
# players that ended normally, and prints only what tools/collect-pool.py needs.
/^\[Event/ { ok = ($0 ~ /Rapid|Classical/); next }
!ok { next }
/^\[Site/ { site = $0; next }
/^\[WhiteElo/ { split($0, a, "\""); we = a[2] + 0; if (we < 1500 || we > 2150) ok = 0; next }
/^\[BlackElo/ { split($0, a, "\""); be = a[2] + 0; if (be < 1500 || be > 2150) ok = 0; next }
/^\[Termination/ { if ($0 !~ /Normal/) ok = 0; next }
/^1\./ { print "[Event \"Rapid\"]"; print site; print "[WhiteElo \"" we "\"]"; print "[BlackElo \"" be "\"]"; print $0 }
