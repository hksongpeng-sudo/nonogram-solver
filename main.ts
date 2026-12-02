// Nonogram solver: DP line solving to a fixed point, then depth-first
// backtracking with propagation. Line analysis counts placements with
// forward/backward dynamic programming instead of enumerating them.
// Deterministic: work is budgeted by puzzle size and node count, never
// by the wall clock.
// Reads /input/<id>/puzzle.txt for i001..i010 and writes
// /output/<id>/solution.txt (one line per row, '#' filled, '.' empty).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const IDS = [
  "i001", "i002", "i003", "i004", "i005",
  "i006", "i007", "i008", "i009", "i010",
];

// Under the process driver the mounts arrive as environment variables;
// in the grader's container they are unset and the fixed paths apply.
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// Line analysis by dynamic programming (no placement enumeration).
// Counts are capped at COUNT_CAP: exact below the cap, which is all the
// branching heuristic needs. F[i][j] counts ways to place blocks
// 0..j-1 inside cells [0, i); B[i][j] counts ways to place blocks
// j..k-1 inside cells [i, n).
const COUNT_CAP = 1000000;

function lineAnalysis(clues, n, line, details) {
  const k = clues.length;
  const canFill = new Uint8Array(n);
  const canEmpty = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    canFill[i] = line[i] === 0 ? 0 : 1;
    canEmpty[i] = line[i] === 1 ? 0 : 1;
  }
  const prefFill = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) prefFill[i + 1] = prefFill[i] + canFill[i];
  const stride = k + 1;
  const F = new Float64Array((n + 1) * stride);
  F[0] = 1;
  for (let i = 1; i <= n; i++) {
    F[i * stride] = canEmpty[i - 1] ? F[(i - 1) * stride] : 0;
    for (let j = 1; j <= k; j++) {
      let v = canEmpty[i - 1] ? F[(i - 1) * stride + j] : 0;
      const L = clues[j - 1];
      if (i >= L && prefFill[i] - prefFill[i - L] === L) {
        if (i - L === 0) v += F[j - 1];
        else if (canEmpty[i - L - 1]) v += F[(i - L - 1) * stride + j - 1];
      }
      F[i * stride + j] = v > COUNT_CAP ? COUNT_CAP : v;
    }
  }
  let B = null;
  if (details !== false) {
  B = new Float64Array((n + 1) * stride);
  B[n * stride + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    B[i * stride + k] = canEmpty[i] ? B[(i + 1) * stride + k] : 0;
    for (let j = k - 1; j >= 0; j--) {
      let v = canEmpty[i] ? B[(i + 1) * stride + j] : 0;
      const L = clues[j];
      if (i + L <= n && prefFill[i + L] - prefFill[i] === L) {
        if (i + L === n) v += B[n * stride + j + 1];
        else if (canEmpty[i + L]) v += B[(i + L + 1) * stride + j + 1];
      }
      B[i * stride + j] = v > COUNT_CAP ? COUNT_CAP : v;
    }
  }
  }
  const total = F[n * stride + k];
  const forcedFill = new Uint8Array(n);
  const forcedEmpty = new Uint8Array(n);
  const fillCount = new Float64Array(n);
  if (total === 0 || details === false) return { total, forcedFill, forcedEmpty, fillCount };
  for (let c = 0; c < n; c++) {
    if (line[c] !== -1) continue;
    let possEmpty = false;
    if (canEmpty[c]) {
      for (let j = 0; j <= k; j++) {
        if (F[c * stride + j] > 0 && B[(c + 1) * stride + j] > 0) {
          possEmpty = true;
          break;
        }
      }
    }
    if (!possEmpty) forcedFill[c] = 1;
  }
  const diff = new Float64Array(n + 1);
  for (let j = 0; j < k; j++) {
    const L = clues[j];
    for (let s = 0; s + L <= n; s++) {
      if (prefFill[s + L] - prefFill[s] !== L) continue;
      let before;
      if (s === 0) before = j === 0 ? 1 : 0;
      else before = canEmpty[s - 1] ? F[(s - 1) * stride + j] : 0;
      if (before === 0) continue;
      let after;
      if (s + L === n) after = j + 1 === k ? 1 : 0;
      else after = canEmpty[s + L] ? B[(s + L + 1) * stride + j + 1] : 0;
      if (after === 0) continue;
      const wgt = before * after;
      const w = wgt > COUNT_CAP ? COUNT_CAP : wgt;
      diff[s] += w;
      diff[s + L] -= w;
    }
  }
  let run = 0;
  for (let c = 0; c < n; c++) {
    run += diff[c];
    fillCount[c] = run > COUNT_CAP ? COUNT_CAP : run;
    if (line[c] === -1 && fillCount[c] === 0) forcedEmpty[c] = 1;
  }
  return { total, forcedFill, forcedEmpty, fillCount };
}

function parsePuzzle(text) {
  const lines = text.split("\n");
  const first = lines[0].trim().split(/\s+/).map(Number);
  const w = first[0];
  const h = first[1];
  const clues = [];
  for (let i = 1; i <= h + w; i++) {
    const s = (lines[i] ?? "").trim();
    if (s === "") {
      clues.push([]);
    } else {
      clues.push(s.split(/\s+/).map(Number).filter((x) => x > 0));
    }
  }
  return { w, h, rows: clues.slice(0, h), cols: clues.slice(h) };
}

// Enumerate the placements of `clues` on a line of length n that agree
// with the known cells, as arrays of 0/1. Only used when the DP count
// says there are few of them (branching over a whole line), so the
// list stays short; at most `cap` placements are returned.
function enumeratePlacements(clues, n, line, cap) {
  const out = [];
  const k = clues.length;
  const suffix = new Int32Array(k + 1);
  for (let i = k - 1; i >= 0; i--) suffix[i] = suffix[i + 1] + clues[i] + 1;
  const cur = new Int8Array(n);
  function rec(bi, pos) {
    if (out.length >= cap) return;
    if (bi === k) {
      for (let c = pos; c < n; c++) {
        if (line[c] === 1) return;
      }
      out.push(cur.slice());
      return;
    }
    const len = clues[bi];
    const rest = bi + 1 < k ? suffix[bi + 1] - 1 : 0;
    const lastStart = n - len - rest - (bi + 1 < k ? 1 : 0);
    for (let s = pos; s <= lastStart; s++) {
      let ok = true;
      for (let c = pos; c < s; c++) {
        if (line[c] === 1) {
          ok = false;
          break;
        }
      }
      if (!ok) break;
      for (let c = s; c < s + len; c++) {
        if (line[c] === 0) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (bi + 1 < k && line[s + len] === 1) continue;
      for (let c = s; c < s + len; c++) cur[c] = 1;
      rec(bi + 1, bi + 1 === k ? s + len : s + len + 1);
      for (let c = s; c < s + len; c++) cur[c] = 0;
      if (out.length >= cap) return;
    }
  }
  rec(0, 0);
  return out;
}

// Apply one line's forced cells to the grid: cells filled in every
// placement become filled, cells filled in none become empty.
// Returns the list of line positions changed, null on contradiction.
function applyLine(grid, w, h, isRow, idx, clues, n) {
  const line = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    line[i] = grid[isRow ? idx * w + i : i * w + idx];
  }
  const a = lineAnalysis(clues, n, line);
  if (a.total === 0) return null;
  const changed = [];
  for (let i = 0; i < n; i++) {
    if (line[i] !== -1) continue;
    let v = -1;
    if (a.forcedFill[i]) v = 1;
    else if (a.forcedEmpty[i]) v = 0;
    if (v !== -1) {
      grid[isRow ? idx * w + i : i * w + idx] = v;
      changed.push(i);
    }
  }
  return changed;
}

// Line solving to a fixed point, starting from the dirty lines only.
// rowDirty/colDirty are flag arrays: a line is analysed when flagged,
// and a line crossed by a changed cell is flagged again. Returns false
// on contradiction. The flags are all clear on a true return.
function propagate(grid, w, h, rows, cols, rowDirty, colDirty) {
  for (;;) {
    let work = false;
    for (let r = 0; r < h; r++) {
      if (!rowDirty[r]) continue;
      rowDirty[r] = 0;
      const ch = applyLine(grid, w, h, true, r, rows[r], w);
      if (ch === null) return false;
      if (ch.length > 0) {
        work = true;
        for (const c of ch) colDirty[c] = 1;
      }
    }
    for (let c = 0; c < w; c++) {
      if (!colDirty[c]) continue;
      colDirty[c] = 0;
      const ch = applyLine(grid, w, h, false, c, cols[c], h);
      if (ch === null) return false;
      if (ch.length > 0) {
        work = true;
        for (const r of ch) rowDirty[r] = 1;
      }
    }
    if (!work) return true;
  }
}

// The most constrained line (fewest remaining placements) and its
// analysis, or null when the grid is full, or { contradiction: true }.
function bestLine(grid, w, h, rows, cols) {
  let best = null;
  const line = new Int8Array(Math.max(w, h));
  function consider(isRow, idx, clues, n) {
    let hasUnknown = false;
    for (let i = 0; i < n; i++) {
      const v = grid[isRow ? idx * w + i : i * w + idx];
      line[i] = v;
      if (v === -1) hasUnknown = true;
    }
    if (!hasUnknown) return true;
    const total = lineAnalysis(clues, n, line, false).total;
    if (total === 0) return false;
    if (best === null || total < best.total) {
      best = { isRow, idx, total, n, line: line.slice() };
    }
    return true;
  }
  for (let r = 0; r < h; r++) {
    if (!consider(true, r, rows[r], w)) return { contradiction: true };
    if (best !== null && best.total === 2) break;
  }
  if (best === null || best.total > 16) {
    for (let c = 0; c < w; c++) {
      if (!consider(false, c, cols[c], h)) return { contradiction: true };
      if (best !== null && best.total === 2) break;
    }
  }
  if (best === null) return null;
  const clues = best.isRow ? rows[best.idx] : cols[best.idx];
  const a = lineAnalysis(clues, best.n, best.line, true);
  best.fillCount = a.fillCount;
  return best;
}

// Probe the most constrained line: try each of its placements with
// full propagation and keep only the survivors. Cells that agree
// across all survivors are fixed. Returns false on contradiction,
// "done" when the grid is full, true when cells were fixed, "none"
// when there was nothing to probe or nothing was fixed.
// Branching works on whole lines when the line has few placements:
// trying each placement of the most constrained line at once prunes
// far more than guessing one cell. Otherwise fall back to the
// most-evenly-split single cell of that line.
const BRANCH_LINE_MAX = 32;

function chooseBranch(grid, w, h, rows, cols) {
  const best = bestLine(grid, w, h, rows, cols);
  if (best === null) return null;
  if (best.contradiction) return { contradiction: true };
  const total = best.total;
  if (total <= BRANCH_LINE_MAX) {
    const clues = best.isRow ? rows[best.idx] : cols[best.idx];
    const pls = enumeratePlacements(clues, best.n, best.line, BRANCH_LINE_MAX);
    return { isRow: best.isRow, idx: best.idx, n: best.n, placements: pls };
  }
  let pickCell = -1;
  let pickScore = Infinity;
  let pickFilled = 0;
  for (let i = 0; i < best.n; i++) {
    const v = grid[best.isRow ? best.idx * w + i : i * w + best.idx];
    if (v !== -1) continue;
    const filled = best.fillCount[i];
    const score = Math.abs(filled * 2 - total);
    if (score < pickScore) {
      pickScore = score;
      pickCell = i;
      pickFilled = filled;
    }
  }
  let firstVal = pickFilled * 2 >= total ? 1 : 0;
  // Blend the crossing line's marginal: the planted value correlates
  // with both the row's and the column's placement majorities, so the
  // combined fraction orders the two values better than either alone.
  const crossN = best.isRow ? h : w;
  const crossLine = new Int8Array(crossN);
  for (let i = 0; i < crossN; i++) {
    crossLine[i] = grid[best.isRow ? i * w + pickCell : pickCell * w + i];
  }
  const crossClues = best.isRow ? cols[pickCell] : rows[pickCell];
  const ca = lineAnalysis(crossClues, crossN, crossLine, true);
  if (ca.total > 0) {
    const rowFrac = pickFilled / total;
    const colFrac = ca.fillCount[best.idx] / ca.total;
    firstVal = (rowFrac + colFrac) / 2 >= 0.5 ? 1 : 0;
  }
  return { isRow: best.isRow, idx: best.idx, cell: pickCell, firstVal };
}

// Deterministic search budget per puzzle, counted in DFS nodes and
// scaled by puzzle size, so the whole set stays inside the wall
// budget even when a puzzle resists the search.
let nodeLimit = 5000;

// Global work budget across the whole set, counted in DFS nodes, so a
// set of resistant puzzles still finishes well inside the wall budget.
const GLOBAL_NODE_LIMIT = 12000;
let nodesUsed = 0;

function overBudget() {
  return nodeCount > nodeLimit || nodeCount + nodesUsed > GLOBAL_NODE_LIMIT;
}

let nodeCount = 0;

// Depth-first search with propagation at every node. Returns the
// solved grid, or null on contradiction / node budget exhaustion.
function dfs(grid, w, h, rows, cols, rowDirty, colDirty) {
  nodeCount++;
  if (overBudget()) return null;
  if (!propagate(grid, w, h, rows, cols, rowDirty, colDirty)) return null;
  const br = chooseBranch(grid, w, h, rows, cols);
  if (br === null) return grid;
  if (br.contradiction) return null;
  if (br.placements) {
    for (const p of br.placements) {
      const next = grid.slice();
      const rd = new Uint8Array(h);
      const cd = new Uint8Array(w);
      if (br.isRow) {
        rd[br.idx] = 1;
        for (let i = 0; i < br.n; i++) {
          if (next[br.idx * w + i] === -1) {
            next[br.idx * w + i] = p[i];
            cd[i] = 1;
          }
        }
      } else {
        cd[br.idx] = 1;
        for (let i = 0; i < br.n; i++) {
          if (next[i * w + br.idx] === -1) {
            next[i * w + br.idx] = p[i];
            rd[i] = 1;
          }
        }
      }
      const solved = dfs(next, w, h, rows, cols, rd, cd);
      if (solved) return solved;
      if (overBudget()) return null;
    }
    return null;
  }
  const pos = br.isRow ? br.idx * w + br.cell : br.cell * w + br.idx;
  for (const v of [br.firstVal, 1 - br.firstVal]) {
    const next = grid.slice();
    next[pos] = v;
    const rd = new Uint8Array(h);
    const cd = new Uint8Array(w);
    if (br.isRow) {
      rd[br.idx] = 1;
      cd[br.cell] = 1;
    } else {
      cd[br.idx] = 1;
      rd[br.cell] = 1;
    }
    const solved = dfs(next, w, h, rows, cols, rd, cd);
    if (solved) return solved;
    if (overBudget()) return null;
  }
  return null;
}

function solvePuzzle(puzzle) {
  const { w, h, rows, cols } = puzzle;
  const grid = new Int8Array(w * h).fill(-1);
  nodeCount = 0;
  nodeLimit = 1500 + 20 * (w + h);
  const rowDirty = new Uint8Array(h).fill(1);
  const colDirty = new Uint8Array(w).fill(1);
  const solved = dfs(grid, w, h, rows, cols, rowDirty, colDirty);
  nodesUsed += nodeCount;
  const out = solved === null ? grid : solved;
  const lines = [];
  for (let r = 0; r < h; r++) {
    let s = "";
    for (let c = 0; c < w; c++) s += out[r * w + c] === 1 ? "#" : ".";
    lines.push(s);
  }
  return lines.join("\n") + "\n";
}

function main() {
  for (const id of IDS) {
    const text = readFileSync(join(INPUT_DIR, id, "puzzle.txt"), "utf8");
    const puzzle = parsePuzzle(text);
    const solution = solvePuzzle(puzzle);
    const dir = join(OUTPUT_DIR, id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "solution.txt"), solution, "utf8");
  }
}

main();

