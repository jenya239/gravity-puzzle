/**
 * Level generator: random boards, a short mutation climb, then a hard filter.
 *
 * A level is worth simulating when an exact BFS solution is short, the mechanic
 * actually changes that solution, and a noiseless 2-ply search can already see
 * the right first tilt. Deeper "only a computer would find it" boards are dropped.
 * Horizontal mirrors of a keeper are kept too — L and R swap, so the solution
 * is a different gesture even when the idea rhymes.
 */

import {
  ARROW_E,
  ARROW_N,
  ARROW_S,
  ARROW_W,
  DOOR,
  EMPTY,
  MIRROR_BACK,
  MIRROR_SLASH,
  PLATE,
  WALL,
  applyMove,
  asciiLevel,
  cloneLevel,
  isWin,
  replay,
  rowsOf,
  settle,
  startPositions,
  validateLevel,
} from "../js/physics.js";
import { analyze } from "../js/solver.js";
import { minLookahead, simulateLevel } from "../js/personas.js";
import { similarity } from "./select.js";

export function bandSpec(id) {
  const base = { id, g: 2 };
  switch (id) {
    case "base":
      return { ...base, mechanics: ["base"], gems: 1, crates: [0, 0], arrows: [0, 0], mirrors: [0, 0], plate: false, w: [5, 6], h: [6, 7] };
    case "crate":
      return { ...base, mechanics: ["crate"], gems: 1, crates: [1, 2], arrows: [0, 0], mirrors: [0, 0], plate: false, w: [5, 6], h: [6, 7] };
    case "oneway":
      return { ...base, mechanics: ["oneway"], gems: 1, crates: [0, 1], arrows: [1, 2], mirrors: [0, 0], plate: false, w: [5, 6], h: [6, 7] };
    case "plate":
      return { ...base, mechanics: ["plate"], gems: 1, crates: [1, 1], arrows: [0, 0], mirrors: [0, 0], plate: true, w: [5, 6], h: [6, 7] };
    case "mirror":
      return { ...base, mechanics: ["mirror"], gems: 1, crates: [0, 0], arrows: [0, 1], mirrors: [1, 2], plate: false, w: [5, 6], h: [6, 7] };
    case "twin":
      return { ...base, mechanics: ["twin"], gems: 2, crates: [0, 0], arrows: [0, 0], mirrors: [0, 0], plate: false, w: [5, 6], h: [6, 7] };
    default:
      throw new Error(`unknown band ${id}`);
  }
}

function randInt(rng, a, b) {
  return a + Math.floor(rng() * (b - a + 1));
}
function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function emptyLevel(w, h, mechanics) {
  const cells = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      cells[y * w + x] = x === 0 || y === 0 || x === w - 1 || y === h - 1 ? WALL : EMPTY;
    }
  }
  return { w, h, g: 2, cells, gems: [], crates: [], mechanics: [...mechanics] };
}

const keyOf = (x, y) => `${x},${y}`;

export function settleLevel(level) {
  const copy = cloneLevel(level);
  const s = startPositions(copy);
  const xs = s.xs.slice();
  const ys = s.ys.slice();
  const res = settle(copy, copy.g, xs, ys);
  if (res.cycled) return { cycled: true };
  for (let i = 0; i < copy.gems.length; i++) {
    copy.gems[i].x = xs[i];
    copy.gems[i].y = ys[i];
  }
  for (let i = 0; i < copy.crates.length; i++) {
    const k = copy.gems.length + i;
    copy.crates[i].x = xs[k];
    copy.crates[i].y = ys[k];
  }
  if (isWin(copy, xs, ys)) return { instant: true, level: copy };
  return { level: copy };
}

function finish(level) {
  if (!level?.gems?.length) return null;
  const settled = settleLevel(level);
  if (!settled || settled.cycled || settled.instant) return null;
  if (validateLevel(settled.level).length) return null;
  if (!readable(settled.level)) return null;
  return settled.level;
}

function readable(level) {
  const { w, h, cells } = level;
  for (let y = 1; y < h - 1; y++) {
    let open = false;
    for (let x = 1; x < w - 1; x++) if (cells[y * w + x] !== WALL) open = true;
    if (!open) return false;
  }
  for (let x = 1; x < w - 1; x++) {
    let open = false;
    for (let y = 1; y < h - 1; y++) if (cells[y * w + x] !== WALL) open = true;
    if (!open) return false;
  }
  let floors = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] !== WALL) floors++;
  return floors >= 7;
}

function floorsOf(level, pred) {
  const out = [];
  for (let y = 1; y < level.h - 1; y++) {
    for (let x = 1; x < level.w - 1; x++) {
      const c = level.cells[y * level.w + x];
      if (c === WALL) continue;
      if (pred && !pred(x, y, c)) continue;
      out.push({ x, y, c });
    }
  }
  return out;
}

function occSet(level) {
  const s = new Set();
  for (const g of level.gems) s.add(keyOf(g.x, g.y));
  for (const c of level.crates) s.add(keyOf(c.x, c.y));
  return s;
}
function goalSet(level) {
  const s = new Set();
  for (const g of level.gems) s.add(keyOf(g.gx, g.gy));
  return s;
}

function stampBar(level, rng) {
  const y = randInt(rng, 2, level.h - 3);
  const gap = randInt(rng, 1, level.w - 2);
  for (let x = 1; x < level.w - 1; x++) {
    if (x !== gap && rng() < 0.8) level.cells[y * level.w + x] = WALL;
  }
}

function supported(level, x, y, occ) {
  if (y + 1 >= level.h) return true;
  if (level.cells[(y + 1) * level.w + x] === WALL) return true;
  if (occ && occ.has(keyOf(x, y + 1))) return true;
  return false;
}

function placeActors(level, spec, rng) {
  const floors = floorsOf(level, (_x, _y, c) => c === EMPTY || c === PLATE || c === MIRROR_SLASH || c === MIRROR_BACK || (c >= ARROW_N && c <= ARROW_W));
  if (floors.length < spec.gems + 2) return false;
  const goals = [];
  const walled = floors.filter((s) =>
    [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => level.cells[(s.y + dy) * level.w + (s.x + dx)] === WALL),
  );
  const goalPool = walled.length >= spec.gems ? walled : floors;
  for (let i = 0; i < spec.gems; i++) {
    const options = goalPool.filter((s) => !goals.some((g) => g.x === s.x && g.y === s.y));
    if (!options.length) return false;
    goals.push(pick(rng, options));
  }
  const occ = new Set(goals.map((g) => keyOf(g.x, g.y)));
  const seats = floors.filter((s) => !occ.has(keyOf(s.x, s.y)) && supported(level, s.x, s.y));
  if (seats.length < spec.gems) return false;
  const chosen = [];
  for (let i = 0; i < spec.gems; i++) {
    const options = seats.filter((s) => {
      if (chosen.some((c) => c.x === s.x && c.y === s.y)) return false;
      const g = goals[i];
      return Math.abs(s.x - g.x) + Math.abs(s.y - g.y) >= 2;
    });
    if (!options.length) return false;
    chosen.push(pick(rng, options));
  }
  level.gems = chosen.map((s, i) => ({ x: s.x, y: s.y, gx: goals[i].x, gy: goals[i].y }));
  for (const s of chosen) occ.add(keyOf(s.x, s.y));

  const nCrates = spec.crates[1] === 0 ? 0 : randInt(rng, spec.crates[0], spec.crates[1]);
  for (let i = 0; i < nCrates; i++) {
    const spots = floors.filter((s) => {
      if (occ.has(keyOf(s.x, s.y))) return false;
      if (level.cells[s.y * level.w + s.x] === DOOR || level.cells[s.y * level.w + s.x] === PLATE) return false;
      return supported(level, s.x, s.y, occ);
    });
    if (!spots.length) return false;
    const s = pick(rng, spots);
    level.crates.push({ x: s.x, y: s.y });
    occ.add(keyOf(s.x, s.y));
  }
  return true;
}

function placeFeatures(level, spec, rng) {
  const occ = occSet(level);
  const goals = goalSet(level);
  const free = () =>
    floorsOf(level, (x, y, c) => c === EMPTY && !occ.has(keyOf(x, y)) && !goals.has(keyOf(x, y)));
  const arrows = spec.arrows[1] === 0 ? 0 : randInt(rng, spec.arrows[0], spec.arrows[1]);
  for (let i = 0; i < arrows; i++) {
    const spots = free();
    if (!spots.length) return false;
    const s = pick(rng, spots);
    level.cells[s.y * level.w + s.x] = ARROW_N + randInt(rng, 0, 3);
  }
  const mirrors = spec.mirrors[1] === 0 ? 0 : randInt(rng, spec.mirrors[0], spec.mirrors[1]);
  for (let i = 0; i < mirrors; i++) {
    const spots = free();
    if (!spots.length) return false;
    const s = pick(rng, spots);
    level.cells[s.y * level.w + s.x] = rng() < 0.5 ? MIRROR_SLASH : MIRROR_BACK;
  }
  if (spec.plate) {
    const spots = free().filter((s) => supported(level, s.x, s.y));
    if (!spots.length) return false;
    const plate = pick(rng, spots);
    level.cells[plate.y * level.w + plate.x] = PLATE;
    const passages = free().filter((s) => {
      if (s.x === plate.x && s.y === plate.y) return false;
      const east = level.cells[s.y * level.w + s.x + 1] !== WALL;
      const west = level.cells[s.y * level.w + s.x - 1] !== WALL;
      const north = level.cells[(s.y - 1) * level.w + s.x] !== WALL;
      const south = level.cells[(s.y + 1) * level.w + s.x] !== WALL;
      return (east && west) || (north && south);
    });
    if (!passages.length) return false;
    const door = pick(rng, passages);
    level.cells[door.y * level.w + door.x] = DOOR;
  }
  return true;
}

function randomBoard(spec, rng) {
  const w = randInt(rng, spec.w[0], spec.w[1]);
  const h = randInt(rng, spec.h[0], spec.h[1]);
  const level = emptyLevel(w, h, spec.mechanics);
  // Open shelves keep the first levels readable: one gap, then a few extra stones.
  const shelf = (spec.id === "base" || spec.id === "crate") && rng() < 0.42;
  if (shelf) {
    stampBar(level, rng);
    for (let k = 0; k < randInt(rng, 0, 3); k++) {
      level.cells[randInt(rng, 1, h - 2) * w + randInt(rng, 1, w - 2)] = WALL;
    }
  } else {
    const budget = randInt(rng, 3, Math.min(9, (w - 2) * (h - 2) - 4));
    for (let k = 0; k < budget; k++) {
      level.cells[randInt(rng, 1, h - 2) * w + randInt(rng, 1, w - 2)] = WALL;
    }
    if (rng() < 0.65) stampBar(level, rng);
    if (rng() < 0.35) stampBar(level, rng);
  }
  if (!placeActors(level, spec, rng)) return null;
  if (!placeFeatures(level, spec, rng)) return null;
  if (!hasMechanic(level, spec)) return null;
  return finish(level);
}

function hasMechanic(level, spec) {
  let arrows = 0;
  let mirrors = 0;
  let plates = 0;
  let doors = 0;
  for (const c of level.cells) {
    if (c >= ARROW_N && c <= ARROW_W) arrows++;
    if (c === MIRROR_SLASH || c === MIRROR_BACK) mirrors++;
    if (c === PLATE) plates++;
    if (c === DOOR) doors++;
  }
  if (spec.id === "oneway" && arrows < 1) return false;
  if (spec.id === "mirror" && mirrors < 1) return false;
  if (spec.id === "plate" && (plates < 1 || doors < 1 || level.crates.length < 1)) return false;
  if (spec.id === "crate" && level.crates.length < 1) return false;
  if (spec.id === "twin" && level.gems.length < 2) return false;
  return true;
}

function counterfactual(level, analysis, transform) {
  const settled = settleLevel(transform(cloneLevel(level)));
  if (!settled || settled.cycled || settled.instant) return true;
  const alt = settled.level;
  if (!replay(alt, analysis.solution).win) return true;
  const again = analyze(alt);
  if (!again.solvable || again.opt !== analysis.opt) return true;
  return false;
}

function bothMove(level, analysis) {
  if (level.gems.length < 2) return false;
  const played = replay(level, analysis.solution);
  let m0 = false;
  let m1 = false;
  let x0 = level.gems[0].x;
  let y0 = level.gems[0].y;
  let x1 = level.gems[1].x;
  let y1 = level.gems[1].y;
  for (const step of played.steps) {
    if (step.xs[0] !== x0 || step.ys[0] !== y0) m0 = true;
    if (step.xs[1] !== x1 || step.ys[1] !== y1) m1 = true;
    x0 = step.xs[0];
    y0 = step.ys[0];
    x1 = step.xs[1];
    y1 = step.ys[1];
  }
  return m0 && m1;
}

function necessity(level, analysis) {
  const tags = new Set(level.mechanics || []);
  if (tags.has("plate")) {
    return {
      ok: counterfactual(level, analysis, (copy) => {
        for (let i = 0; i < copy.cells.length; i++) if (copy.cells[i] === DOOR) copy.cells[i] = WALL;
        return copy;
      }),
      detail: "plate",
    };
  }
  if (tags.has("mirror")) {
    return {
      ok: counterfactual(level, analysis, (copy) => {
        for (let i = 0; i < copy.cells.length; i++) {
          if (copy.cells[i] === MIRROR_SLASH || copy.cells[i] === MIRROR_BACK) copy.cells[i] = EMPTY;
        }
        return copy;
      }),
      detail: "mirror",
    };
  }
  if (tags.has("oneway")) {
    return {
      ok: counterfactual(level, analysis, (copy) => {
        for (let i = 0; i < copy.cells.length; i++) {
          if (copy.cells[i] >= ARROW_N && copy.cells[i] <= ARROW_W) copy.cells[i] = EMPTY;
        }
        return copy;
      }),
      detail: "oneway",
    };
  }
  if (tags.has("twin")) {
    const ok = bothMove(level, analysis);
    let interacts = false;
    if (ok) {
      const solos = [0, 1].map((keep) => {
        const copy = cloneLevel(level);
        copy.gems = [level.gems[keep]];
        copy.mechanics = ["base"];
        const settled = settleLevel(copy);
        if (!settled || settled.cycled || settled.instant) return { solvable: false, opt: 99 };
        return analyze(settled.level);
      });
      const worst = Math.max(solos[0].opt || 99, solos[1].opt || 99);
      interacts = solos.some((s) => !s.solvable) || worst < analysis.opt;
    }
    return { ok, interacts, detail: "twin" };
  }
  if (tags.has("crate")) {
    return {
      ok: counterfactual(level, analysis, (copy) => {
        copy.crates = [];
        return copy;
      }),
      detail: "crate",
    };
  }
  return { ok: true, detail: "base" };
}

function rememberExample(stats, level, result) {
  const reason = result.reason;
  if (!reason || reason === "ok" || reason === "simple" || reason === "gentle") return;
  if (stats.examples.filter((e) => e.reason === reason).length >= 2) return;
  if (stats.examples.length >= 14) return;
  stats.examples.push({
    reason,
    band: level.mechanics?.[0] || "?",
    opt: result.analysis?.opt ?? null,
    aha: result.analysis?.aha ?? 0,
    lookahead: result.lookahead ?? null,
    ascii: asciiLevel(level),
  });
}

function store(cache, stats, key, result, level) {
  cache.set(key, result);
  stats.reasons[result.reason] = (stats.reasons[result.reason] || 0) + 1;
  if (level) rememberExample(stats, level, result);
  return result;
}

export function signature(level) {
  return `${rowsOf(level).join("/")}|${level.gems.map((g) => `${g.x},${g.y}>${g.gx},${g.gy}`).join(";")}|${level.crates
    .map((c) => `${c.x},${c.y}`)
    .join(";")}@${level.g}`;
}

export function evaluate(level, cache, stats) {
  stats.considered++;
  const key = signature(level);
  if (cache.has(key)) return cache.get(key);
  stats.unique++;
  const errors = validateLevel(level);
  if (errors.length || !readable(level)) {
    return store(cache, stats, key, { score: -1, reason: errors[0] || "unreadable", analysis: null }, null);
  }
  const analysis = analyze(level);
  if (analysis.truncated) return store(cache, stats, key, { score: -1, reason: "too_big", analysis }, level);
  if (!analysis.solvable) return store(cache, stats, key, { score: -1, reason: "unsolvable", analysis }, level);
  if (analysis.opt < 2) return store(cache, stats, key, { score: -1, reason: "too_short", analysis }, level);
  if (analysis.opt > 8) return store(cache, stats, key, { score: 1, reason: "too_long", analysis }, level);
  const need = necessity(level, analysis);
  const lookahead = minLookahead(level, analysis.optimalActions);
  const brute = lookahead >= 4 || analysis.opt >= 9;
  const simple = !!analysis.greedySolves && !analysis.greedyWrong && analysis.opt <= 3;
  const gentle = analysis.opt <= 4 && lookahead <= 2 && !analysis.greedyWrong;
  let score = 8;
  if (analysis.opt >= 3 && analysis.opt <= 6) score += 16;
  else if (analysis.opt === 2) score += 8;
  if (analysis.greedyWrong) score += 14;
  if (analysis.retreat) score += 8;
  if (lookahead === 2 && analysis.greedyWrong) score += 18;
  else if (lookahead <= 2) score += 6;
  else score -= 22;
  if (need.ok) score += 16;
  else score -= 14;
  if (need.interacts) score += 6;
  if (analysis.solution.includes("L") && analysis.solution.includes("R")) score += 4;
  if (brute) score -= 30;
  const reason = !need.ok ? "mechanic_unused" : brute ? "brute" : lookahead > 2 ? "deep" : simple ? "simple" : gentle ? "gentle" : "ok";
  return store(cache, stats, key, { score, reason, analysis, necessary: need, lookahead, brute, simple, gentle }, level);
}

function mutate(level, spec, rng) {
  const copy = cloneLevel(level);
  const goals = goalSet(copy);
  const occ = occSet(copy);
  const roll = rng();
  if (roll < 0.55) {
    const x = randInt(rng, 1, copy.w - 2);
    const y = randInt(rng, 1, copy.h - 2);
    if (occ.has(keyOf(x, y)) || goals.has(keyOf(x, y))) return null;
    const i = y * copy.w + x;
    if (copy.cells[i] === WALL) copy.cells[i] = EMPTY;
    else if (copy.cells[i] === EMPTY) copy.cells[i] = WALL;
    else return null;
  } else if (roll < 0.8) {
    const g = pick(rng, copy.gems);
    const [dx, dy] = pick(rng, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
    const nx = g.gx + dx;
    const ny = g.gy + dy;
    if (nx <= 0 || ny <= 0 || nx >= copy.w - 1 || ny >= copy.h - 1) return null;
    const cell = copy.cells[ny * copy.w + nx];
    if (cell === WALL || cell === DOOR) return null;
    if (occ.has(keyOf(nx, ny))) return null;
    g.gx = nx;
    g.gy = ny;
  } else if (copy.crates.length && roll < 0.92) {
    const c = pick(rng, copy.crates);
    const [dx, dy] = pick(rng, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
    const nx = c.x + dx;
    const ny = c.y + dy;
    if (nx <= 0 || ny <= 0 || nx >= copy.w - 1 || ny >= copy.h - 1) return null;
    if (copy.cells[ny * copy.w + nx] === WALL || copy.cells[ny * copy.w + nx] === DOOR) return null;
    if (occ.has(keyOf(nx, ny)) || goals.has(keyOf(nx, ny))) return null;
    c.x = nx;
    c.y = ny;
  } else {
    return null;
  }
  const done = finish(copy);
  if (!done || !hasMechanic(done, spec)) return null;
  return done;
}

function flipH(level) {
  const { w, h } = level;
  const cells = new Uint8Array(w * h);
  const map = new Map([
    [ARROW_E, ARROW_W],
    [ARROW_W, ARROW_E],
    [MIRROR_SLASH, MIRROR_BACK],
    [MIRROR_BACK, MIRROR_SLASH],
  ]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = level.cells[y * w + x];
      cells[y * w + (w - 1 - x)] = map.get(c) ?? c;
    }
  }
  const fx = (x) => w - 1 - x;
  return finish({
    w,
    h,
    g: level.g,
    cells,
    mechanics: [...level.mechanics],
    gems: level.gems.map((g) => ({ x: fx(g.x), y: g.y, gx: fx(g.gx), gy: g.gy })),
    crates: level.crates.map((c) => ({ x: fx(c.x), y: c.y })),
  });
}

function acceptable(ev, spec) {
  if (!ev.analysis?.solvable) return false;
  if (ev.brute || ev.lookahead > 2) return false;
  if (ev.analysis.opt < 2 || ev.analysis.opt > 7) return false;
  if (spec.id !== "base" && !ev.necessary?.ok) return false;
  const sol = ev.analysis.solution;
  const maj = Math.max(sol.split("L").length - 1, sol.split("R").length - 1) / sol.length;
  if (ev.analysis.opt >= 5 && maj >= 0.8) return false;
  return true;
}

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Drop boards a thinker already fails in a tiny sample. Easy boards skip the screen. */
function fairEnough(level, ev) {
  if (ev.gentle || ev.simple || ev.analysis.opt <= 3) {
    ev.screenBlend = ev.analysis.greedyWrong ? 0.74 : 0.93;
    ev.screenThinker = 1;
    return true;
  }
  const sim = simulateLevel(level, 8, hashString(signature(level)));
  ev.screenBlend = sim.blend;
  ev.screenThinker = sim.personas.thinker.success;
  return sim.personas.thinker.success >= 0.45 && sim.blend >= 0.58;
}

function fitSpicy(ev) {
  return -Math.abs((ev.screenBlend ?? 0.7) - 0.78);
}

function easeGentle(ev) {
  const a = ev.analysis;
  let s = 0;
  if (!a.greedyWrong) s += 4;
  if (a.opt <= 3) s += 3;
  if (a.opt === 2) s += 2;
  if (ev.lookahead <= 1) s += 2;
  if (a.solution.includes("L") && a.solution.includes("R")) s += 1;
  return s;
}

function shaped(level, ev) {
  return { solution: ev.analysis.solution, gemPath: ev.analysis.gemPath };
}

function isSpicy(ev) {
  const a = ev.analysis;
  return !!(a && a.greedyWrong && ev.lookahead <= 2 && a.aha >= 0.15 && a.opt >= 3 && a.opt <= 7);
}

export function evolveBand(spec, rng, opts) {
  const cache = new Map();
  const stats = { considered: 0, unique: 0, reasons: {}, examples: [] };
  const pool = [];
  const seen = new Set();
  const t0 = Date.now();
  const want = opts.want ?? (opts.attempts > 1000 ? 28 : 10);
  const wantSpicy = opts.wantSpicy ?? Math.round(want * 0.55);
  const wantGentle = opts.wantGentle ?? Math.max(4, want - wantSpicy);
  const hill = opts.hill ?? 2;
  let spicy = 0;
  let gentle = 0;

  const similarTo = (level, ev, ignoreUid) => {
    const shape = shaped(level, ev);
    return pool.some((p) => p.uid !== ignoreUid && similarity(shaped(p.level, p.ev), shape) > 0.86);
  };

  const worstIndex = (hot) => {
    let idx = -1;
    let worst = Infinity;
    for (let i = 0; i < pool.length; i++) {
      if (pool[i].spicy !== hot) continue;
      const fit = hot ? fitSpicy(pool[i].ev) : easeGentle(pool[i].ev);
      if (fit < worst) {
        worst = fit;
        idx = i;
      }
    }
    return idx;
  };

  const consider = (level, ev) => {
    if (!acceptable(ev, spec)) return false;
    const hot = isSpicy(ev);
    const uid = signature(level);
    if (seen.has(uid)) return false;
    const count = hot ? spicy : gentle;
    const cap = hot ? wantSpicy : wantGentle;
    let replaceAt = -1;
    if (count >= cap) {
      replaceAt = worstIndex(hot);
      if (replaceAt < 0) return false;
      if (similarTo(level, ev, pool[replaceAt].uid)) return false;
    } else if (similarTo(level, ev, null)) {
      return false;
    }
    if (!fairEnough(level, ev)) {
      stats.reasons.persona_hard = (stats.reasons.persona_hard || 0) + 1;
      if (stats.examples.filter((e) => e.reason === "persona_hard").length < 2) {
        stats.examples.push({
          reason: "persona_hard",
          band: spec.id,
          opt: ev.analysis.opt,
          aha: ev.analysis.aha,
          lookahead: ev.lookahead,
          ascii: asciiLevel(level),
          note: "A short sample of the thinker already failed, or the 8-trial screen put the board under a 58% first-try rate.",
        });
      }
      return false;
    }
    if (replaceAt >= 0) {
      const better = hot
        ? fitSpicy(ev) > fitSpicy(pool[replaceAt].ev) + 0.02
        : easeGentle(ev) > easeGentle(pool[replaceAt].ev);
      if (!better) return false;
      seen.add(uid);
      pool[replaceAt] = { uid, level, ev, spicy: hot };
      return true;
    }
    seen.add(uid);
    pool.push({ uid, level, ev, spicy: hot });
    if (hot) spicy++;
    else gentle++;
    return true;
  };

  for (let i = 0; i < opts.attempts; i++) {
    let level = randomBoard(spec, rng);
    if (!level) {
      stats.considered++;
      stats.reasons.unstable = (stats.reasons.unstable || 0) + 1;
      continue;
    }
    let ev = evaluate(level, cache, stats);
    for (let h = 0; h < hill; h++) {
      if (ev.score < 0 && rng() < 0.5) break;
      const child = mutate(level, spec, rng);
      if (!child) continue;
      const ce = evaluate(child, cache, stats);
      if (ce.score > ev.score) {
        level = child;
        ev = ce;
      }
    }
    if (!consider(level, ev)) continue;
    const flipped = flipH(level);
    if (flipped && hasMechanic(flipped, spec)) {
      const fe = evaluate(flipped, cache, stats);
      consider(flipped, fe);
    }
    if (opts.onProgress && (i + 1) % (opts.progressEvery || 500) === 0) {
      opts.onProgress({ attempt: i + 1, attempts: opts.attempts, pool: pool.length, unique: stats.unique });
    }
  }
  pool.sort((a, b) => b.ev.score - a.ev.score);
  return { pool, stats, ms: Date.now() - t0, spec, spicy, gentle };
}
