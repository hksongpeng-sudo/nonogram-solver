# nonogram-solver

[![make.fun](https://make.fun/badge/bounty/nonogram-solver-01-run-20261202)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![make.fun](https://make.fun/badge/entry/nonogram-solver-01-run-20261202/nonogram-solver)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![make.fun](https://make.fun/badge/score/nonogram-solver-01-run-20261202/nonogram-solver)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A fast, deterministic nonogram (paint-by-numbers) solver for the
[make.fun bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202).

## How it works

`main.ts` (Node 22, no dependencies) reads `/input/<id>/puzzle.txt`
for `i001`–`i010` and writes `/output/<id>/solution.txt`.

1. **Line solving to a fixed point** — for every row and column, a
   forward/backward dynamic program counts the placements consistent
   with the known cells and derives, for each cell, whether it is
   filled in every placement, empty in every placement, or undecided.
   Only lines crossed by a changed cell are revisited.
2. **Depth-first backtracking with propagation** — when line solving
   stalls, the solver branches on the line with the fewest remaining
   placements: if it has few placements it tries each whole placement
   in turn, otherwise it guesses the unknown cell whose placements
   split most evenly, tries the majority value first, propagates to a
   fixed point, and backtracks on contradiction.

The search budget is counted in DFS nodes, never by the wall clock,
so two runs produce byte-identical output. Each puzzle gets a node
budget scaled by its size, and the whole set shares a global node
budget, so a set of resistant puzzles still finishes well inside the
60-second wall budget.

## License

MIT — see [LICENSE](LICENSE).
