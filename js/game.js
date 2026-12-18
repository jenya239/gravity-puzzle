/**
 * SOLA. One gesture: turn the world a quarter-turn.
 * Gravity stays at the bottom of the screen; the reliquary turns inside the ring.
 */

import { applyMove, isWin, logicalDelta, parseLevel, startPositions, PLATE } from "./physics.js";
import { shortestPath } from "./solver.js";
import { createAudio } from "./audio.js";
import { createRenderer } from "./draw.js";

const KEY = "sola-progress-v1";
const SPIN_MS = 280;
const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const $ = (id) => document.getElementById(id);
const audio = createAudio();
const canvas = $("board");
const renderer = createRenderer(canvas);

const ui = {
  hud: $("hud"),
  dock: $("dock"),
  title: $("title"),
  select: $("select"),
  grid: $("grid"),
  cleared: $("cleared"),
  moves: $("cleared-moves"),
  levelNum: $("level-num"),
  meter: $("meter-fill"),
  mute: $("btn-mute"),
  undo: $("btn-undo"),
  hint: $("btn-hint"),
  left: $("tilt-left"),
  right: $("tilt-right"),
};

let catalog = [];
let progress = loadProgress();
let mode = "title";
let entry = null;
let level = null;
let g = 2;
let xs = [];
let ys = [];
let spin = 0;
let history = [];
let moves = 0;
let won = false;
let anim = null;
let queue = null;
let particles = [];
let squash = [];
let shake = 0;
let winT = 0;
let doorOpen = 0;
let hintAction = null;
let hintUntil = 0;
let undoPulse = 0;
let levelStarted = 0;
let lastInput = 0;
let idleHand = null;

audio.setMuted(progress.mute);
ui.mute.classList.toggle("is-muted", progress.mute);

function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!raw || typeof raw !== "object") throw new Error("empty");
    return {
      unlocked: Math.min(50, Math.max(1, raw.unlocked | 0 || 1)),
      current: Math.min(50, Math.max(1, raw.current | 0 || 1)),
      clears: raw.clears && typeof raw.clears === "object" ? raw.clears : {},
      mute: !!raw.mute,
    };
  } catch {
    return { unlocked: 1, current: 1, clears: {}, mute: false };
  }
}

function saveProgress() {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    /* private mode */
  }
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function nearestAngle(current, target) {
  let t = target;
  while (t - current > Math.PI) t -= Math.PI * 2;
  while (current - t > Math.PI) t += Math.PI * 2;
  return t;
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
}

function easeIn(t) {
  return t * t;
}

function showPlay(on) {
  mode = on ? "play" : "title";
  ui.hud.hidden = !on;
  ui.dock.hidden = !on;
  ui.title.hidden = on;
  if (!on) ui.cleared.hidden = true;
}

function startLevel(id) {
  const found = catalog.find((item) => item.raw.id === id) || catalog[0];
  entry = found;
  level = found.level;
  const start = startPositions(level);
  g = start.g;
  xs = start.xs.slice();
  ys = start.ys.slice();
  spin = nearestAngle(spin, logicalDelta(g));
  history = [];
  moves = 0;
  won = false;
  anim = null;
  queue = null;
  particles = [];
  squash = xs.map(() => 0);
  shake = 0;
  winT = 0;
  doorOpen = plateDown(xs, ys) ? 1 : 0;
  hintAction = null;
  hintUntil = 0;
  undoPulse = 0;
  idleHand = null;
  levelStarted = performance.now();
  lastInput = levelStarted;
  progress.current = level.rawId;
  saveProgress();
  ui.levelNum.textContent = pad(found.raw.id);
  ui.cleared.hidden = true;
  ui.left.disabled = false;
  ui.right.disabled = false;
  clearHintClass();
  showPlay(true);
  ui.select.hidden = true;
  const cleared = Object.keys(progress.clears).length;
  ui.meter.style.width = `${(cleared / catalog.length) * 100}%`;
}

function plateDown(pxs, pys) {
  if (!level) return false;
  for (let i = 0; i < pxs.length; i++) {
    const x = Math.round(pxs[i]);
    const y = Math.round(pys[i]);
    if (x < 0 || y < 0 || x >= level.w || y >= level.h) continue;
    if (level.cells[y * level.w + x] === PLATE) return true;
  }
  return false;
}

function pose(now) {
  if (!anim) return { spin, xs, ys, done: false, seg: null };
  const spinDur = REDUCED ? 1 : SPIN_MS;
  const elapsed = now - anim.t0;
  if (elapsed < spinDur) {
    const t = easeInOut(elapsed / spinDur);
    return {
      spin: anim.spin0 + (anim.spin1 - anim.spin0) * t,
      xs: anim.frames[0].xs,
      ys: anim.frames[0].ys,
      done: false,
      seg: null,
    };
  }
  const segs = Math.max(0, anim.frames.length - 1);
  if (segs === 0) {
    return { spin: anim.spin1, xs: anim.result.xs, ys: anim.result.ys, done: true, seg: null };
  }
  const segMs = REDUCED ? 1 : anim.fallMs;
  const fallT = elapsed - spinDur;
  if (fallT >= segs * segMs) {
    return { spin: anim.spin1, xs: anim.result.xs, ys: anim.result.ys, done: true, seg: segs };
  }
  const f = fallT / segMs;
  const i = Math.min(segs - 1, Math.floor(f));
  const u = easeIn(Math.min(1, f - i));
  const a = anim.frames[i];
  const b = anim.frames[i + 1];
  return {
    spin: anim.spin1,
    xs: a.xs.map((x, k) => x + (b.xs[k] - x) * u),
    ys: a.ys.map((y, k) => y + (b.ys[k] - y) * u),
    done: false,
    seg: i,
  };
}

function beginMove(action) {
  if (mode !== "play" || won || !level) return;
  if (anim) {
    queue = action;
    return;
  }
  audio.unlock();
  audio.tilt(action);
  lastInput = performance.now();
  idleHand = null;
  history.push({ g, xs: xs.slice(), ys: ys.slice(), spin });
  const result = applyMove(level, g, xs, ys, action, { record: true });
  const frames = result.frames && result.frames.length
    ? result.frames
    : [{ xs: xs.slice(), ys: ys.slice() }];
  anim = {
    t0: performance.now(),
    spin0: spin,
    spin1: spin + (action === "L" ? -Math.PI / 2 : Math.PI / 2),
    frames,
    result,
    fallMs: Math.max(52, 90 - frames.length * 4),
    lastLanded: -1,
  };
  moves += 1;
  hintAction = null;
  clearHintClass();
}

function landSegment(index) {
  if (!anim || index < 0 || index >= anim.frames.length - 1) return;
  const a = anim.frames[index];
  const b = anim.frames[index + 1];
  const poseSpin = anim.spin1;
  let any = false;
  let far = false;
  for (let i = 0; i < a.xs.length; i++) {
    if (a.xs[i] === b.xs[i] && a.ys[i] === b.ys[i]) continue;
    any = true;
    const dist = Math.abs(a.xs[i] - b.xs[i]) + Math.abs(a.ys[i] - b.ys[i]);
    if (dist > 0) {
      squash[i] = 1;
      const [sx, sy] = renderer.project(poseSpin, b.xs[i], b.ys[i]);
      burst(sx, sy, i < level.gems.length ? (i === 0 ? "#ffb703" : "#3dbea5") : "#d4b072", 5, 90);
    }
    if (index > 0) far = true;
  }
  if (!any) return;
  const last = index === anim.frames.length - 2;
  if (last) audio.land(far);
  else audio.tick();
  if (far && last) shake = 1;
}

function finishAnim(now) {
  const result = anim.result;
  const last = anim.frames.length - 2;
  if (last >= 0 && anim.lastLanded < last) landSegment(last);
  g = result.g;
  xs = result.xs.slice();
  ys = result.ys.slice();
  spin = anim.spin1;
  anim = null;
  if (isWin(level, xs, ys)) {
    onWin(now);
    return;
  }
  if (queue) {
    const next = queue;
    queue = null;
    beginMove(next);
  }
}

function onWin(now) {
  won = true;
  winT = 0.001;
  queue = null;
  ui.left.disabled = true;
  ui.right.disabled = true;
  audio.chime();
  audio.win();
  for (let i = 0; i < level.gems.length; i++) {
    const [sx, sy] = renderer.project(spin, xs[i], ys[i]);
    burst(sx, sy, i === 0 ? "#ffb703" : "#3dbea5", 18, 160);
    burst(sx, sy, "#e6d7c3", 8, 80);
  }
  const id = entry.raw.id;
  const prev = progress.clears[id];
  const best = prev && prev.best < moves ? prev.best : moves;
  progress.clears[id] = { moves, best };
  progress.unlocked = Math.max(progress.unlocked, Math.min(catalog.length, id + 1));
  progress.current = id < catalog.length ? id + 1 : id;
  saveProgress();
  ui.meter.style.width = `${(Object.keys(progress.clears).length / catalog.length) * 100}%`;
  ui.moves.textContent = String(moves);
  ui.cleared.hidden = false;
  levelStarted = now;
}

function undo() {
  if (mode !== "play" || !history.length) {
    if (mode === "play" && !history.length) audio.nope();
    return;
  }
  const prev = history.pop();
  anim = null;
  queue = null;
  g = prev.g;
  xs = prev.xs.slice();
  ys = prev.ys.slice();
  spin = nearestAngle(spin, prev.spin);
  moves = Math.max(0, moves - 1);
  won = false;
  winT = 0;
  ui.cleared.hidden = true;
  ui.left.disabled = false;
  ui.right.disabled = false;
  audio.undo();
  lastInput = performance.now();
}

function restart() {
  if (mode !== "play" || !level) return;
  const start = startPositions(level);
  anim = null;
  queue = null;
  history = [];
  g = start.g;
  xs = start.xs.slice();
  ys = start.ys.slice();
  spin = nearestAngle(spin, logicalDelta(g));
  moves = 0;
  won = false;
  winT = 0;
  ui.cleared.hidden = true;
  ui.left.disabled = false;
  ui.right.disabled = false;
  audio.undo();
  levelStarted = performance.now();
  lastInput = levelStarted;
}

function showHint() {
  if (mode !== "play" || won || anim) return;
  const path = shortestPath(level, g, xs, ys);
  if (!path.solvable || !path.solution) {
    undoPulse = performance.now() + 1200;
    ui.undo.classList.add("is-hint");
    audio.nope();
    return;
  }
  hintAction = path.solution[0];
  hintUntil = performance.now() + 1700;
  const btn = hintAction === "L" ? ui.right : ui.left;
  btn.classList.add("is-hint");
  audio.ui();
}

function clearHintClass() {
  ui.left.classList.remove("is-hint");
  ui.right.classList.remove("is-hint");
  ui.undo.classList.remove("is-hint");
  ui.hint.classList.remove("is-hint");
}

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.35 + Math.random() * 0.75);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s - 30,
      life: 0.28 + Math.random() * 0.35,
      max: 0.63,
      color,
      size: 1.6 + Math.random() * 2.4,
    });
  }
}

function openSelect() {
  ui.cleared.hidden = true;
  ui.title.hidden = true;
  ui.grid.replaceChildren();
  for (const item of catalog) {
    const id = item.raw.id;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(id);
    if (id > progress.unlocked) button.disabled = true;
    if (progress.clears[id]) button.classList.add("is-clear");
    if (entry && id === entry.raw.id) button.classList.add("is-current");
    else if (!entry && id === progress.current) button.classList.add("is-current");
    button.addEventListener("click", () => {
      audio.ui();
      ui.select.hidden = true;
      startLevel(id);
    });
    ui.grid.appendChild(button);
  }
  ui.select.hidden = false;
}

function handFor(now, displayed) {
  if (mode !== "play" || !entry || won || anim) return null;
  const id = entry.raw.id;
  if (id !== 1) return null;
  let action = null;
  if (history.length === 0) action = entry.raw.solution?.[0] || null;
  else if (now - lastInput > 2200) {
    if (!idleHand || now - idleHand.at > 2400) {
      const path = shortestPath(level, g, displayed.xs.map(Math.round), displayed.ys.map(Math.round));
      idleHand = { at: now, action: path.solvable ? path.solution[0] : null };
    }
    action = idleHand.action;
  }
  if (!action) return null;
  const period = 1400;
  return { dir: action === "L" ? 1 : -1, t: (now % period) / period };
}

function buildView(now, displayed) {
  const teach = entry && entry.raw.role === "teaching" && entry.raw.id !== 1 && now - levelStarted < 1800;
  const pulse = teach ? 0.5 + 0.5 * Math.sin(now / 140) : 0;
  const pieces = [];
  if (level) {
    for (let i = 0; i < xs.length; i++) {
      const kind = i < level.gems.length ? "gem" : "crate";
      pieces.push({
        kind,
        index: kind === "gem" ? i : 0,
        x: displayed.xs[i],
        y: displayed.ys[i],
        squash: squash[i] || 0,
        pulse: pulse > 0 && (kind === "crate" || (kind === "gem" && i === 1)) ? pulse : 0,
      });
    }
  }
  let hint = null;
  if (hintAction && now < hintUntil) hint = hintAction;
  else if (hintAction && now >= hintUntil) {
    hintAction = null;
    clearHintClass();
  }
  if (undoPulse && now > undoPulse) {
    undoPulse = 0;
    ui.undo.classList.remove("is-hint");
  }
  return {
    now,
    level: mode === "title" && ui.select.hidden ? null : level,
    spin: displayed.spin,
    pieces,
    doorOpen,
    pulse,
    particles,
    hint,
    hand: handFor(now, displayed),
    win: winT,
    shake,
  };
}

let lastNow = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastNow) / 1000);
  lastNow = now;
  if (anim) {
    const p = pose(now);
    while (anim && p.seg != null && anim.lastLanded < p.seg - 1) {
      landSegment(anim.lastLanded + 1);
      anim.lastLanded += 1;
    }
    if (p.done) finishAnim(now);
  }
  const displayed = anim ? pose(now) : { spin, xs, ys };
  const targetDoor = plateDown(displayed.xs, displayed.ys) ? 1 : 0;
  doorOpen += (targetDoor - doorOpen) * Math.min(1, dt * 10);
  for (let i = 0; i < squash.length; i++) squash[i] = Math.max(0, squash[i] - dt * 6);
  shake = Math.max(0, shake - dt * 2.4);
  if (winT > 0) winT = Math.min(1.2, winT + dt);
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 520 * dt;
  }
  particles = particles.filter((p) => p.life > 0);
  renderer.render(buildView(now, displayed));
  requestAnimationFrame(frame);
}

function bind() {
  ui.left.addEventListener("click", () => beginMove("R"));
  ui.right.addEventListener("click", () => beginMove("L"));
  $("btn-undo").addEventListener("click", () => undo());
  $("btn-restart").addEventListener("click", () => restart());
  $("btn-hint").addEventListener("click", () => showHint());
  $("btn-levels").addEventListener("click", () => {
    audio.ui();
    openSelect();
  });
  $("open-levels").addEventListener("click", () => {
    audio.unlock();
    audio.ui();
    openSelect();
  });
  $("close-select").addEventListener("click", () => {
    ui.select.hidden = true;
    if (mode !== "play") showPlay(false);
    else if (won) ui.cleared.hidden = false;
  });
  $("play").addEventListener("click", () => {
    if (!catalog.length) return;
    audio.unlock();
    audio.ui();
    startLevel(progress.current || 1);
  });
  $("btn-next").addEventListener("click", () => {
    audio.ui();
    const id = entry.raw.id;
    if (id < catalog.length) startLevel(id + 1);
    else openSelect();
  });
  ui.mute.addEventListener("click", () => {
    progress.mute = !progress.mute;
    audio.setMuted(progress.mute);
    ui.mute.classList.toggle("is-muted", progress.mute);
    saveProgress();
    if (!progress.mute) {
      audio.unlock();
      audio.ui();
    }
  });

  let pointer = null;
  canvas.addEventListener("pointerdown", (event) => {
    if (mode !== "play") return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener("pointerup", (event) => {
    if (!pointer || pointer.id !== event.pointerId || mode !== "play") return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer = null;
    if (Math.abs(dx) < 28 && Math.abs(dx) < Math.abs(dy)) return;
    if (Math.abs(dx) >= 28) {
      beginMove(dx > 0 ? "L" : "R");
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (x < rect.width * 0.34) beginMove("R");
    else if (x > rect.width * 0.66) beginMove("L");
  });
  canvas.addEventListener("pointercancel", () => {
    pointer = null;
  });

  window.addEventListener("keydown", (event) => {
    if (event.repeat) return;
    if (event.key === "Escape") {
      if (!ui.select.hidden) ui.select.hidden = true;
      else if (mode === "play") openSelect();
      return;
    }
    if (!ui.select.hidden || mode !== "play") return;
    const key = event.key;
    if (key === "ArrowLeft" || key === "a" || key === "A") beginMove("R");
    else if (key === "ArrowRight" || key === "d" || key === "D") beginMove("L");
    else if (key === "z" || key === "Z" || key === "Backspace") undo();
    else if (key === "r" || key === "R") restart();
    else if (key === "h" || key === "H") showHint();
    else if (key === "m" || key === "M") ui.mute.click();
    else return;
    event.preventDefault();
  });

  window.addEventListener("resize", () => renderer.resize());
  if (window.ResizeObserver) new ResizeObserver(() => renderer.resize()).observe(canvas);
}

async function boot() {
  bind();
  renderer.resize();
  requestAnimationFrame(frame);
  const response = await fetch("levels/levels.json");
  const raw = await response.json();
  catalog = raw.map((obj) => {
    const parsed = parseLevel(obj);
    parsed.rawId = obj.id;
    return { raw: obj, level: parsed };
  });
  const cleared = Object.keys(progress.clears).length;
  ui.meter.style.width = `${(cleared / catalog.length) * 100}%`;
}

boot();
