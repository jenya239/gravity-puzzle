/**
 * Exact solver. The graph is unweighted (every tilt is one move), so BFS
 * finds the shortest solution. A second, backward BFS from winning states
 * marks which reachable states can still be saved — the rest are dead ends.
 */

import {
  applyMove,
  heuristic,
  isWin,
  packState,
  startPositions,
  unpackState,
} from "./physics.js";

const MAX_STATES = 14000;
const MAX_DEPTH = 14;

export function analyze(level, limits = {}) {
  const maxStates = limits.maxStates ?? MAX_STATES;
  const maxDepth = limits.maxDepth ?? MAX_DEPTH;
  const start = startPositions(level);
  const n = start.xs.length;
  const startKey = packState(start.g, start.xs, start.ys);
  const dist = new Map();
  const succ = new Map();
  dist.set(startKey, 0);
  const queue = [startKey];
  let qi = 0;
  let truncated = false;

  while (qi < queue.length) {
    if (dist.size > maxStates) {
      truncated = true;
      break;
    }
    const key = queue[qi++];
    const d = dist.get(key);
    if (d >= maxDepth) continue;
    const st = unpackState(key, n);
    if (isWin(level, st.xs, st.ys)) continue;
    const edges = [];
    for (const action of ["L", "R"]) {
      const next = applyMove(level, st.g, st.xs, st.ys, action);
      if (next.cycled) continue;
      const nk = packState(next.g, next.xs, next.ys);
      edges.push({ action, nk, moved: next.moved });
      if (!dist.has(nk)) {
        dist.set(nk, d + 1);
        queue.push(nk);
      }
    }
    succ.set(key, edges);
  }

  const distGoal = new Map();
  const rev = new Map();
  for (const [key, edges] of succ) {
    for (const e of edges) {
      let list = rev.get(e.nk);
      if (!list) {
        list = [];
        rev.set(e.nk, list);
      }
      list.push(key);
    }
  }
  const rq = [];
  for (const key of dist.keys()) {
    const st = unpackState(key, n);
    if (isWin(level, st.xs, st.ys)) {
      distGoal.set(key, 0);
      rq.push(key);
    }
  }
  let ri = 0;
  while (ri < rq.length) {
    const key = rq[ri++];
    const d = distGoal.get(key);
    const preds = rev.get(key);
    if (!preds) continue;
    for (const pre of preds) {
      if (!distGoal.has(pre)) {
        distGoal.set(pre, d + 1);
        rq.push(pre);
      }
    }
  }

  const solvable = distGoal.has(startKey) && distGoal.get(startKey) > 0;
  const opt = solvable ? distGoal.get(startKey) : Infinity;

  let solution = "";
  if (solvable) {
    const chars = [];
    let key = startKey;
    for (let guard = 0; guard < opt + 1; guard++) {
      const edges = succ.get(key) || [];
      let chosen = null;
      for (const e of edges) {
        if (distGoal.has(e.nk) && distGoal.get(e.nk) === distGoal.get(key) - 1) {
          chosen = e;
          break;
        }
      }
      if (!chosen) break;
      chars.push(chosen.action);
      key = chosen.nk;
      if (distGoal.get(key) === 0) break;
    }
    solution = chars.join("");
  }

  const startH = heuristic(level, start.xs, start.ys);
  const children = [];
  for (const action of ["L", "R"]) {
    const next = applyMove(level, start.g, start.xs, start.ys, action);
    if (next.cycled) {
      children.push({ action, h: 999, key: null, moved: false, cycled: true });
      continue;
    }
    const key = packState(next.g, next.xs, next.ys);
    children.push({
      action,
      h: heuristic(level, next.xs, next.ys),
      key,
      moved: next.moved,
      cycled: false,
      win: isWin(level, next.xs, next.ys),
    });
  }
  // Greedy: lower distance. Tie-break toward the move that actually slides a piece,
  // then toward R, which is the thumb most people try first.
  const greedy = [...children].sort((a, b) => {
    if (a.h !== b.h) return a.h - b.h;
    if (a.moved !== b.moved) return a.moved ? -1 : 1;
    if (a.action !== b.action) return a.action === "R" ? -1 : 1;
    return 0;
  })[0];

  const optimalActions = [];
  if (solvable) {
    for (const c of children) {
      if (c.key != null && distGoal.has(c.key) && distGoal.get(c.key) === opt - 1) {
        optimalActions.push(c.action);
      }
    }
  }
  const greedyWrong = solvable && greedy && !optimalActions.includes(greedy.action);
  const retreat =
    solvable &&
    optimalActions.length > 0 &&
    optimalActions.every((a) => children.find((c) => c.action === a).h > startH);

  let deadEnds = 0;
  let tempting = 0;
  let maxDeadDepth = 0;
  for (const [key, d] of dist) {
    if (!distGoal.has(key)) {
      deadEnds++;
      if (d > maxDeadDepth) maxDeadDepth = d;
      if (d > 0 && d <= Math.min(8, (Number.isFinite(opt) ? opt : 8) + 2)) {
        const st = unpackState(key, n);
        if (heuristic(level, st.xs, st.ys) < startH) tempting++;
      }
    }
  }

  const greedySolves = solvable ? greedyWins(level, start, greedy.action) : false;

  const gemPath = [];
  if (solution) {
    let { g, xs, ys } = start;
    gemPath.push(`${xs[0]},${ys[0]}`);
    for (const action of solution) {
      const next = applyMove(level, g, xs, ys, action);
      g = next.g;
      xs = next.xs;
      ys = next.ys;
      gemPath.push(`${xs[0]},${ys[0]}`);
    }
  }

  const aha = scoreAha({
    solvable,
    opt,
    greedyWrong,
    retreat,
    tempting,
    states: dist.size,
    deadEnds,
    optimalActions,
  });

  return {
    solvable,
    opt: Number.isFinite(opt) ? opt : null,
    solution,
    states: dist.size,
    deadEnds,
    tempting,
    maxDeadDepth,
    truncated,
    startH,
    greedyAction: greedy ? greedy.action : null,
    greedyWrong,
    greedySolves,
    retreat,
    optimalActions,
    aha,
    gemPath: gemPath.join(";"),
    deadFrac: dist.size ? deadEnds / dist.size : 0,
  };
}

function greedyWins(level, start, first) {
  let { g, xs, ys } = start;
  const seen = new Set();
  let action = first;
  for (let step = 0; step < 24; step++) {
    const key = packState(g, xs, ys);
    if (seen.has(key)) return false;
    seen.add(key);
    if (isWin(level, xs, ys)) return true;
    const next = applyMove(level, g, xs, ys, action);
    if (next.cycled) return false;
    g = next.g;
    xs = next.xs;
    ys = next.ys;
    if (isWin(level, xs, ys)) return true;
    let best = null;
    for (const a of ["L", "R"]) {
      const n2 = applyMove(level, g, xs, ys, a);
      if (n2.cycled) continue;
      const h = isWin(level, n2.xs, n2.ys) ? -1 : heuristic(level, n2.xs, n2.ys);
      if (!best || h < best.h || (h === best.h && a === "R" && !best.moved && n2.moved)) {
        best = { a, h, moved: n2.moved };
      }
    }
    if (!best) return false;
    action = best.a;
  }
  return isWin(level, xs, ys);
}

/**
 * Aha: a short solution whose obvious first tilt is wrong,
 * ideally one that walks away from the goal, with tempting dead ends nearby.
 * Very short puzzles are allowed to be obvious (tutorials, breathers).
 */
export function scoreAha({ solvable, opt, greedyWrong, retreat, tempting, states, deadEnds, optimalActions }) {
  if (!solvable || !opt || opt < 2) return 0;
  const lengthBell = Math.exp(-((opt - 6) ** 2) / 10);
  const deception = greedyWrong ? 1 : optimalActions.length === 1 ? 0.15 : 0;
  const retreatScore = retreat ? 1 : 0;
  const trap = Math.max(0, Math.min(1, tempting / 4));
  const dead = Math.max(0, Math.min(1, (deadEnds / Math.max(1, states) - 0.05) / 0.4));
  const narrow = optimalActions.length <= 1 ? 1 : 0.35;
  const raw = 0.4 * deception + 0.22 * retreatScore + 0.2 * trap + 0.1 * dead + 0.08 * narrow;
  // Length shapes it: 2-move puzzles can still be slightly surprising, but they don't score as ideas.
  const floor = opt <= 2 ? 0.45 : opt === 3 ? 0.75 : 1;
  return Math.round(raw * lengthBell * floor * 1000) / 1000;
}

/** Shortest path from an arbitrary position. Used by the in-game hint. */
export function shortestPath(level, g, xs, ys, limits = {}) {
  const maxStates = limits.maxStates ?? MAX_STATES;
  const n = xs.length;
  if (isWin(level, xs, ys)) return { solvable: true, opt: 0, solution: "" };
  const startKey = packState(g, xs, ys);
  const dist = new Map([[startKey, 0]]);
  const prev = new Map();
  const queue = [startKey];
  let qi = 0;
  let winKey = null;
  while (qi < queue.length) {
    if (dist.size > maxStates) break;
    const key = queue[qi++];
    const d = dist.get(key);
    if (d >= MAX_DEPTH) continue;
    const st = unpackState(key, n);
    for (const action of ["L", "R"]) {
      const next = applyMove(level, st.g, st.xs, st.ys, action);
      if (next.cycled) continue;
      const nk = packState(next.g, next.xs, next.ys);
      if (dist.has(nk)) continue;
      dist.set(nk, d + 1);
      prev.set(nk, { key, action });
      if (isWin(level, next.xs, next.ys)) {
        winKey = nk;
        qi = queue.length;
        break;
      }
      queue.push(nk);
    }
  }
  if (winKey == null) return { solvable: false, opt: null, solution: "" };
  const chars = [];
  let cursor = winKey;
  while (cursor !== startKey) {
    const p = prev.get(cursor);
    chars.push(p.action);
    cursor = p.key;
  }
  chars.reverse();
  return { solvable: true, opt: chars.length, solution: chars.join("") };
}
