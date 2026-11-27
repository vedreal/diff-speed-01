[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/vedreal/diff-speed-01/rank.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/vedreal/diff-speed-01/reward.svg)](https://make.fun/c/diff-speed-01-run-20261126)

# diff-speed-01 — a faster drop-in for makefun-diff 1.0.0

Entry for [Diff two texts faster, 27 November 2026](https://make.fun/c/diff-speed-01-run-20261126):
`run(input)` returns exactly makefun-diff 1.0.0's answer for every case — make.fun's
own patch of `{ old, new }` as one JSON string — but faster.

## How it is faster

makefun-diff (derived from jsdiff's Myers line diff) builds its edit script from
linked path objects: one object per (edit depth, diagonal) step, plus a component
object per run, all allocated and linked as the search goes. This entry replaces
that with the same search over integer arrays:

- **Lines interned to integer ids** (one fresh table per case, nothing carried
  between cases). A line's id is twice its part's id, plus one when the line is
  the bare last line (no `\n`), so id equality is line equality. Every line
  comparison in the search is then a single integer compare.
- **V-array Myers search.** The furthest old index reached on each diagonal is
  kept in `Int32Array`s, one per edit depth, with no allocation inside the
  search loop. The tie-break is the rule's own: a deletion wins when deletion
  and insertion reach the same point, no diagonal is pruned, and a move past
  either text's end is no candidate. The script is recovered by walking those
  arrays backwards with the same choices.
- **Same patch formatting.** Common prefix, then common suffix, then the
  search; change runs grouped into hunks with up to 3 kept lines of context,
  runs at most 6 kept lines apart sharing a hunk; a line with no trailing
  newline written with one and followed by `%`.

## Layout

- `main.ts` — the program the harness runs: reads `/input/cases.json`, answers
  each case alone with `run`, writes `/output/answers.json`. Turns V8's
  incremental marking off before importing `solve.js`, as the house baseline does.
- `solve.js` — the dependency-free ES module exporting `run(input)`.

## Local results (practice set, 4 cases)

- All 4 practice answers identical to the reference, byte for byte.
- ~100–135 ms per practice case in-process (reference: ~155–300 ms), and the
  whole program ~0.9 s vs the house baseline's ~1.6 s on this machine.

## License

MIT — see [LICENSE](LICENSE).
