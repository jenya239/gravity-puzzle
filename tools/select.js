/**
 * Flow-curve selection.
 *
 * Fifty slots. A new mechanic every ten levels, taught on the first of those
 * ten. A breather (an easier, more obvious board) every 5–7 levels.
 * The number on each slot is the target mean first-try success of the
 * novice, rusher, and thinker. First ten stay gentle.
 * Standard slots want a real wrong first idea: the greedy tilt is not optimal,
 * and the measured first-try rate stays near the target instead of collapsing.
 */

import { WALL } from "../js/physics.js";

export const BAND_OF_LEVEL = (i) => Math.floor((i - 1) / 10);

const TEACH = new Set([1, 11, 21, 31, 41]);
const BREATH = new Set([6, 13, 19, 26, 33, 39, 46]);

/** Target mean first-try success, level 1 → 50. */
export const TARGETS = [
  0.98, 0.96, 0.94, 0.92, 0.9, 0.93, 0.9, 0.88, 0.87, 0.85,
  0.93, 0.85, 0.9, 0.82, 0.79, 0.76, 0.74, 0.72, 0.89, 0.76,
  0.92, 0.84, 0.81, 0.78, 0.75, 0.88, 0.76, 0.74, 0.72, 0.71,
  0.92, 0.83, 0.88, 0.78, 0.75, 0.73, 0.74, 0.72, 0.87, 0.71,
  0.92, 0.82, 0.78, 0.75, 0.73, 0.88, 0.74, 0.72, 0.71, 0.7,
];

export function slotsFor(bandIds) {
  return TARGETS.map((target, idx) => {
    const i = idx + 1;
    let role = "standard";
    if (TEACH.has(i)) role = "teaching";
    else if (BREATH.has(i)) role = "breather";
    else if (i <= 10) role = "gentle";
    let ahaMin = 0.2;
    if (role === "teaching" || role === "breather" || i <= 4) ahaMin = 0;
    else if (role === "gentle") ahaMin = 0.02;
    else if (i <= 20) ahaMin = 0.12;
    return { i, role, target, ahaMin, band: bandIds[BAND_OF_LEVEL(i)] };
  });
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  const dp = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = cost === 0 ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[n];
}

export function similarity(a, b) {
  if (!a?.solution || !b?.solution) return 0;
  if (a.solution === b.solution && a.gemPath === b.gemPath) return 1;
  const d = levenshtein(a.solution, b.solution);
  const denom = Math.max(a.solution.length, b.solution.length, 1);
  let s = 1 - d / denom;
  if (a.gemPath && a.gemPath === b.gemPath) s = Math.max(s, 0.82);
  return s;
}

export function breathing(level) {
  let min = 4;
  for (const g of level.gems) {
    let n = 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const x = g.x + dx;
      const y = g.y + dy;
      if (x < 0 || y < 0 || x >= level.w || y >= level.h) continue;
      if (level.cells[y * level.w + x] !== WALL) n++;
    }
    min = Math.min(min, n);
  }
  return min;
}

function arrowCount(level) {
  let n = 0;
  for (const c of level.cells) if (c >= 2 && c <= 5) n++;
  return n;
}

function mirrorCount(level) {
  let n = 0;
  for (const c of level.cells) if (c === 6 || c === 7) n++;
  return n;
}

function doorStartsOpen(level) {
  for (const c of level.crates) {
    if (level.cells[c.y * level.w + c.x] === 8) return true;
  }
  for (const g of level.gems) {
    if (level.cells[g.y * level.w + g.x] === 8) return true;
  }
  return false;
}

export function annotate(candidate, sim) {
  const a = candidate.ev.analysis;
  const success = {};
  const giveup = {};
  const moves = {};
  const time = {};
  for (const [name, row] of Object.entries(sim.personas)) {
    success[name] = round(row.success);
    giveup[name] = round(row.giveup);
    moves[name] = row.movesSolved == null ? null : round(row.movesSolved);
    time[name] = row.timeSolved == null ? null : round(row.timeSolved);
  }
  const blend = round(sim.blend);
  const structural =
    clamp(a.opt / 10) * 0.4 + clamp((candidate.ev.lookahead - 1) / 4) * 0.3 + clamp(a.deadFrac) * 0.3;
  const difficulty = round(0.45 * structural + 0.55 * (1 - blend));
  const unfair = sim.personas.thinker.success < 0.4 && a.opt >= 5;
  return {
    ...candidate,
    sim,
    success,
    giveup,
    moves,
    time,
    blend,
    difficulty,
    unfair,
    opt: a.opt,
    aha: a.aha,
    solution: a.solution,
    gemPath: a.gemPath,
    states: a.states,
    deadEnds: a.deadEnds,
    tempting: a.tempting,
    lookahead: candidate.ev.lookahead,
    brute: candidate.ev.brute || unfair,
    simple: candidate.ev.simple,
    necessary: !!candidate.ev.necessary?.ok,
    interacts: !!candidate.ev.necessary?.interacts,
    greedyWrong: a.greedyWrong,
    retreat: a.retreat,
  };
}

function round(n) {
  return Math.round(n * 1000) / 1000;
}
function clamp(n) {
  return Math.max(0, Math.min(1, n));
}

export function shortlist(pool, n) {
  const buckets = new Map();
  for (const c of pool) {
    const k = Math.min(c.ev.analysis.opt, 8);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(c);
  }
  const out = [];
  const used = new Set();
  let progress = true;
  while (out.length < n && progress) {
    progress = false;
    for (const opt of [...buckets.keys()].sort((a, b) => a - b)) {
      const arr = buckets.get(opt);
      while (arr.length) {
        const c = arr.shift();
        if (used.has(c.uid)) continue;
        const shaped = { solution: c.ev.analysis.solution, gemPath: c.ev.analysis.gemPath };
        if (out.some((o) => similarity(shaped, { solution: o.ev.analysis.solution, gemPath: o.ev.analysis.gemPath }) > 0.92)) {
          continue;
        }
        used.add(c.uid);
        out.push(c);
        progress = true;
        break;
      }
      if (out.length >= n) break;
    }
  }
  return out;
}

function maxSim(c, chosen) {
  let m = 0;
  for (const o of chosen) {
    const s = similarity(c, o);
    if (s > m) m = s;
  }
  return m;
}

function eligible(c, slot, relax) {
  if (c.band && c.band !== slot.band) return false;
  if (c.brute && !relax.allowBrute) return false;
  if (!c.necessary && slot.band !== "base") return false;
  if (c.opt > relax.optMax) return false;
  if (c.opt < 2) return false;
  if (slot.i <= 10 && c.opt > 4) return false;
  if (slot.i <= 10 && c.blend < 0.83 - Math.min(relax.blendSlack, 0.04)) return false;
  if (slot.role === "standard") {
    if (c.blend < relax.stdFloor || c.blend > relax.stdCeil) return false;
    if (c.simple && !relax.allowSimple) return false;
    if (!relax.allowPlain) {
      if (!c.greedyWrong) return false;
      if (c.aha < Math.max(0.15, slot.ahaMin * relax.ahaScale)) return false;
      if (c.lookahead > 2) return false;
    } else if (c.aha < slot.ahaMin * relax.ahaScale) return false;
  }
  if (slot.i === 1 && !relax.allowPlain) {
    if (c.opt > 3) return false;
    if (!(c.solution.includes("L") && c.solution.includes("R"))) return false;
    if (breathing(c.level) < 2) return false;
  }
  if (slot.role === "teaching") {
    if (c.success.novice < relax.teachNovice) return false;
    if (c.opt > (slot.i === 1 ? 3 : 5) && !relax.looseTeach) return false;
    if (slot.band === "base" && (c.level.crates.length || arrowCount(c.level)) && !relax.looseTeach) return false;
    if (slot.band === "crate" && (c.level.crates.length !== 1 || arrowCount(c.level)) && !relax.looseTeach) return false;
    if (slot.band === "oneway" && (c.level.crates.length > 0 || arrowCount(c.level) !== 1) && !relax.looseTeach) return false;
    if (slot.band === "plate" && (c.level.crates.length !== 1 || doorStartsOpen(c.level) || arrowCount(c.level)) && !relax.looseTeach) return false;
    if (slot.band === "mirror" && (c.level.crates.length > 0 || mirrorCount(c.level) !== 1) && !relax.looseTeach) return false;
    if (slot.band === "twin" && (c.level.gems.length !== 2 || c.level.crates.length || arrowCount(c.level)) && !relax.looseTeach) return false;
  }
  if (slot.role === "breather") {
    if (c.blend < 0.82 - relax.blendSlack) return false;
    if (c.opt > 5 && !relax.looseTeach) return false;
    if (c.success.novice < 0.78 - relax.blendSlack) return false;
  }
  return true;
}

function trySelect(pools, slotList, relax) {
  const chosen = [];
  const used = new Set();
  for (const slot of slotList) {
    const pool = pools[slot.band] || [];
    let best = null;
    let bestScore = Infinity;
    for (const c of pool) {
      if (used.has(c.uid)) continue;
      if (!eligible(c, slot, relax)) continue;
      const sim = maxSim(c, chosen);
      if (sim > relax.simMax) continue;
      let score = Math.abs(c.blend - slot.target) * 3.2 + sim * 0.4;
      if (slot.role === "standard") {
        score -= Math.min(c.aha, 0.8) * 0.32;
        if (c.greedyWrong) score -= 0.04;
        if (c.retreat) score -= 0.03;
      }
      if (slot.role === "teaching" || slot.role === "breather" || slot.role === "gentle") score += c.aha * 0.05;
      if (slot.role === "teaching" && c.opt > 3) score += (c.opt - 3) * 0.12;
      if (slot.i === 1) {
        if (c.opt > 2) score += 0.15;
        if (breathing(c.level) < 2) score += 0.4;
      }
      if (slot.band === "twin" && slot.role === "standard" && c.interacts) score -= 0.08;
      if (chosen.length) {
        const jump = c.blend - chosen[chosen.length - 1].blend;
        if (slot.role === "standard" && jump < -0.16) score += (-0.16 - jump) * 1.4;
        if (slot.role === "breather" && c.blend < chosen[chosen.length - 1].blend + 0.03) score += 0.3;
      }
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) return { chosen: null, failed: slot };
    used.add(best.uid);
    chosen.push({ ...best, role: slot.role, target: slot.target, slot: slot.i });
  }
  return { chosen, failed: null };
}

const LADDER = [
  { ahaScale: 1, teachNovice: 0.85, simMax: 0.92, optMax: 7, blendSlack: 0, allowSimple: false, allowPlain: false, allowBrute: false, looseTeach: false, stdFloor: 0.7, stdCeil: 0.9 },
  { ahaScale: 0.65, teachNovice: 0.8, simMax: 0.96, optMax: 7, blendSlack: 0.02, allowSimple: false, allowPlain: false, allowBrute: false, looseTeach: false, stdFloor: 0.68, stdCeil: 0.92 },
  { ahaScale: 0.4, teachNovice: 0.74, simMax: 0.99, optMax: 8, blendSlack: 0.03, allowSimple: false, allowPlain: false, allowBrute: false, looseTeach: false, stdFloor: 0.66, stdCeil: 0.93 },
  { ahaScale: 0.15, teachNovice: 0.68, simMax: 0.995, optMax: 8, blendSlack: 0.04, allowSimple: false, allowPlain: false, allowBrute: false, looseTeach: true, stdFloor: 0.64, stdCeil: 0.95 },
];

export function selectCurve(pools, bandIds) {
  const slotList = slotsFor(bandIds);
  for (let step = 0; step < LADDER.length; step++) {
    const result = trySelect(pools, slotList, LADDER[step]);
    if (!result.chosen) {
      const slot = result.failed;
      const pool = pools[slot.band] || [];
      const blends = pool.map((c) => c.blend.toFixed(2)).join(" ");
      console.log(`  relax ${step} stuck at #${slot.i} ${slot.role} ${slot.band}; pool blends ${blends}`);
      continue;
    }
    const first10 = result.chosen.slice(0, 10).every((c) => c.blend >= 0.83 - Math.min(LADDER[step].blendSlack, 0.04) && c.opt <= 4);
    if (!first10 && step < LADDER.length - 1) {
      console.log(`  relax ${step} filled 50 but the first ten were too sharp`);
      continue;
    }
    return { chosen: result.chosen, relaxStep: step, relax: LADDER[step] };
  }
  return { chosen: null, relaxStep: LADDER.length, relax: LADDER[LADDER.length - 1] };
}
