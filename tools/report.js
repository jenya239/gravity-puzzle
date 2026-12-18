/**
 * Writes REPORT.md and report.html from one pipeline run.
 * Charts are static SVG so the page works with JavaScript disabled.
 */

import fs from "node:fs";
import path from "node:path";

const INK = "#140c0c";
const BONE = "#e6d7c3";
const WAX = "#c23b45";
const AMBER = "#ffb703";
const MALA = "#3dbea5";
const GARNET = "#e7a0ab";
const LEAD = "#8d97a3";

function avg(xs) {
  if (!xs.length) return 0;
  return xs.reduce((s, n) => s + n, 0) / xs.length;
}

function pct(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return `${Math.round(n * 1000) / 10}%`;
}

function num(n, d = 2) {
  if (n == null || Number.isNaN(n)) return "—";
  return Number(n).toFixed(d);
}

function lineChart(title, series, { min = 0, max = 1, guides = [], marks = [] } = {}) {
  const w = 820;
  const h = 320;
  const pad = { l: 52, r: 18, t: 36, b: 42 };
  const n = series[0].values.length;
  const X = (i) => pad.l + (n === 1 ? 0 : (i / (n - 1)) * (w - pad.l - pad.r));
  const Y = (v) => pad.t + (1 - (v - min) / (max - min || 1)) * (h - pad.t - pad.b);
  const hlines = [];
  for (let g = 0; g <= 4; g++) {
    const v = min + ((max - min) * g) / 4;
    const y = Y(v);
    hlines.push(
      `<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${w - pad.r}" y2="${y.toFixed(1)}" stroke="${BONE}" stroke-opacity="0.18"/>`,
      `<text x="${pad.l - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${LEAD}" font-size="11">${v.toFixed(2)}</text>`,
    );
  }
  for (const guide of guides) {
    const y = Y(guide);
    hlines.push(
      `<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${w - pad.r}" y2="${y.toFixed(1)}" stroke="${AMBER}" stroke-opacity="0.45" stroke-dasharray="4 4"/>`,
    );
  }
  const vlines = [];
  for (let i = 0; i < n; i += 5) {
    vlines.push(
      `<line x1="${X(i).toFixed(1)}" y1="${pad.t}" x2="${X(i).toFixed(1)}" y2="${h - pad.b}" stroke="${BONE}" stroke-opacity="0.08"/>`,
      `<text x="${X(i).toFixed(1)}" y="${h - 18}" text-anchor="middle" fill="${LEAD}" font-size="11">${i + 1}</text>`,
    );
  }
  const markDots = marks
    .map((i) => `<circle cx="${X(i).toFixed(1)}" cy="${h - pad.b}" r="3.5" fill="${AMBER}"/>`)
    .join("");
  const paths = series
    .map((s) => {
      const d = s.values
        .map((v, i) => `${i === 0 ? "M" : "L"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`)
        .join(" ");
      const dash = s.dash ? ` stroke-dasharray="${s.dash}"` : "";
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2.2}"${dash}/>`;
    })
    .join("");
  const legend = series
    .map((s, i) => {
      const x = pad.l + i * 150;
      return `<rect x="${x}" y="12" width="14" height="4" fill="${s.color}"/><text x="${x + 20}" y="17" fill="${BONE}" font-size="12">${s.name}</text>`;
    })
    .join("");
  return `<figure class="chart">
    <figcaption>${title}</figcaption>
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${title}">
      <rect width="${w}" height="${h}" fill="#1c1212"/>
      ${hlines.join("")}
      ${vlines.join("")}
      ${paths}
      ${markDots}
      ${legend}
    </svg>
  </figure>`;
}

function barChart(title, rows) {
  const w = 820;
  const h = 300;
  const pad = { l: 52, r: 16, t: 36, b: 48 };
  const max = Math.max(1, ...rows.flatMap((r) => [r.unique, r.pooled, r.kept]));
  const groupW = (w - pad.l - pad.r) / rows.length;
  const barW = Math.min(28, groupW / 4);
  const Y = (v) => pad.t + (1 - v / max) * (h - pad.t - pad.b);
  const base = h - pad.b;
  let bars = "";
  rows.forEach((r, i) => {
    const x0 = pad.l + i * groupW + groupW / 2;
    const trio = [
      [r.unique, LEAD, -barW - 4],
      [r.pooled, AMBER, -barW / 2 + 2],
      [r.kept, MALA, barW / 2 + 6],
    ];
    for (const [v, color, dx] of trio) {
      const y = Y(v);
      bars += `<rect x="${(x0 + dx).toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${Math.max(0, base - y).toFixed(1)}" fill="${color}" rx="2"/>`;
      bars += `<text x="${(x0 + dx + barW / 2).toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="${BONE}" font-size="11">${v}</text>`;
    }
    bars += `<text x="${x0.toFixed(1)}" y="${h - 20}" text-anchor="middle" fill="${BONE}" font-size="13">${r.band}</text>`;
  });
  return `<figure class="chart">
    <figcaption>${title}</figcaption>
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${title}">
      <rect width="${w}" height="${h}" fill="#1c1212"/>
      ${bars}
      <g font-size="12" fill="${BONE}">
        <rect x="52" y="14" width="12" height="8" fill="${LEAD}"/><text x="70" y="22">unique evaluated</text>
        <rect x="210" y="14" width="12" height="8" fill="${AMBER}"/><text x="228" y="22">structurally kept</text>
        <rect x="370" y="14" width="12" height="8" fill="${MALA}"/><text x="388" y="22">shipped</text>
      </g>
    </svg>
  </figure>`;
}

function rejectCard(ex) {
  const bits = [
    ex.opt != null ? `opt ${ex.opt}` : null,
    ex.aha ? `aha ${num(ex.aha)}` : null,
    ex.blend != null ? `success ${pct(ex.blend)}` : null,
    ex.lookahead != null ? `lookahead ${ex.lookahead}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return `<article class="reject">
    <header><strong>${ex.reason}</strong> <span>${ex.band || ""} ${bits}</span></header>
    <pre>${escapeHtml(ex.ascii || "")}</pre>
    ${ex.note ? `<p>${escapeHtml(ex.note)}</p>` : ""}
  </article>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
}

export function writeReports(root, data) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, "REPORT.md"), markdown(data));
  fs.writeFileSync(path.join(root, "report.html"), html(data));
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.writeFileSync(path.join(root, "data", "summary.json"), JSON.stringify(summary(data), null, 2));
}

function summary(data) {
  const levels = data.levels;
  const blends = levels.map((l) => l.blend);
  const inBand = levels.filter((l, i) => {
    if (i < 10) return false;
    const role = l.role;
    if (role === "teaching" || role === "breather") return false;
    return l.blend >= 0.7 && l.blend <= 0.85;
  }).length;
  const standard = levels.filter((l) => l.role === "standard").length;
  return {
    seed: data.seed,
    trials: data.trials,
    ms: data.ms,
    mechanic: data.mechanic,
    pilot: data.pilot,
    levels: levels.length,
    meanBlend: avg(blends),
    meanAha: avg(levels.map((l) => l.aha)),
    meanOpt: avg(levels.map((l) => l.opt)),
    meanDifficulty: avg(levels.map((l) => l.difficulty)),
    first10min: Math.min(...levels.slice(0, 10).map((l) => l.blend)),
    persona: {
      novice: avg(levels.map((l) => l.success.novice)),
      rusher: avg(levels.map((l) => l.success.rusher)),
      thinker: avg(levels.map((l) => l.success.thinker)),
    },
    standardInBand: inBand,
    standardCount: standard,
    bands: data.bands,
    relaxStep: data.relaxStep,
  };
}

function markdown(data) {
  const s = summary(data);
  const lines = [];
  lines.push(`# SOLA pipeline report`);
  lines.push("");
  lines.push(`Seed \`${s.seed}\`. Screening and published rates use **${s.trials} independent trials per persona per level**. Wall time ${Math.round(s.ms / 1000)}s.`);
  lines.push("");
  lines.push(`## What was shipped`);
  lines.push("");
  lines.push(`- 50 levels, all replayed and confirmed optimal by BFS.`);
  lines.push(`- Mean first-try success (unweighted novice / rusher / thinker): **${pct(s.meanBlend)}**.`);
  lines.push(`- Per persona: novice ${pct(s.persona.novice)}, rusher ${pct(s.persona.rusher)}, thinker ${pct(s.persona.thinker)}.`);
  lines.push(`- Mean optimal length **${num(s.meanOpt)}** tilts. Mean aha **${num(s.meanAha)}**. Mean difficulty **${num(s.meanDifficulty)}**.`);
  lines.push(`- Softest of the first 10: **${pct(s.first10min)}** first-try.`);
  lines.push(`- Standard slots inside 70–85%: **${s.standardInBand} / ${s.standardCount}** (teaching levels and breathers are intentionally easier).`);
  lines.push(`- Fourth mechanic chosen by the pilot: **${s.mechanic.chosen}** over ${s.mechanic.rejected}.`);
  lines.push(`- Selector relaxation step: ${s.relaxStep} (0 is the strict curve).`);
  lines.push("");
  lines.push(`## Mechanic pilot`);
  lines.push("");
  lines.push(`Mirrors bend a gem's fall. Plates open a door while any piece stands on them. Both were generated with the same budget and playtested. Quality = 0.5·aha + 0.3·success + 0.1·(1−give-up) + 0.1·fraction of samples already inside 62–93% success.`);
  lines.push("");
  lines.push(`| arm | n | mean aha | mean success | mean give-up | share in band | quality |`);
  lines.push(`| --- | ---: | ---: | ---: | ---: | ---: | ---: |`);
  for (const arm of data.pilot) {
    lines.push(`| ${arm.id} | ${arm.n} | ${num(arm.aha)} | ${pct(arm.blend)} | ${pct(arm.giveup)} | ${pct(arm.inBand)} | ${num(arm.quality)} |`);
  }
  lines.push("");
  lines.push(data.mechanic.why);
  lines.push("");
  lines.push(`Limited rewind is part of the persona, not a tile. Each simulated player can undo only the last 2–4 positions they still remember, and only with some probability. The client leaves undo unlimited, so a person can walk into a dead end and come back; the published give-up rate already counts players who have forgotten the way.`);
  lines.push("");
  lines.push(`## Bands`);
  lines.push("");
  lines.push(`| band | unique evaluated | structurally kept | simulated | shipped |`);
  lines.push(`| --- | ---: | ---: | ---: | ---: |`);
  for (const b of data.bands) {
    lines.push(`| ${b.band} | ${b.unique} | ${b.pooled} | ${b.simulated} | ${b.kept} |`);
  }
  lines.push("");
  lines.push(`## Curve`);
  lines.push("");
  lines.push(`| # | role | band | opt | aha | diff | target | success | novice | rusher | thinker | give-up N/R/T |`);
  lines.push(`| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |`);
  for (const l of data.levels) {
    lines.push(
      `| ${l.id} | ${l.role} | ${l.band} | ${l.opt} | ${num(l.aha)} | ${num(l.difficulty)} | ${pct(l.target)} | ${pct(l.blend)} | ${pct(l.success.novice)} | ${pct(l.success.rusher)} | ${pct(l.success.thinker)} | ${pct(l.giveup.novice)}/${pct(l.giveup.rusher)}/${pct(l.giveup.thinker)} |`,
    );
  }
  lines.push("");
  lines.push(`## Rejected examples`);
  lines.push("");
  lines.push(`These did not ship. The map legend is \`#\` wall, \`A\`/\`B\` gems, \`x\`/\`y\` their goals, \`C\` crate, \`^>v<\` one-way, \`/\` and \`b\` mirrors, \`o\` plate, \`d\` door.`);
  lines.push("");
  for (const ex of data.rejected) {
    lines.push(`### ${ex.reason} (${ex.band || "band"})`);
    lines.push("");
    if (ex.note) lines.push(ex.note);
    lines.push("");
    lines.push("```");
    lines.push(ex.ascii || "");
    lines.push("```");
    lines.push("");
  }
  lines.push(`## Metrics`);
  lines.push("");
  lines.push(`- **Optimal length** and **dead ends** come from BFS on the tilt graph, then a backward BFS from winning states. A reachable state that cannot force a win is a dead end.`);
  lines.push(`- **Aha** is high when the solution is short but the greedy tilt (the one that reduces Manhattan distance to the goals) is not optimal, higher still if every optimal first tilt walks away from the goal and nearby dead ends look closer than the start. A length bell peaks around 6 tilts so one-move accidents and long slogs both score low.`);
  lines.push(`- **Difficulty** mixes that structure (length, lookahead, dead-end fraction) with one minus simulated success.`);
  lines.push(`- **Lookahead** is the smallest noiseless beam depth (working memory 3–4) that prefers an optimal first tilt. Depth 5 means even a 4-ply search wants the wrong tilt: the level is rejected as brute-force.`);
  lines.push(`- **Novelty**: a candidate is dropped when its solution string is too close to one already chosen (Levenshtein similarity above the relaxation cap, or the same gem path).`);
  lines.push("");
  lines.push(`## Personas`);
  lines.push("");
  lines.push(`| | novice | rusher | thinker |`);
  lines.push(`| --- | --- | --- | --- |`);
  lines.push(`| working memory (beam width) | 3 | 3 | 4 |`);
  lines.push(`| lookahead | 2 | 1 | 4 |`);
  lines.push(`| node budget | 28 | 8 | 140 |`);
  lines.push(`| greedy bias | 0.22 | 0.62 | 0.05 |`);
  lines.push(`| misclick | 0.07 | 0.12 | 0.03 |`);
  lines.push(`| base reaction | 250 ms | 180 ms | 250 ms |`);
  lines.push(`| extra per ply | 90 ms | 40 ms | 110 ms |`);
  lines.push(`| undo memory | 3 | 2 | 4 |`);
  lines.push("");
  lines.push(`Motor time uses Fitts' law, MT = 0.16 + 0.13·log2(2D/W), with D = 168 px between the rotate buttons and W = 76 px. Repeating the same button is 0.20 s. Gaussian noise scales both think time and the tap.`);
  lines.push("");
  return lines.join("\n");
}

function html(data) {
  const s = summary(data);
  const teachMarks = data.levels.map((l, i) => (l.role === "teaching" || l.role === "breather" ? i : -1)).filter((i) => i >= 0);
  const success = lineChart(
    "First-try success",
    [
      { name: "novice", color: BONE, values: data.levels.map((l) => l.success.novice) },
      { name: "rusher", color: WAX, values: data.levels.map((l) => l.success.rusher) },
      { name: "thinker", color: MALA, values: data.levels.map((l) => l.success.thinker) },
      { name: "mean", color: AMBER, values: data.levels.map((l) => l.blend), width: 2.6 },
      { name: "target", color: GARNET, values: data.levels.map((l) => l.target), dash: "5 4" },
    ],
    { min: 0, max: 1, guides: [0.7, 0.85], marks: teachMarks },
  );
  const aha = lineChart("Aha score", [{ name: "aha", color: AMBER, values: data.levels.map((l) => l.aha) }], {
    min: 0,
    max: Math.max(0.6, ...data.levels.map((l) => l.aha)),
    marks: teachMarks,
  });
  const diff = lineChart(
    "Difficulty",
    [{ name: "difficulty", color: WAX, values: data.levels.map((l) => l.difficulty) }],
    { min: 0, max: 1, marks: teachMarks },
  );
  const bars = barChart("Candidates generated versus kept", data.bands);
  const rows = data.levels
    .map(
      (l) => `<tr>
        <td>${l.id}</td><td>${l.role}</td><td>${l.band}</td><td>${l.opt}</td>
        <td>${num(l.aha)}</td><td>${num(l.difficulty)}</td><td>${pct(l.target)}</td><td>${pct(l.blend)}</td>
        <td>${pct(l.success.novice)}</td><td>${pct(l.success.rusher)}</td><td>${pct(l.success.thinker)}</td>
      </tr>`,
    )
    .join("");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SOLA — pipeline report</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: ${INK}; color: ${BONE};
    font: 16px/1.5 Palatino, "Iowan Old Style", Georgia, serif;
  }
  main { max-width: 920px; margin: 0 auto; padding: 32px 18px 80px; }
  .scroll { overflow-x: auto; max-width: 100%; }
  h1 { font-weight: 500; letter-spacing: 0.18em; font-size: 28px; margin-bottom: 0; }
  h1 span { color: ${AMBER}; }
  h2 { font-weight: 500; letter-spacing: 0.08em; font-size: 18px; margin-top: 36px; }
  p, li { color: #f0e4d4; }
  .muted { color: ${LEAD}; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin: 18px 0; }
  .card { background: #1c1212; border: 1px solid rgba(230,215,195,0.16); padding: 12px 14px; border-radius: 12px; }
  .card b { display: block; font-size: 22px; color: ${AMBER}; font-weight: 500; }
  .card span { color: ${LEAD}; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; }
  figure.chart { margin: 16px 0 8px; }
  figcaption { margin-bottom: 6px; letter-spacing: 0.08em; text-transform: uppercase; font-size: 12px; color: ${LEAD}; }
  svg { width: 100%; height: auto; border-radius: 12px; }
  table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; font-size: 13px; }
  th, td { text-align: right; padding: 4px 6px; border-bottom: 1px solid rgba(230,215,195,0.1); }
  th:nth-child(2), td:nth-child(2), th:nth-child(3), td:nth-child(3), th:first-child, td:first-child { text-align: left; }
  .rejects { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
  .reject { background: #1c1212; border-radius: 12px; padding: 10px 12px; border: 1px solid rgba(230,215,195,0.14); }
  .reject header { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
  .reject strong { color: ${AMBER}; font-weight: 500; }
  .reject span, .reject p { color: ${LEAD}; font-size: 12px; }
  pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.15; color: ${BONE}; margin: 8px 0 0; }
  a { color: ${AMBER}; }
</style>
</head>
<body>
<main>
  <p class="muted"><a href="index.html">SOLA</a> · autonomous levels</p>
  <h1>SOL<span>A</span> REPORT</h1>
  <p>Seed ${s.seed}. ${s.trials} trials per persona. ${Math.round(s.ms / 1000)}s of search, playtests, and selection. Amber ticks on the axis mark teaching levels and breathers.</p>
  <section class="cards">
    <div class="card"><span>levels</span><b>${s.levels}</b></div>
    <div class="card"><span>mean success</span><b>${pct(s.meanBlend)}</b></div>
    <div class="card"><span>mean aha</span><b>${num(s.meanAha)}</b></div>
    <div class="card"><span>mean opt</span><b>${num(s.meanOpt, 1)}</b></div>
    <div class="card"><span>first 10 ≥</span><b>${pct(s.first10min)}</b></div>
    <div class="card"><span>mechanic</span><b>${s.mechanic.chosen}</b></div>
  </section>
  <h2>Persona success</h2>
  ${success}
  <h2>Aha</h2>
  ${aha}
  <h2>Difficulty curve</h2>
  ${diff}
  <h2>Generated versus kept</h2>
  ${bars}
  <h2>Why this mechanic set</h2>
  <p>${escapeHtml(data.mechanic.why)}</p>
  <div class="scroll"><table>
    <thead><tr><th>arm</th><th>n</th><th>aha</th><th>success</th><th>give-up</th><th>in band</th><th>quality</th></tr></thead>
    <tbody>
      ${data.pilot
        .map(
          (arm) =>
            `<tr><td>${arm.id}</td><td>${arm.n}</td><td>${num(arm.aha)}</td><td>${pct(arm.blend)}</td><td>${pct(arm.giveup)}</td><td>${pct(arm.inBand)}</td><td>${num(arm.quality)}</td></tr>`,
        )
        .join("")}
    </tbody>
  </table></div>
  <h2>Rejected</h2>
  <div class="rejects">
    ${data.rejected.map(rejectCard).join("")}
  </div>
  <h2>All 50</h2>
  <div class="scroll"><table>
    <thead><tr><th>#</th><th>role</th><th>band</th><th>opt</th><th>aha</th><th>diff</th><th>target</th><th>success</th><th>novice</th><th>rusher</th><th>thinker</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>
</main>
</body>
</html>`;
}
