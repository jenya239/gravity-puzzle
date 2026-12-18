import assert from "node:assert/strict";
import test from "node:test";
import {
  DOOR,
  EMPTY,
  PLATE,
  WALL,
  applyMove,
  isStable,
  isWin,
  packState,
  parseLevel,
  replay,
  settle,
  startPositions,
  turnGravity,
  unpackState,
  validateLevel,
} from "../js/physics.js";

function blank(w, h) {
  const cells = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      cells[y * w + x] = x === 0 || y === 0 || x === w - 1 || y === h - 1 ? WALL : EMPTY;
    }
  }
  return cells;
}

test("gravity turns only ±90°, never 180° in one gesture", () => {
  assert.equal(turnGravity(2, "R"), 3);
  assert.equal(turnGravity(2, "L"), 1);
  assert.equal(turnGravity(0, "L"), 3);
  assert.notEqual(turnGravity(2, "R"), 0);
});

test("pack/unpack roundtrip", () => {
  const xs = [1, 4, 2];
  const ys = [3, 6, 1];
  const back = unpackState(packState(2, xs, ys), 3);
  assert.equal(back.g, 2);
  assert.deepEqual(back.xs, xs);
  assert.deepEqual(back.ys, ys);
});

test("a stack falls front-first and does not tunnel", () => {
  const level = {
    w: 5,
    h: 6,
    g: 2,
    cells: blank(5, 6),
    gems: [{ x: 2, y: 1, gx: 1, gy: 1 }],
    crates: [{ x: 2, y: 2 }],
  };
  const { xs, ys } = startPositions(level);
  const res = settle(level, 2, xs, ys);
  assert.equal(res.cycled, false);
  assert.deepEqual(xs, [2, 2]);
  assert.deepEqual(ys, [3, 4]);
});

test("pieces overshoot a goal unless something stops them on it", () => {
  const cells = blank(5, 6);
  const level = {
    w: 5,
    h: 6,
    g: 2,
    cells,
    gems: [{ x: 2, y: 1, gx: 2, gy: 2 }],
    crates: [],
  };
  const { xs, ys } = startPositions(level);
  settle(level, 2, xs, ys);
  assert.equal(ys[0], 4);
  assert.equal(isWin(level, xs, ys), false);
});

test("one-way tiles allow entry only along the arrow and always allow leaving", () => {
  const cells = blank(5, 5);
  cells[2 * 5 + 2] = 3; // east arrow
  const level = {
    w: 5,
    h: 5,
    g: 1,
    cells,
    gems: [{ x: 1, y: 2, gx: 3, gy: 2 }],
    crates: [],
  };
  const forward = startPositions(level);
  settle(level, 1, forward.xs, forward.ys);
  assert.equal(forward.xs[0], 3);
  assert.equal(forward.ys[0], 2);

  const back = { xs: [3], ys: [2] };
  settle(level, 3, back.xs, back.ys);
  assert.equal(back.xs[0], 3, "cannot enter an east arrow while travelling west");

  const leave = { xs: [2], ys: [2] };
  settle(level, 0, leave.xs, leave.ys);
  assert.equal(leave.ys[0], 1, "a piece already on an arrow may leave any way");
});

test("a slash mirror bends a gem and ignores crates", () => {
  const cells = blank(5, 5);
  cells[2 * 5 + 2] = 6; // /
  const level = {
    w: 5,
    h: 5,
    g: 2,
    cells,
    gems: [{ x: 2, y: 1, gx: 1, gy: 2 }],
    crates: [],
  };
  const gem = startPositions(level);
  settle(level, 2, gem.xs, gem.ys);
  assert.deepEqual([gem.xs[0], gem.ys[0]], [1, 2]);

  cells[2 * 5 + 2] = 6;
  const withCrate = {
    ...level,
    gems: [],
    crates: [{ x: 2, y: 1 }],
  };
  // kinds: crate only. Rebuild properly.
  withCrate.gems = [];
  const xs = [2];
  const ys = [1];
  settle(withCrate, 2, xs, ys, { kinds: [1] });
  assert.deepEqual([xs[0], ys[0]], [2, 3], "crates fall straight through a mirror");
});

test("a plate opens a door on the following microstep", () => {
  const cells = blank(5, 6);
  cells[2 * 5 + 2] = PLATE;
  cells[3 * 5 + 2] = DOOR;
  const open = {
    w: 5,
    h: 6,
    g: 2,
    cells,
    gems: [{ x: 2, y: 1, gx: 2, gy: 4 }],
    crates: [],
  };
  const xs = [2];
  const ys = [1];
  settle(open, 2, xs, ys);
  assert.equal(ys[0], 4, "gem crosses the plate and then the door");

  const shut = {
    w: 5,
    h: 6,
    g: 2,
    cells: blank(5, 6),
    gems: [{ x: 2, y: 1, gx: 2, gy: 4 }],
    crates: [],
  };
  shut.cells[3 * 5 + 2] = DOOR;
  const sx = [2];
  const sy = [1];
  settle(shut, 2, sx, sy);
  assert.equal(sy[0], 2, "a closed door stops the gem on the cell before it");
});

test("crate already holding a plate lets another piece through immediately", () => {
  const cells = blank(5, 6);
  cells[3 * 5 + 1] = PLATE;
  cells[4 * 5 + 1] = WALL;
  cells[2 * 5 + 2] = DOOR;
  const level = {
    w: 5,
    h: 6,
    g: 2,
    cells,
    gems: [{ x: 2, y: 1, gx: 2, gy: 4 }],
    crates: [{ x: 1, y: 3 }],
  };
  const { xs, ys } = startPositions(level);
  settle(level, 2, xs, ys);
  assert.equal(ys[0], 4);
  assert.equal(ys[1], 3, "the crate stays on the plate");
});

test("applyMove settles in the new gravity and restores positions if a mirror loops", () => {
  const cells = blank(4, 4);
  // Two mirrors facing each other so a gem in the middle can loop.
  cells[1 * 4 + 1] = 6;
  cells[1 * 4 + 2] = 7;
  const level = {
    w: 4,
    h: 4,
    g: 2,
    cells,
    gems: [{ x: 1, y: 1, gx: 2, gy: 2 }],
    crates: [],
  };
  const moved = applyMove(level, 2, [1], [2], "L");
  assert.equal(moved.g, 1);
  // Either it settles somewhere legal or the cycle is rejected without corrupting the start cell.
  assert.ok(moved.xs[0] >= 0 && moved.xs[0] < 4);
  if (moved.cycled) assert.equal(moved.xs[0], 1);
});
