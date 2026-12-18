import assert from "node:assert/strict";
import test from "node:test";
import { parseLevel, replay, validateLevel } from "../js/physics.js";
import { PERSONAS, playTrial, simulateLevel } from "../js/personas.js";
import { mulberry32 } from "../js/physics.js";
import { analyze, shortestPath } from "../js/solver.js";

/** Obvious two-tilt shelf: slide east, then drop into the pocket. */
function tutorial() {
  return parseLevel({
    g: 2,
    rows: ["#####", "#...#", "#...#", "###.#", "#...#", "#####"],
    gems: [{ x: 1, y: 2, gx: 3, gy: 4 }],
    crates: [],
    mechanics: ["base"],
  });
}

/**
 * The goal pocket opens upward. The only optimal first tilt slides east,
 * which increases distance. The greedy tilt (west) does not.
 */
function deception() {
  return parseLevel({
    g: 2,
    rows: ["#####", "#.#.#", "#...#", "##.##", "#..##", "#####"],
    gems: [{ x: 1, y: 4, gx: 1, gy: 1 }],
    crates: [],
    mechanics: ["base"],
  });
}

test("tutorial fixture is stable, optimal in two tilts, and greedy-correct", () => {
  const level = tutorial();
  assert.deepEqual(validateLevel(level), []);
  const a = analyze(level);
  assert.equal(a.solvable, true);
  assert.equal(a.opt, 2);
  assert.equal(a.solution, "LR");
  assert.equal(replay(level, a.solution).win, true);
  assert.equal(replay(level, "R").win, false);
  assert.equal(a.greedyWrong, false);
  assert.equal(a.greedySolves, true);
  const hint = shortestPath(level, level.g, [1], [2]);
  assert.equal(hint.solution, "LR");
});

test("deception fixture: short solution, greedy first tilt is not optimal, retreat is required", () => {
  const level = deception();
  assert.deepEqual(validateLevel(level), []);
  const a = analyze(level);
  assert.equal(a.solvable, true);
  assert.equal(a.opt, 4);
  assert.equal(a.solution, "LLLR");
  assert.equal(replay(level, a.solution).win, true);
  assert.equal(replay(level, a.solution.slice(0, 3)).win, false);
  assert.deepEqual(a.optimalActions, ["L"]);
  assert.equal(a.greedyAction, "R");
  assert.equal(a.greedyWrong, true);
  assert.equal(a.retreat, true);
  assert.equal(a.greedySolves, false);
  assert.ok(a.aha > 0.2, `expected an aha, got ${a.aha}`);
});

test("sealed gem is unsolvable and not reported as a short puzzle", () => {
  const level = parseLevel({
    g: 2,
    rows: ["#####", "#A#.#", "#####", "#...#", "#.x.#", "#####"].map((r, i) => {
      if (i === 1) return "#.#.#";
      if (i === 4) return "#...#";
      return r.replaceAll("A", ".").replaceAll("x", ".");
    }),
    gems: [{ x: 1, y: 1, gx: 3, gy: 4 }],
    crates: [],
  });
  // Gem is boxed on the top row by the wall underneath.
  const a = analyze(level);
  assert.equal(a.solvable, false);
  assert.equal(a.aha, 0);
});

test("both gems must rest on their own goals together", () => {
  // Each gem is supported by the one below it / the floor, and one eastward tilt
  // slides both onto their own goals at once. One gem arriving is not enough.
  const level = parseLevel({
    g: 2,
    rows: ["#######", "#.....#", "#.....#", "#######"],
    gems: [
      { x: 1, y: 1, gx: 5, gy: 1 },
      { x: 1, y: 2, gx: 5, gy: 2 },
    ],
    crates: [],
  });
  assert.deepEqual(validateLevel(level), []);
  const a = analyze(level);
  assert.equal(a.solvable, true);
  assert.equal(a.opt, 1);
  assert.equal(replay(level, "L").win, true);
  assert.equal(replay(level, "R").win, false);
  const mid = startLike(level, { x: 5, y: 1 }, { x: 1, y: 2 });
  assert.equal(mid, false);
});

function startLike(level, a, b) {
  return replay(
    {
      ...level,
      gems: [
        { ...level.gems[0], x: a.x, y: a.y },
        { ...level.gems[1], x: b.x, y: b.y },
      ],
    },
    "",
  ).win;
}

test("personas: a gentle shelf is solved more often than a deceptive pocket, thinker above rusher", () => {
  const easy = simulateLevel(tutorial(), 24, 7);
  const hard = simulateLevel(deception(), 24, 7);
  assert.ok(easy.personas.novice.success > 0.7, `novice easy ${easy.personas.novice.success}`);
  assert.ok(easy.blend > hard.blend, `easy ${easy.blend} should beat hard ${hard.blend}`);
  assert.ok(
    hard.personas.thinker.success > hard.personas.rusher.success,
    `thinker ${hard.personas.thinker.success} rusher ${hard.personas.rusher.success}`,
  );
  assert.ok(hard.personas.novice.timeSolved == null || hard.personas.novice.timeSolved > 0.2);
  // Reaction time is in the model: a solved trial cannot be instantaneous.
  const one = playTrial(tutorial(), PERSONAS.novice, mulberry32(3));
  if (one.ok) assert.ok(one.time > 0.4 && one.moves >= 2);
});
