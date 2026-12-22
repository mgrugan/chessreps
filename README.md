# OpenReps: a free chess opening trainer

A static site you can host on GitHub Pages. You learn an opening repertoire move by move with a coach note for every move, then keep it in memory with spaced-repetition practice.

## Courses ("Masters")

| Course | Side | Lines | Training depths |
| --- | --- | --- | --- |
| The Italian Game | White | 122 | Essentials 30 · Advanced 60 · Full Mastery 122 |
| The Caro-Kann | Black | 30 | Essentials 19 · Full Mastery 30 |
| Alapin Sicilian | White | 57 | Essentials 20 · Full Mastery 57 |
| Counter the Scandinavian | White | 38 | Essentials 12 · Full Mastery 38 |
| Counter the French | White | 30 | Essentials 12 · Full Mastery 30 |
| O'Kelly Sicilian | Black | 30 | Essentials 16 · Full Mastery 30 |
| Sicilian Kan | Black | 52 | Essentials 25 · Full Mastery 52 |
| Counter the Caro-Kann (generated) | White | 27 + 8 traps | Essentials 12 · Full Mastery 27 |
| Counter the Sicilian: Open (generated) | White | 28 + 10 traps | Essentials 12 · Full Mastery 28 |

The Italian (9), Alapin (10), Scandinavian (8) and French (10) courses also have **trap lines**: a natural opponent mistake and the winning punishment, each checked with Stockfish. Traps are part of every training depth.

## Generating new courses

`tools/generate-course.mjs` builds a repertoire from the Lichess masters explorer and checks it with Stockfish (`apt install stockfish`):

```bash
node tools/generate-course.mjs --id caro-counter --color white --start "e4 c6" --reach 0.012 --maxply 22
```

For your moves it picks the most-played master move within 0.6 pawns of the engine's best. For the opponent it follows every reply with at least a 6% share while the chance of reaching that position stays above `--reach`. Add `--club` with a `LICHESS_TOKEN` to also include replies common in 1600–2000 Lichess games.

You can also **import your own course** from the home page. It accepts one line per row, a multi-game PGN, or a study with nested variations. Imported courses are saved in your browser.

## Training modes

- **Learn**: the coach explains each move, an arrow shows it, and you play it on the board. Finishing a line "discovers" it.
- **Practice**: spaced repetition. A line you play perfectly comes back after 1, 2.5, 6… days. A mistake brings it back after two other lines, and keeps doing so until you play it clean. With nothing due, Practice reviews your weakest lines without repeating recent ones.
- **Drill**: Quizlet-Learn-style rounds of 8 lines dealt from a shuffled cycle (every learned line once before any repeats). A miss sends the line back two lines later within the round, and it must then be played clean twice. Rounds are saved.
- **Time**: a 3-minute sprint. Each correct move scores a point, and each wrong move costs 5 seconds.
- **Puzzles**: you start in the middle of a line and find the repertoire move. You get an Elo-style rating.
- **Arena**: you play any line in your depth with no help. A perfect opening wins rating.

The settings match the original layout: coach notes (Auto / Every move / On tap), arrows (Off / With notes / Always), a Stockfish evaluation bar that runs locally, 5 board colours, 2 piece sets, coach text size, training depth, "skip the shared start", confetti and haptics (vibration on Android, the system haptic tick on iOS 18+). The app makes no sounds. They also include share position, start over and reset course progress. The **Select Line** dialog lists every line with its name, its status and the full PGN, and it can copy all lines as PGN.

## Run locally

Any static server works, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deploy to GitHub Pages

1. Go to the repository's **Settings → Pages**.
2. Under *Build and deployment*, choose **Deploy from a branch**.
3. Pick the branch and the `/ (root)` folder, then click Save.
4. The site will be at `https://<user>.github.io/chessreps/` in about a minute.

## Editing course content

- Lines live in `data/*.txt`, one line per row (`Name|1. e4 ...` sets a name). After editing them, run `node tools/build-courses.mjs` to validate the lines and regenerate `js/courses/*.js`.
- Coach notes live in `js/notes/*.js`. Each note is keyed by the move path from the start, for example `"e4 e5 Nf3 Nc6 Bc4"` explains 3.Bc4. A move with no note gets a generated explanation instead.

## Credits and licences

- Board: [chessground](https://github.com/lichess-org/chessground) (GPL-3.0)
- Move rules: [chess.js](https://github.com/jhlywa/chess.js) (BSD-2)
- Engine: [Stockfish 17.1 lite via stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0)
- Pieces: cburnett (GPL-2+) and Staunty by sadsnake1 (CC BY-NC-SA 4.0), both taken from Lichess.

The coach notes were written for this project.

Because it bundles GPL components, this project is distributed under the GPL-3.0.

## Personal courses from your own games

`tools/analyze-games.mjs` runs Stockfish over a player's games (exported from the Chess.com public API) and flags every move where the win chance dropped by 8% or more. `tools/make-personal-courses.mjs` turns those flags into two courses. **Your Missed Tactics** holds puzzles with a single clear solution: tactics you missed, or ones your mistake allowed (in those you play the opponent's side). **Your Middlegame: Better Squares** holds quiet moments where a clearly better square or plan existed. These courses start from the game position. In Learn they work as quizzes, so the move isn't shown until you've tried.

## Blindfold chess (voice)

`blindfold.html` lets you play bots by voice with the board hidden. There are 8 levels, from Beginner (~600) to full-strength Stockfish 17.1. The bot says its moves aloud with the browser's text-to-speech. You answer by push-to-talk: hold the mic button (or the space bar), or tap to start and stop. Chrome, Edge and Safari have built-in speech recognition. You can also type. Ask "where are my pieces", "what's on e4", "where can my knight go", "who is winning", "repeat", "take back" or "peek" at any time. All of that runs in the browser; the spoken-move parser is `js/speech-parse.js`.

### Optional AI helper on Vercel

`api/blindfold.js` is a Vercel serverless function that calls Claude (`claude-opus-5-5`, low effort, server-side refusal fallback enabled). It handles speech the local parser can't match and free-form questions ("is my king safe?", "what is the bot threatening?"). It only returns moves from the legal-move list the page sends.

1. On vercel.com, choose **Add New → Project** and import this GitHub repository. Use framework preset **Other**, no build command, and the repository root as the output directory.
2. Under **Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY`: your Anthropic API key.
   - `ALLOWED_ORIGINS`: `https://<your-user>.github.io`. Only needed if you keep using the GitHub Pages site.
3. Deploy. Then either:
   - use the `https://<project>.vercel.app` site, where the AI helper switches on automatically, or
   - paste `https://<project>.vercel.app/api/blindfold` into **Blindfold → AI assistant** on the GitHub Pages site.

Each AI request costs roughly a cent, and it is only made when the local parser can't handle what you said.

## Tactics trainer

`tactics.html` holds 9,053 puzzles from the Lichess puzzle database, which is public domain. The puzzles cover 33 patterns, about 280 each. They were picked for reliability (≥800 plays, popularity ≥85%, low rating deviation) and spread over ratings from 600 to 2500. Rebuild the set with `zstd -dc lichess_db_puzzle.csv.zst | python3 -I tools/select-puzzles.py > tactics/puzzles.json`.

The design follows the learning research:

- **Learn a pattern** uses blocked practice for new skills. Each lesson gives the idea and a "what to look for" checklist, then 10 themed puzzles that ramp up to your rating. Score 6/10 and the pattern joins mixed training.
- **Daily mixed training** uses interleaving with spaced retrieval. Due reviews and new puzzles come from every pattern, with the theme hidden and weak patterns weighted higher. A missed puzzle comes back 3 puzzles later, then after 1, 3, 7, 16, 35… days. An adaptive Elo keeps the puzzles near your level.
- **Woodpecker cycles** are one fixed set of 120 puzzles, solved repeatedly with each cycle's time and accuracy tracked.
- **Spot the pattern** gives you 8 seconds to name the motif, to train recognition speed.

### Personalised tactics sections

Three extra groups on the tactics page are built from a player's Chess.com games. They use only aggregate statistics from those games: none of the player's own positions or game links are stored.

- **Your openings**: for each opening the player meets most, 300 Lichess puzzles from games in that opening, taken from the opening or early middlegame, with the solver on the player's side. Each section has a lesson on the opening's typical tactical patterns and lets you practise one pattern inside that opening.
- **Middlegame tactics**: 170 extra middlegame puzzles for each of 24 patterns, ordered by how often each pattern decided the player's analysed games.
- **Positional play**: quiet positions from master games in the player's openings, where one calm move is clearly best. Each comes with an in-depth explanation of why that move is needed and why the natural alternatives are worse.

To rebuild them:

```bash
node tools/analyze-games.mjs games.json mistakes.json --depth 13
```

```bash
node tools/classify-mistakes.mjs mistakes.json games.json stats.json
```

```bash
zstd -dc lichess_db_puzzle.csv.zst | python3 -I tools/select-extra.py tools/my-openings.json tactics/puzzles.json > tactics/extra.json
```

```bash
node tools/mine-positional.mjs candidates.json --per 7
```

```bash
node tools/build-positional.mjs candidates.json:explanations.json
```

`tools/my-openings.json` lists the openings, the side played, and the Lichess opening tags used for each.
