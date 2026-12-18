/**
 * Simulated players with human limits.
 *
 * Each persona is a beam search clipped by working memory (beam width 3–4),
 * a lookahead depth, and a node budget. On top of that:
 *   - greedy bias (pick the locally closer tilt and skip thinking)
 *   - gaussian noise on the evaluation
 *   - misclick rate (the other tilt)
 *   - ~250 ms reaction time plus Fitts-law time to hit a rotate button
 *   - limited rewind: they can undo only the last few states they still remember
 *
 * Trials are independent. Success is first-try: no learning across attempts.
 */

import { applyMove, heuristic, isWin, mulberry32, packState, startPositions } from "./physics.js";

export const PERSONAS = {
  novice: {
    name: "novice",
    wm: 3,
    depth: 2,
    budget: 28,
    noise: 0.85,
    misclick: 0.07,
    rt: 0.25,
    rtPerPly: 0.09,
    maxMoves: 18,
    patience: 60,
    stallLimit: 5,
    undoProb: 0.75,
    maxUndos: 3,
    greedyBias: 0.22,
  },
  rusher: {
    name: "rusher",
    wm: 3,
    depth: 1,
    budget: 8,
    noise: 1.5,
    misclick: 0.12,
    rt: 0.18,
    rtPerPly: 0.04,
    maxMoves: 14,
    patience: 30,
    stallLimit: 4,
    undoProb: 0.25,
    maxUndos: 2,
    greedyBias: 0.62,
  },
  thinker: {
    name: "thinker",
    wm: 4,
    depth: 4,
    budget: 140,
    noise: 0.22,
    misclick: 0.03,
    rt: 0.25,
    rtPerPly: 0.11,
    maxMoves: 24,
    patience: 100,
    stallLimit: 7,
    undoProb: 0.9,
    maxUndos: 4,
    greedyBias: 0.05,
  },
};

/** Fitts' law for the two rotate buttons. Exported so the report quotes the real constants. */
export const FITTS = {
  a: 0.16,
  b: 0.13,
  distancePx: 168,
  widthPx: 76,
  sameButton: 0.2,
};

export function fittsTime(sameButton) {
  if (sameButton) return FITTS.sameButton;
  const id = Math.log2((2 * FITTS.distancePx) / FITTS.widthPx);
  return FITTS.a + FITTS.b * id;
}

function gauss(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function greedyAction(level, g, xs, ys) {
  let best = null;
  for (const action of ["L", "R"]) {
    const next = applyMove(level, g, xs, ys, action);
    if (next.cycled) continue;
    const h = isWin(level, next.xs, next.ys) ? -100 : heuristic(level, next.xs, next.ys);
    if (
      !best ||
      h < best.h ||
      (h === best.h && next.moved && !best.moved) ||
      (h === best.h && next.moved === best.moved && action === "R")
    ) {
      best = { action, h, moved: next.moved };
    }
  }
  return best ? best.action : "R";
}

/**
 * Depth-limited beam. Working memory keeps only `wm` positions per ply,
 * so a wide tree is forgotten even when the budget is not spent.
 * Returns the first tilt of the best remembered line.
 */
export function beamAction(level, g, xs, ys, persona, rng, recent) {
  let beam = [{ g, xs, ys, first: null, h: heuristic(level, xs, ys), depth: 0 }];
  let bestFirst = null;
  let bestScore = Infinity;
  let expansions = 0;

  for (let d = 0; d < persona.depth; d++) {
    const next = [];
    for (const node of beam) {
      if (isWin(level, node.xs, node.ys)) {
        const score = -1000 + node.depth;
        if (node.first && score < bestScore) {
          bestScore = score;
          bestFirst = node.first;
        }
        continue;
      }
      for (const action of ["L", "R"]) {
        if (expansions >= persona.budget) break;
        expansions++;
        const ns = applyMove(level, node.g, node.xs, node.ys, action);
        if (ns.cycled) continue;
        const first = node.first ?? action;
        const win = isWin(level, ns.xs, ns.ys);
        let h = win ? -1000 + (d + 1) : heuristic(level, ns.xs, ns.ys);
        if (!win && recent && recent.has(packState(ns.g, ns.xs, ns.ys))) h += 2;
        h += persona.noise * gauss(rng);
        next.push({ g: ns.g, xs: ns.xs, ys: ns.ys, first, h, depth: d + 1 });
        if (win && h < bestScore) {
          bestScore = h;
          bestFirst = first;
        }
      }
    }
    next.sort((a, b) => a.h - b.h);
    beam = next.slice(0, persona.wm);
    if (bestFirst && bestScore < -100) break;
    if (!next.length) break;
  }

  if (bestFirst) return bestFirst;
  if (beam.length && beam[0].first) return beam[0].first;
  return rng() < 0.5 ? "L" : "R";
}

export function playTrial(level, persona, rng) {
  const start = startPositions(level);
  let g = start.g;
  let xs = start.xs.slice();
  let ys = start.ys.slice();
  const history = [];
  const seen = new Map();
  let moves = 0;
  let undos = 0;
  let time = 0.35; // a beat to read the board before the first tilt
  let lastAction = null;
  let banned = null;
  let bestH = heuristic(level, xs, ys);
  let stall = 0;
  let reason = "timeout";

  const remember = () => {
    const keys = new Set();
    for (const snap of history) keys.add(packState(snap.g, snap.xs, snap.ys));
    keys.add(packState(g, xs, ys));
    return keys;
  };

  const doUndo = () => {
    if (!history.length || undos >= persona.maxUndos) return false;
    if (rng() > persona.undoProb) return false;
    const snap = history.pop();
    banned = lastAction;
    g = snap.g;
    xs = snap.xs;
    ys = snap.ys;
    lastAction = snap.lastAction;
    undos++;
    time += 0.28 + Math.abs(gauss(rng)) * 0.04;
    stall = 0;
    return true;
  };

  while (moves < persona.maxMoves && time < persona.patience) {
    if (isWin(level, xs, ys)) {
      return { ok: true, moves, undos, time, reason: "solved" };
    }
    const key = packState(g, xs, ys);
    const visits = (seen.get(key) || 0) + 1;
    seen.set(key, visits);
    if (visits >= 3) {
      if (!doUndo()) return { ok: false, moves, undos, time, reason: "loop" };
      continue;
    }

    let action;
    if (rng() < persona.greedyBias) action = greedyAction(level, g, xs, ys);
    else action = beamAction(level, g, xs, ys, persona, rng, remember());
    if (banned && action === banned) action = action === "L" ? "R" : "L";
    banned = null;
    if (rng() < persona.misclick) action = action === "L" ? "R" : "L";

    const depthUsed = persona.depth;
    time += Math.max(0.08, persona.rt + persona.rtPerPly * Math.max(0, depthUsed - 1) + gauss(rng) * 0.03);
    const same = action === lastAction;
    const mt = fittsTime(same);
    time += Math.max(0.08, mt * (1 + 0.12 * gauss(rng)));

    history.push({ g, xs: xs.slice(), ys: ys.slice(), lastAction });
    if (history.length > persona.wm) history.shift();

    const next = applyMove(level, g, xs, ys, action);
    if (!next.cycled) {
      g = next.g;
      xs = next.xs;
      ys = next.ys;
    }
    lastAction = action;
    moves++;

    const h = heuristic(level, xs, ys);
    if (h < bestH) {
      bestH = h;
      stall = 0;
    } else stall++;
    if (stall >= persona.stallLimit) {
      if (!doUndo()) return { ok: false, moves, undos, time, reason: "stuck" };
    }
  }

  if (isWin(level, xs, ys)) return { ok: true, moves, undos, time, reason: "solved" };
  if (time >= persona.patience) reason = "patience";
  else if (moves >= persona.maxMoves) reason = "moves";
  return { ok: false, moves, undos, time, reason };
}

export function simulateLevel(level, trials, seed, personaNames = ["novice", "rusher", "thinker"]) {
  const rng = mulberry32(seed >>> 0);
  const out = {};
  for (const name of personaNames) {
    const persona = PERSONAS[name];
    let solved = 0;
    let giveups = 0;
    let moveSum = 0;
    let timeSum = 0;
    let solvedMoves = 0;
    let solvedTime = 0;
    const reasons = {};
    for (let i = 0; i < trials; i++) {
      const trial = playTrial(level, persona, rng);
      if (trial.ok) {
        solved++;
        solvedMoves += trial.moves;
        solvedTime += trial.time;
      } else {
        giveups++;
        reasons[trial.reason] = (reasons[trial.reason] || 0) + 1;
      }
      moveSum += trial.moves;
      timeSum += trial.time;
    }
    out[name] = {
      success: trials ? solved / trials : 0,
      giveup: trials ? giveups / trials : 0,
      movesAll: trials ? moveSum / trials : 0,
      timeAll: trials ? timeSum / trials : 0,
      movesSolved: solved ? solvedMoves / solved : null,
      timeSolved: solved ? solvedTime / solved : null,
      reasons,
      trials,
    };
  }
  const blend = personaNames.reduce((s, n) => s + out[n].success, 0) / personaNames.length;
  return { personas: out, blend };
}

/**
 * Smallest lookahead at which a noiseless thinker-like beam prefers an optimal first move.
 * 5 means even depth 4 still wants the wrong tilt — a brute-force-shaped puzzle.
 */
export function minLookahead(level, optimalActions) {
  if (!optimalActions || !optimalActions.length) return 5;
  const quiet = mulberry32(1);
  const zeroNoise = { ...PERSONAS.thinker, noise: 0, depth: 1, budget: 8, wm: 4, greedyBias: 0 };
  const { g, xs, ys } = startPositions(level);
  for (let depth = 1; depth <= 4; depth++) {
    const persona = {
      ...zeroNoise,
      depth,
      budget: depth === 1 ? 4 : depth === 2 ? 16 : depth === 3 ? 40 : 100,
      wm: depth >= 3 ? 4 : 3,
    };
    // Average out nothing — noise is 0, but beam still calls gauss. Freeze rng.
    const action = beamAction(level, g, xs, ys, persona, quiet, null);
    if (optimalActions.includes(action)) return depth;
  }
  return 5;
}
