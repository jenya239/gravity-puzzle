/**
 * SOLA board physics.
 *
 * The player never moves a piece directly. A move turns gravity ±90°.
 * Every loose piece then falls one cell at a time until blocked.
 * Win: after the world is still, every gem rests on its own goal.
 *
 * Directions: 0 N, 1 E, 2 S, 3 W.
 * Actions: "L" turns gravity counter-clockwise (index - 1),
 *          "R" turns gravity clockwise (index + 1).
 * There is no 180° move — the intermediate tilt always happens, and pieces fall during it.
 */

export const DX = [0, 1, 0, -1];
export const DY = [-1, 0, 1, 0];

export const EMPTY = 0;
export const WALL = 1;
export const ARROW_N = 2;
export const ARROW_E = 3;
export const ARROW_S = 4;
export const ARROW_W = 5;
export const MIRROR_SLASH = 6; // /
export const MIRROR_BACK = 7; // \
export const PLATE = 8;
export const DOOR = 9;

export const GEM = 0;
export const CRATE = 1;

/** Reflection of a travel direction off a mirror tile. */
const SLASH = [1, 0, 3, 2]; // / : N↔E, S↔W
const BACK = [3, 2, 1, 0]; // \ : N↔W, S↔E

export const CELL_CHAR = [".", "#", "^", ">", "v", "<", "/", "b", "o", "d"];
const CHAR_CELL = new Map(CELL_CHAR.map((ch, i) => [ch, i]));

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cloneLevel(level) {
  return {
    w: level.w,
    h: level.h,
    g: level.g,
    cells: new Uint8Array(level.cells),
    gems: level.gems.map((g) => ({ x: g.x, y: g.y, gx: g.gx, gy: g.gy })),
    crates: level.crates.map((c) => ({ x: c.x, y: c.y })),
    mechanics: level.mechanics ? [...level.mechanics] : [],
  };
}

export function kindsOf(level) {
  const kinds = [];
  for (let i = 0; i < level.gems.length; i++) kinds.push(GEM);
  for (let i = 0; i < level.crates.length; i++) kinds.push(CRATE);
  return kinds;
}

export function startPositions(level) {
  const xs = [];
  const ys = [];
  for (const gem of level.gems) {
    xs.push(gem.x);
    ys.push(gem.y);
  }
  for (const crate of level.crates) {
    xs.push(crate.x);
    ys.push(crate.y);
  }
  return { g: level.g, xs, ys };
}

export function isWin(level, xs, ys) {
  for (let i = 0; i < level.gems.length; i++) {
    if (xs[i] !== level.gems[i].gx || ys[i] !== level.gems[i].gy) return false;
  }
  return level.gems.length > 0;
}

/** Manhattan distance of each gem to its own goal. Lower is closer. */
export function heuristic(level, xs, ys) {
  let h = 0;
  for (let i = 0; i < level.gems.length; i++) {
    h += Math.abs(xs[i] - level.gems[i].gx) + Math.abs(ys[i] - level.gems[i].gy);
  }
  return h;
}

export function turnGravity(g, action) {
  return action === "R" ? (g + 1) & 3 : (g + 3) & 3;
}

function cellBlocks(cell, pressed, enterDir) {
  if (cell === WALL) return true;
  if (cell === DOOR && !pressed) return true;
  if (cell >= ARROW_N && cell <= ARROW_W) {
    if (enterDir !== cell - ARROW_N) return true;
  }
  return false;
}

function platePressed(cells, w, xs, ys) {
  for (let i = 0; i < xs.length; i++) {
    if (cells[ys[i] * w + xs[i]] === PLATE) return true;
  }
  return false;
}

/**
 * Fall until blocked. Mutates xs/ys.
 * Mirrors redirect gems only, and only when a gem enters the mirror cell.
 * One-way tiles can be entered only along their arrow.
 * A door is open on a microstep iff some piece began that microstep on a plate.
 * Pieces in front (further along their own travel direction) move first,
 * so a stack falls as a stack instead of passing through itself.
 */
export function settle(level, g, xs, ys, opts = {}) {
  const { w, h, cells } = level;
  const kinds = opts.kinds || kindsOf(level);
  const n = xs.length;
  const dirs = new Int8Array(n);
  for (let i = 0; i < n; i++) dirs[i] = g;

  const frames = opts.record ? [{ xs: xs.slice(), ys: ys.slice() }] : null;
  const seen = new Set();
  const maxStep = w * h * (n + 2) + 4;
  const occ = new Int16Array(w * h);
  const order = new Int16Array(n);

  for (let step = 0; step < maxStep; step++) {
    let sig = "";
    for (let i = 0; i < n; i++) sig += `${xs[i]},${ys[i]},${dirs[i]};`;
    if (seen.has(sig)) {
      return { cycled: true, frames, dirs };
    }
    seen.add(sig);

    const pressed = platePressed(cells, w, xs, ys);
    for (let i = 0; i < n; i++) order[i] = i;
    // Insertion sort, n ≤ 4. Larger projection along travel direction goes first.
    for (let i = 1; i < n; i++) {
      const id = order[i];
      const proj = xs[id] * DX[dirs[id]] + ys[id] * DY[dirs[id]];
      let j = i - 1;
      while (j >= 0) {
        const jd = order[j];
        const pj = xs[jd] * DX[dirs[jd]] + ys[jd] * DY[dirs[jd]];
        if (pj >= proj) break;
        order[j + 1] = order[j];
        j--;
      }
      order[j + 1] = id;
    }

    occ.fill(-1);
    for (let i = 0; i < n; i++) occ[ys[i] * w + xs[i]] = i;

    let moved = false;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const dir = dirs[i];
      const nx = xs[i] + DX[dir];
      const ny = ys[i] + DY[dir];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (cellBlocks(cells[ni], pressed, dir)) continue;
      if (occ[ni] !== -1) continue;
      occ[ys[i] * w + xs[i]] = -1;
      xs[i] = nx;
      ys[i] = ny;
      occ[ni] = i;
      if (kinds[i] === GEM) {
        const landed = cells[ni];
        if (landed === MIRROR_SLASH) dirs[i] = SLASH[dir];
        else if (landed === MIRROR_BACK) dirs[i] = BACK[dir];
      }
      moved = true;
    }
    if (!moved) return { cycled: false, frames, dirs };
    if (frames) frames.push({ xs: xs.slice(), ys: ys.slice() });
  }
  return { cycled: true, frames, dirs };
}

export function applyMove(level, g, xs, ys, action, opts = {}) {
  const ng = turnGravity(g, action);
  const nxs = xs.slice();
  const nys = ys.slice();
  const savedX = xs.slice();
  const savedY = ys.slice();
  const res = settle(level, ng, nxs, nys, opts);
  if (res.cycled) {
    return { g: ng, xs: savedX, ys: savedY, cycled: true, frames: null, moved: false };
  }
  let moved = false;
  for (let i = 0; i < nxs.length; i++) {
    if (nxs[i] !== savedX[i] || nys[i] !== savedY[i]) moved = true;
  }
  return { g: ng, xs: nxs, ys: nys, cycled: false, frames: res.frames, moved };
}

export function isStable(level) {
  const { g, xs, ys } = startPositions(level);
  const nxs = xs.slice();
  const nys = ys.slice();
  const res = settle(level, g, nxs, nys);
  if (res.cycled) return false;
  for (let i = 0; i < nxs.length; i++) {
    if (nxs[i] !== xs[i] || nys[i] !== ys[i]) return false;
  }
  return true;
}

export function replay(level, solution) {
  let { g, xs, ys } = startPositions(level);
  const steps = [];
  for (const action of solution) {
    const next = applyMove(level, g, xs, ys, action, { record: false });
    g = next.g;
    xs = next.xs;
    ys = next.ys;
    steps.push({ g, xs: xs.slice(), ys: ys.slice(), cycled: next.cycled, moved: next.moved });
    if (next.cycled) break;
  }
  return { g, xs, ys, win: isWin(level, xs, ys), steps };
}

export function packState(g, xs, ys) {
  let h = g & 3;
  for (let i = 0; i < xs.length; i++) {
    h = (h << 3) | (xs[i] & 7);
    h = (h << 3) | (ys[i] & 7);
  }
  return h;
}

export function unpackState(h, n) {
  const xs = new Array(n);
  const ys = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    ys[i] = h & 7;
    h >>= 3;
    xs[i] = h & 7;
    h >>= 3;
  }
  return { g: h & 3, xs, ys };
}

export function rowsOf(level) {
  const rows = [];
  for (let y = 0; y < level.h; y++) {
    let s = "";
    for (let x = 0; x < level.w; x++) s += CELL_CHAR[level.cells[y * level.w + x]] || "?";
    rows.push(s);
  }
  return rows;
}

export function asciiLevel(level) {
  const grid = rowsOf(level).map((r) => r.split(""));
  level.gems.forEach((gem, i) => {
    const mark = i === 0 ? "x" : "y";
    if (grid[gem.gy] && grid[gem.gy][gem.gx] && grid[gem.gy][gem.gx] !== "#") {
      grid[gem.gy][gem.gx] = mark;
    }
  });
  level.crates.forEach((c) => {
    if (grid[c.y] && grid[c.y][c.x]) grid[c.y][c.x] = "C";
  });
  level.gems.forEach((gem, i) => {
    if (grid[gem.y] && grid[gem.y][gem.x]) grid[gem.y][gem.x] = i === 0 ? "A" : "B";
  });
  return grid.map((r) => r.join("")).join("\n");
}

export function parseLevel(obj) {
  const rows = obj.rows;
  const h = rows.length;
  const w = rows[0].length;
  const cells = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    if (rows[y].length !== w) throw new Error(`row ${y} width`);
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      if (!CHAR_CELL.has(ch)) throw new Error(`bad cell '${ch}'`);
      cells[y * w + x] = CHAR_CELL.get(ch);
    }
  }
  return {
    w,
    h,
    g: obj.g ?? 2,
    cells,
    gems: obj.gems.map((g) => ({ x: g.x, y: g.y, gx: g.gx, gy: g.gy })),
    crates: (obj.crates || []).map((c) => ({ x: c.x, y: c.y })),
    mechanics: obj.mechanics ? [...obj.mechanics] : [],
    id: obj.id,
  };
}

export function serializeLevel(level, extra = {}) {
  return {
    w: level.w,
    h: level.h,
    g: level.g,
    rows: rowsOf(level),
    gems: level.gems.map((g) => ({ x: g.x, y: g.y, gx: g.gx, gy: g.gy })),
    crates: level.crates.map((c) => ({ x: c.x, y: c.y })),
    mechanics: [...(level.mechanics || [])],
    ...extra,
  };
}

export function validateLevel(level) {
  const errors = [];
  const { w, h, cells } = level;
  if (w < 4 || h < 4 || w > 8 || h > 8) errors.push("size");
  const occ = new Set();
  const place = (x, y, what) => {
    if (x < 0 || y < 0 || x >= w || y >= h) {
      errors.push(`${what} bounds`);
      return;
    }
    const c = cells[y * w + x];
    if (c === WALL) errors.push(`${what} on wall`);
    const k = `${x},${y}`;
    if (occ.has(k)) errors.push(`${what} overlap`);
    occ.add(k);
  };
  if (!level.gems.length) errors.push("no gems");
  for (const gem of level.gems) {
    place(gem.x, gem.y, "gem");
    if (gem.gx < 0 || gem.gy < 0 || gem.gx >= w || gem.gy >= h) errors.push("goal bounds");
    else if (cells[gem.gy * w + gem.gx] === WALL || cells[gem.gy * w + gem.gx] === DOOR) {
      errors.push("goal on wall/door");
    }
    if (gem.x === gem.gx && gem.y === gem.gy) errors.push("gem starts on goal");
  }
  const goals = new Set(level.gems.map((g) => `${g.gx},${g.gy}`));
  if (goals.size !== level.gems.length) errors.push("shared goal");
  for (const c of level.crates) place(c.x, c.y, "crate");
  for (let x = 0; x < w; x++) {
    if (cells[x] !== WALL || cells[(h - 1) * w + x] !== WALL) errors.push("border");
  }
  for (let y = 0; y < h; y++) {
    if (cells[y * w] !== WALL || cells[y * w + w - 1] !== WALL) errors.push("border");
  }
  if (!isStable(level)) errors.push("unstable");
  return errors;
}

/** Screen-space point of a logical cell center. Gravity always points down. */
export function logicalDelta(g) {
  // CCW angle applied to the maze so this gravity vector points screen-down.
  if (g === 2) return 0;
  if (g === 3) return Math.PI / 2;
  if (g === 0) return Math.PI;
  return -Math.PI / 2;
}

export function rotateLogical(cx, cy, theta) {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  // CCW in y-down coordinates.
  return [cx * c + cy * s, -cx * s + cy * c];
}
