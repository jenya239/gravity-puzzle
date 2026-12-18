/**
 * One command: node tools/pipeline.js
 *
 * 1. Pilot mirrors against plates and keep the arm that makes better puzzles.
 * 2. Evolve a pool for each band (random templates + mutation + ablation).
 * 3. Exact BFS metrics, then many trials of novice / rusher / thinker.
 * 4. Pick 50 levels on the flow curve.
 * 5. Re-solve every shipped level and write levels, REPORT.md, report.html.
 *
 * QUICK=1 shrinks the search for a smoke run. SEED and TRIALS override defaults.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32, parseLevel, replay, serializeLevel, validateLevel, asciiLevel } from "../js/physics.js";
import { analyze } from "../js/solver.js";
import { simulateLevel } from "../js/personas.js";
import { bandSpec, evolveBand } from "./generate.js";
import { annotate, selectCurve, shortlist } from "./select.js";
import { writeReports } from "./report.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const QUICK = process.env.QUICK === "1";
const SEED = Number(process.env.SEED || 20261218);
const TRIALS = QUICK ? 8 : Number(process.env.TRIALS || 40);

const ATTEMPTS = QUICK ? 500 : 9000;
const HILL = QUICK ? 1 : 2;
const MIN_SCORE = 18;
const WANT_SPICY = QUICK ? 3 : 18;
const WANT_GENTLE = QUICK ? 4 : 14;

function mix(seed, i) {
  return (Math.imul(seed ^ i, 0x9e3779b9) + 0x85ebca6b) >>> 0;
}

function emptyStats() {
  return { considered: 0, unique: 0, reasons: {}, examples: [] };
}

function mergeStats(a, b) {
  const reasons = { ...a.reasons };
  for (const [k, v] of Object.entries(b.reasons)) reasons[k] = (reasons[k] || 0) + v;
  return {
    considered: a.considered + b.considered,
    unique: a.unique + b.unique,
    reasons,
    examples: [...a.examples, ...b.examples].slice(0, 16),
  };
}

function spicyCount(pool) {
  return pool.filter((item) => item.spicy || item.ev?.analysis?.greedyWrong).length;
}

function runBand(id, seed, opts) {
  const spec = bandSpec(id);
  let pool = [];
  let stats = emptyStats();
  let ms = 0;
  const seen = new Set();
  const waves = QUICK ? 1 : 3;
  for (let wave = 0; wave < waves; wave++) {
    const haveSpicy = pool.filter((item) => item.spicy).length;
    const haveGentle = pool.length - haveSpicy;
    if (wave > 0 && haveSpicy >= opts.wantSpicy && haveGentle >= Math.min(8, opts.wantGentle)) break;
    const rng = mulberry32(mix(seed, wave + 1));
    const res = evolveBand(spec, rng, {
      attempts: opts.attempts,
      hill: opts.hill,
      wantSpicy: opts.wantSpicy,
      wantGentle: opts.wantGentle,
      progressEvery: QUICK ? 100 : 500,
      onProgress: (p) => {
        process.stdout.write(`\r  ${id} wave ${wave + 1}  ${p.attempt}/${p.attempts}  pool ${pool.length + p.pool}  unique ${p.unique}`);
      },
    });
    ms += res.ms;
    stats = mergeStats(stats, res.stats);
    for (const item of res.pool) {
      if (seen.has(item.uid)) continue;
      seen.add(item.uid);
      pool.push(item);
    }
    process.stdout.write("\n");
    console.log(
      `  ${id} wave ${wave + 1}: +${res.pool.length} kept (${res.spicy} spicy / ${res.gentle} gentle), ${res.stats.unique} unique, ${res.ms} ms`,
    );
  }
  pool.sort((a, b) => b.ev.score - a.ev.score);
  return { id, pool, stats, ms, spicy: spicyCount(pool) };
}

function pilotArm(id, seed) {
  const spec = bandSpec(id);
  const rng = mulberry32(mix(seed, id === "mirror" ? 11 : 13));
  const res = evolveBand(spec, rng, {
    attempts: QUICK ? 300 : 2400,
    hill: 1,
    wantSpicy: QUICK ? 2 : 5,
    wantGentle: QUICK ? 2 : 4,
    progressEvery: 400,
    onProgress: (p) => process.stdout.write(`\r  pilot ${id} ${p.attempt}/${p.attempts} pool ${p.pool}`),
  });
  process.stdout.write("\n");
  const list = shortlist(res.pool, QUICK ? 4 : 8);
  const rows = list.map((c, i) => {
    const sim = simulateLevel(c.level, QUICK ? 6 : 16, mix(seed, 100 + i + (id === "mirror" ? 400 : 800)));
    return annotate(c, sim);
  });
  const n = rows.length;
  const aha = n ? rows.reduce((s, r) => s + r.aha, 0) / n : 0;
  const blend = n ? rows.reduce((s, r) => s + r.blend, 0) / n : 0;
  const giveup = n
    ? rows.reduce((s, r) => s + (r.giveup.novice + r.giveup.rusher + r.giveup.thinker) / 3, 0) / n
    : 1;
  const inBand = n ? rows.filter((r) => r.blend >= 0.62 && r.blend <= 0.93).length / n : 0;
  const quality = aha * 0.5 + blend * 0.3 + (1 - giveup) * 0.1 + inBand * 0.1;
  console.log(
    `  pilot ${id}: n=${n} aha=${aha.toFixed(3)} success=${blend.toFixed(3)} giveup=${giveup.toFixed(3)} quality=${quality.toFixed(3)}`,
  );
  return { id, n, aha, blend, giveup, inBand, quality, ms: res.ms, unique: res.stats.unique, pooled: res.pool.length };
}

function simulatePool(items, seed) {
  return items.map((c, i) => {
    const sim = simulateLevel(c.level, TRIALS, mix(seed, 5000 + i * 17));
    const row = annotate(c, sim);
    row.band = c.level.mechanics[0];
    return row;
  });
}

function verify(levels) {
  const problems = [];
  for (const obj of levels) {
    const level = parseLevel(obj);
    const errors = validateLevel(level);
    if (errors.length) problems.push(`#${obj.id} invalid: ${errors.join(",")}`);
    const played = replay(level, obj.solution);
    if (!played.win) problems.push(`#${obj.id} solution does not win`);
    const a = analyze(level);
    if (!a.solvable || a.opt !== obj.solution.length) {
      problems.push(`#${obj.id} BFS opt ${a.opt} vs solution ${obj.solution.length}`);
    }
  }
  return problems;
}

function collectRejected(bandRuns, chosen) {
  const used = new Set(chosen.map((c) => c.uid));
  const out = [];
  const seenReason = new Map();
  const push = (ex) => {
    const n = seenReason.get(ex.reason) || 0;
    if (n >= 2 || out.length >= 10) return;
    seenReason.set(ex.reason, n + 1);
    out.push(ex);
  };
  for (const band of bandRuns) {
    for (const ex of band.stats.examples) push(ex);
    for (const c of band.simulated || []) {
      if (used.has(c.uid)) continue;
      if (c.blend < 0.55 && c.aha >= 0.2) {
        push({
          reason: "persona_hard",
          band: c.band,
          opt: c.opt,
          aha: c.aha,
          blend: c.blend,
          lookahead: c.lookahead,
          ascii: asciiLevel(c.level),
          note: `Thinker ${Math.round(c.success.thinker * 100)}%, rusher ${Math.round(c.success.rusher * 100)}%. Too many simulated players quit before the idea appears.`,
        });
      } else if (c.simple && c.opt <= 3 && c.greedyWrong === false && c.aha < 0.05) {
        push({
          reason: "greedy_trivial",
          band: c.band,
          opt: c.opt,
          aha: c.aha,
          blend: c.blend,
          ascii: asciiLevel(c.level),
          note: "The greedy tilt already solves it, and there is almost no dead-end structure.",
        });
      }
    }
  }
  return out;
}

function main() {
  const t0 = Date.now();
  console.log(`SOLA pipeline  seed=${SEED} trials=${TRIALS} quick=${QUICK}`);
  console.log("Pilot: mirror vs plate");
  const pilot = [pilotArm("mirror", SEED), pilotArm("plate", SEED)];
  pilot.sort((a, b) => b.quality - a.quality);
  const chosenMech = pilot[0].n > 0 ? pilot[0].id : "plate";
  const rejectedMech = pilot.find((p) => p.id !== chosenMech)?.id || "mirror";
  const mirror = pilot.find((p) => p.id === "mirror");
  const plate = pilot.find((p) => p.id === "plate");
  const why =
    chosenMech === "mirror"
      ? `Mirrors won the pilot on the same search budget: quality ${mirror.quality.toFixed(3)} against plates ${plate.quality.toFixed(3)}. In that sample the glass had the higher aha (${mirror.aha.toFixed(3)} vs ${plate.aha.toFixed(3)}) and players still finished the levels (${pct(mirror.blend)} first-try vs ${pct(plate.blend)}). A slash is a visible wrong idea — the greedy slide misses the socket, and a two-ply look finds the tilt that feeds the glass. Plates more often behaved like a hidden wall: either the crate was already the obvious move, or the personas quit. Crates, one-way arrows, and twin gems stayed, one band each. Sticky fusion was not shipped; gluing a piece down is hard to read and hard to undo, and these four rules already change the graph. Personas remember only a few positions and sometimes rewind; the game itself leaves undo unlimited so a dead end can be walked back.`
      : `Plates won the pilot on the same search budget: quality ${plate.quality.toFixed(3)} against mirrors ${mirror.quality.toFixed(3)} (aha ${plate.aha.toFixed(3)} vs ${mirror.aha.toFixed(3)}, first-try ${pct(plate.blend)} vs ${pct(mirror.blend)}). Parking a crate on the plate is a readable wrong first idea — the gem slides into a shut door — while mirrors in this sample bent the fall into slides the personas could not picture. Crates, one-way arrows, and twin gems stayed, one band each. Sticky fusion was not shipped; gluing a piece down is hard to read and hard to undo. Personas remember only a few positions and sometimes rewind; the game itself leaves undo unlimited so a dead end can be walked back.`;

  const bandIds = ["base", "crate", "oneway", chosenMech, "twin"];
  console.log(`Bands: ${bandIds.join(" → ")}`);
  const bandRuns = [];
  for (let i = 0; i < bandIds.length; i++) {
    const id = bandIds[i];
    console.log(`Evolving ${id}`);
    const run = runBand(id, mix(SEED, 50 + i * 20), {
      attempts: ATTEMPTS,
      hill: HILL,
      minScore: MIN_SCORE,
      wantSpicy: WANT_SPICY,
      wantGentle: WANT_GENTLE,
    });
    const listed = run.pool;
    console.log(`  simulating ${listed.length} ${id} candidates × ${TRIALS} trials`);
    const tSim = Date.now();
    run.simulated = simulatePool(listed, mix(SEED, 900 + i * 33));
    // The mechanic tag on twin/plate levels is the band id, but base levels use "base".
    for (const row of run.simulated) row.band = id;
    console.log(`  sim ${Date.now() - tSim} ms, mean success ${mean(run.simulated.map((r) => r.blend)).toFixed(3)}`);
    bandRuns.push(run);
  }

  const pools = {};
  for (const run of bandRuns) {
    pools[run.id] = run.simulated;
    const spicy = run.simulated.filter((r) => r.greedyWrong);
    console.log(
      `  ${run.id} simulated ${run.simulated.length}, spicy ${spicy.length}, spicy blends ${spicy.map((r) => r.blend.toFixed(2)).sort().join(" ")}`,
    );
  }
  const selected = selectCurve(pools, bandIds);
  if (!selected.chosen) {
    console.error("Selection failed. Pool sizes:");
    for (const run of bandRuns) {
      console.error(`  ${run.id}: pool ${run.pool.length}, simulated ${run.simulated.length}`);
      const blends = run.simulated.map((r) => r.blend.toFixed(2)).join(" ");
      console.error(`    blends ${blends}`);
    }
    process.exit(1);
  }
  console.log(`Selected 50 at relaxation step ${selected.relaxStep}`);
  const std = selected.chosen.filter((c) => c.role === "standard");
  const gw = std.filter((c) => c.greedyWrong).length;
  console.log(`  standard ${std.length}, greedy-wrong ${gw}, min blend ${Math.min(...std.map((c) => c.blend)).toFixed(3)}`);

  const levels = selected.chosen.map((c, i) =>
    serializeLevel(c.level, {
      id: i + 1,
      solution: c.solution,
      opt: c.opt,
      aha: c.aha,
      difficulty: c.difficulty,
      lookahead: c.lookahead,
      states: c.states,
      deadEnds: c.deadEnds,
      tempting: c.tempting,
      role: c.role,
      target: c.target,
      blend: c.blend,
      success: c.success,
      giveup: c.giveup,
      moves: c.moves,
      time: c.time,
      band: c.band,
      greedyWrong: c.greedyWrong,
      retreat: c.retreat,
    }),
  );

  console.log("Verifying every shipped level with the solver...");
  const problems = verify(levels);
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log("All 50 solved at the stored optimum.");

  const bands = bandRuns.map((run) => ({
    band: run.id,
    unique: run.stats.unique,
    pooled: run.pool.length,
    simulated: run.simulated.length,
    kept: levels.filter((l) => l.band === run.id).length,
    ms: run.ms,
    reasons: run.stats.reasons,
  }));

  const rejected = collectRejected(bandRuns, selected.chosen);
  const data = {
    seed: SEED,
    trials: TRIALS,
    ms: Date.now() - t0,
    mechanic: { chosen: chosenMech, rejected: rejectedMech, why },
    pilot,
    bands,
    levels,
    rejected,
    relaxStep: selected.relaxStep,
  };

  fs.mkdirSync(path.join(root, "levels"), { recursive: true });
  fs.writeFileSync(path.join(root, "levels", "levels.json"), JSON.stringify(levels, null, 2));
  writeReports(root, data);
  console.log(`Wrote ${levels.length} levels, REPORT.md, report.html in ${Math.round(data.ms / 1000)}s`);
  console.log(
    `mean success ${mean(levels.map((l) => l.blend)).toFixed(3)}  mean aha ${mean(levels.map((l) => l.aha)).toFixed(3)}  first10 min ${Math.min(...levels.slice(0, 10).map((l) => l.blend)).toFixed(3)}`,
  );
}

function mean(xs) {
  return xs.reduce((s, n) => s + n, 0) / xs.length;
}

function pct(n) {
  return `${Math.round(n * 100)}%`;
}

main();
