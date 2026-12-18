import assert from "node:assert/strict";
import test from "node:test";
import levels from "../levels/levels.json" with { type: "json" };
import { parseLevel, replay, validateLevel } from "../js/physics.js";
import { analyze } from "../js/solver.js";

test("every shipped level is stable, solvable, and optimal", () => {
  assert.equal(levels.length, 50);
  for (const obj of levels) {
    const level = parseLevel(obj);
    assert.deepEqual(validateLevel(level), [], `#${obj.id} ${validateLevel(level).join(",")}`);
    const played = replay(level, obj.solution);
    assert.equal(played.win, true, `#${obj.id} solution does not win`);
    const found = analyze(level);
    assert.equal(found.solvable, true, `#${obj.id} unsolvable`);
    assert.equal(found.opt, obj.solution.length, `#${obj.id} opt`);
    assert.equal(found.solution, obj.solution, `#${obj.id} stored path is not a shortest path`);
  }
});

test("the first ten are gentle and mechanics arrive on teaching levels", () => {
  for (const level of levels.slice(0, 10)) {
    assert.ok(level.blend >= 0.8, `#${level.id} blend ${level.blend}`);
    assert.ok(level.opt <= 4, `#${level.id} opt ${level.opt}`);
    assert.equal(level.band, "base");
  }
  assert.equal(levels[0].role, "teaching");
  assert.equal(levels[0].solution.includes("L") && levels[0].solution.includes("R"), true);
  const taught = [
    [11, "crate"],
    [21, "oneway"],
    [31, "mirror"],
    [41, "twin"],
  ];
  for (const [id, band] of taught) {
    const level = levels[id - 1];
    assert.equal(level.role, "teaching");
    assert.equal(level.band, band);
    assert.ok(level.success.novice >= 0.85, `#${id} novice ${level.success.novice}`);
  }
  assert.equal(levels[10].crates.length, 1);
  assert.equal(levels[40].gems.length, 2);
  assert.equal(levels[40].crates.length, 0);
});

test("standard levels are short deceptive puzzles, not brute force", () => {
  const standard = levels.filter((level) => level.role === "standard");
  assert.ok(standard.length >= 24);
  const deceptive = standard.filter((level) => level.greedyWrong);
  assert.equal(deceptive.length, standard.length);
  for (const level of standard) {
    assert.ok(level.lookahead <= 2, `#${level.id} lookahead ${level.lookahead}`);
    assert.ok(level.blend >= 0.64, `#${level.id} blend ${level.blend}`);
    assert.ok(level.success.thinker >= 0.9, `#${level.id} thinker ${level.success.thinker}`);
    assert.ok(level.opt >= 3 && level.opt <= 8);
  }
  const mean = standard.reduce((sum, level) => sum + level.blend, 0) / standard.length;
  assert.ok(mean >= 0.7, `standard mean ${mean}`);
});
