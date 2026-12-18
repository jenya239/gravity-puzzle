/**
 * The maze is drawn in logical coordinates, then turned so gravity
 * always points at the bottom of the screen. Pieces are redrawn in
 * screen space so the landing squash stays vertical.
 */

import {
  ARROW_E,
  ARROW_N,
  ARROW_S,
  ARROW_W,
  DOOR,
  MIRROR_BACK,
  MIRROR_SLASH,
  PLATE,
  WALL,
} from "./physics.js";

const BONE = "#e6d7c3";
const BONE_DIM = "#b7a48c";
const FLOOR = "#2a1614";
const FLOOR_B = "#321c19";
const MORTAR = "#6e2e32";
const AMBER = "#ffb703";
const AMBER_HOT = "#fff1c4";
const MALA = "#3dbea5";
const MALA_HOT = "#d8fff4";
const WOOD_DARK = "#3c2418";
const BRASS = "#d4b072";
const BRASS_DEEP = "#8a6436";
const IRON = "#a7b0ba";
const INK = "#140c0c";

function hash(n) {
  let x = (n * 374761393 + 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  let cssW = 1;
  let cssH = 1;
  let last = null;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    cssW = Math.max(1, rect.width);
    cssH = Math.max(1, rect.height);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function metricsFor(gridW, gridH) {
    const margin = 12;
    const maxR = Math.min(cssW, cssH) / 2 - margin;
    const factor = Math.hypot(gridW / 2, gridH / 2) + 0.55;
    const cell = Math.max(12, maxR / factor);
    return {
      cell,
      ox: cssW / 2,
      oy: cssH / 2,
      gridW,
      gridH,
      radius: factor * cell,
    };
  }

  function screenOf(m, spin, x, y) {
    const lx = (x + 0.5 - m.gridW / 2) * m.cell;
    const ly = (y + 0.5 - m.gridH / 2) * m.cell;
    const c = Math.cos(spin);
    const s = Math.sin(spin);
    return [m.ox + lx * c + ly * s, m.oy - lx * s + ly * c];
  }

  function render(view) {
    ctx.clearRect(0, 0, cssW, cssH);
    const shake = view.shake || 0;
    ctx.save();
    if (shake > 0.01) {
      ctx.translate(Math.sin(shake * 42) * shake * 5, Math.cos(shake * 28) * shake * 3);
    }
    if (!view.level) {
      last = metricsFor(5, 6);
      drawEmblem(view.now || 0);
    } else {
      last = metricsFor(view.level.w, view.level.h);
      drawBoard(view, last);
    }
    for (const p of view.particles || []) drawParticle(p);
    if (view.hand) drawHand(view.hand, last);
    ctx.restore();
  }

  function drawEmblem(now) {
    const m = last;
    drawRing(m, 0);
    const bob = Math.sin(now / 700) * m.cell * 0.35;
    const y = 1.2 + bob / m.cell;
    const [sx, sy] = screenOf(m, 0, 2, y);
    ctx.save();
    ctx.translate(sx, sy + 8);
    ctx.scale(1, 0.35);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.arc(0, 0, m.cell * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    drawGem(sx, sy, m.cell * 0.72, 0, 0, 0);
    const [gx, gy] = screenOf(m, 0, 2, 3.15);
    drawGoal(gx, gy, m.cell, 0, 0.35);
  }

  function drawBoard(view, m) {
    const { level, spin } = view;
    const hint = view.hint;
    drawRing(m, hint);
    ctx.save();
    ctx.translate(m.ox, m.oy);
    ctx.rotate(-spin);
    for (let y = 0; y < level.h; y++) {
      for (let x = 0; x < level.w; x++) {
        const cell = level.cells[y * level.w + x];
        const px = (x + 0.5 - level.w / 2) * m.cell;
        const py = (y + 0.5 - level.h / 2) * m.cell;
        if (cell === WALL) drawWall(px, py, m.cell, x, y);
        else drawFloor(px, py, m.cell, x, y, cell, view);
      }
    }
    level.gems.forEach((gem, i) => {
      const px = (gem.gx + 0.5 - level.w / 2) * m.cell;
      const py = (gem.gy + 0.5 - level.h / 2) * m.cell;
      drawGoal(px, py, m.cell, 0, i, true);
    });
    ctx.restore();

    const pieces = view.pieces || [];
    for (const piece of pieces) {
      if (piece.kind !== "crate") continue;
      paintPiece(m, spin, piece);
    }
    for (const piece of pieces) {
      if (piece.kind === "crate") continue;
      paintPiece(m, spin, piece);
    }

    if ((view.win || 0) > 0) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - view.win) * 0.45;
      ctx.strokeStyle = AMBER;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(m.ox, m.oy, m.radius * (0.86 + view.win * 0.2), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function paintPiece(m, spin, piece) {
    const [sx, sy] = screenOf(m, spin, piece.x, piece.y);
    const squash = piece.squash || 0;
    ctx.save();
    ctx.translate(sx, sy + 5);
    ctx.scale(1, 0.32);
    ctx.fillStyle = "rgba(0,0,0,0.32)";
    ctx.beginPath();
    ctx.arc(0, 0, m.cell * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(1 + squash * 0.18, 1 - squash * 0.28);
    ctx.rotate(-spin);
    if (piece.kind === "crate") drawCrate(0, 0, m.cell, piece.pulse || 0);
    else drawGem(0, 0, m.cell * 0.78, piece.index || 0, piece.squash || 0, piece.pulse || 0, true);
    ctx.restore();
  }

  function drawRing(m, hint) {
    ctx.save();
    ctx.translate(m.ox, m.oy);
    ctx.beginPath();
    ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(212, 176, 114, 0.85)";
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, m.radius - 7, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(230, 215, 195, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) + Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (m.radius - 14), Math.sin(a) * (m.radius - 14));
      ctx.lineTo(Math.cos(a) * (m.radius - 2), Math.sin(a) * (m.radius - 2));
      ctx.strokeStyle = i === 0 ? AMBER : BONE_DIM;
      ctx.lineWidth = i === 0 ? 3 : 1.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, m.radius - 1, 6.5, 0, Math.PI * 2);
    const bob = ctx.createRadialGradient(-2, m.radius - 3, 1, 0, m.radius - 1, 7);
    bob.addColorStop(0, "#fff1c9");
    bob.addColorStop(0.45, BRASS);
    bob.addColorStop(1, BRASS_DEEP);
    ctx.fillStyle = bob;
    ctx.fill();
    if (hint === "L" || hint === "R") {
      ctx.strokeStyle = AMBER;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 5;
      ctx.beginPath();
      const side = hint === "L" ? 1 : -1;
      ctx.arc(side * m.radius * 0.72, m.cell * 0.1, m.cell * 0.85, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWall(px, py, cell, x, y) {
    const s = cell * 0.96;
    ctx.save();
    ctx.translate(px, py);
    roundRect(ctx, -s / 2, -s / 2, s, s, cell * 0.16);
    const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, "#f3e6d2");
    g.addColorStop(0.45, BONE);
    g.addColorStop(1, "#c3ad93");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = MORTAR;
    ctx.lineWidth = Math.max(1, cell * 0.045);
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#fffaf2";
    ctx.fillRect(-s * 0.28, -s * 0.32, s * 0.22, cell * 0.06);
    const n = hash(x * 17 + y * 53);
    if (n > 0.72) {
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = MORTAR;
      ctx.fillRect(-s * 0.1, s * 0.12, cell * 0.08, cell * 0.05);
    }
    ctx.restore();
  }

  function drawFloor(px, py, cell, x, y, kind, view) {
    const s = cell * 0.96;
    ctx.save();
    ctx.translate(px, py);
    roundRect(ctx, -s / 2, -s / 2, s, s, cell * 0.08);
    ctx.fillStyle = (x + y) % 2 === 0 ? FLOOR : FLOOR_B;
    ctx.fill();
    const pulse = view.pulse || 0;
    if (kind >= ARROW_N && kind <= ARROW_W) drawArrow(cell, kind - ARROW_N, pulse);
    else if (kind === MIRROR_SLASH) drawMirror(cell, false, pulse);
    else if (kind === MIRROR_BACK) drawMirror(cell, true, pulse);
    else if (kind === PLATE) drawPlate(cell, view.doorOpen > 0.2, pulse);
    else if (kind === DOOR) drawDoor(cell, view.doorOpen || 0, pulse);
    ctx.restore();
  }

  function drawGoal(px, py, cell, spinUnused, index, already) {
    const r = cell * 0.26;
    ctx.save();
    if (!already) ctx.translate(px, py);
    else ctx.translate(px, py);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, cell * 0.045);
    ctx.strokeStyle = index === 1 ? MALA : AMBER;
    ctx.setLineDash([cell * 0.08, cell * 0.07]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawArrow(cell, dir, pulse) {
    ctx.save();
    ctx.rotate(dir * (Math.PI / 2));
    ctx.translate(0, -cell * 0.02);
    ctx.beginPath();
    ctx.moveTo(0, -cell * 0.22);
    ctx.lineTo(cell * 0.16, cell * 0.02);
    ctx.lineTo(cell * 0.06, cell * 0.02);
    ctx.lineTo(cell * 0.06, cell * 0.22);
    ctx.lineTo(-cell * 0.06, cell * 0.22);
    ctx.lineTo(-cell * 0.06, cell * 0.02);
    ctx.lineTo(-cell * 0.16, cell * 0.02);
    ctx.closePath();
    ctx.fillStyle = BRASS;
    ctx.globalAlpha = 0.85 + pulse * 0.15;
    ctx.fill();
    if (pulse > 0.2) {
      ctx.strokeStyle = AMBER_HOT;
      ctx.globalAlpha = pulse * 0.8;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMirror(cell, back, pulse) {
    ctx.save();
    ctx.strokeStyle = pulse > 0.2 ? AMBER_HOT : "#d5e4ea";
    ctx.lineWidth = Math.max(2, cell * 0.07);
    ctx.lineCap = "round";
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    if (back) {
      ctx.moveTo(-cell * 0.24, -cell * 0.24);
      ctx.lineTo(cell * 0.24, cell * 0.24);
    } else {
      ctx.moveTo(cell * 0.24, -cell * 0.24);
      ctx.lineTo(-cell * 0.24, cell * 0.24);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  function drawPlate(cell, pressed, pulse) {
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.22, 0, Math.PI * 2);
    ctx.strokeStyle = pressed ? AMBER : BRASS;
    ctx.lineWidth = Math.max(2, cell * 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.08, 0, Math.PI * 2);
    ctx.fillStyle = pressed ? AMBER : BRASS_DEEP;
    ctx.globalAlpha = 0.8 + pulse * 0.2;
    ctx.fill();
  }

  function drawDoor(cell, open, pulse) {
    const lift = open * cell * 0.28;
    ctx.save();
    ctx.translate(0, -lift);
    ctx.globalAlpha = 1 - open * 0.35;
    ctx.fillStyle = IRON;
    const w = Math.max(2, cell * 0.07);
    ctx.fillRect(-cell * 0.16, -cell * 0.28, w, cell * 0.56);
    ctx.fillRect(cell * 0.09, -cell * 0.28, w, cell * 0.56);
    ctx.fillStyle = BRASS_DEEP;
    ctx.fillRect(-cell * 0.22, -cell * 0.3, cell * 0.44, cell * 0.06);
    if (pulse > 0.2 && open < 0.5) {
      ctx.globalAlpha = pulse * 0.7;
      ctx.strokeStyle = AMBER;
      ctx.strokeRect(-cell * 0.24, -cell * 0.32, cell * 0.48, cell * 0.64);
    }
    ctx.restore();
  }

  function drawGem(x, y, size, index, squash, pulse, local) {
    ctx.save();
    if (!local) ctx.translate(x, y);
    const r = size * 0.34;
    const color = index === 1 ? MALA : AMBER;
    const hot = index === 1 ? MALA_HOT : AMBER_HOT;
    ctx.beginPath();
    if (index === 1) {
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.86, -r * 0.35);
      ctx.lineTo(r * 0.86, r * 0.45);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.86, r * 0.45);
      ctx.lineTo(-r * 0.86, -r * 0.35);
      ctx.closePath();
    } else {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    }
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    g.addColorStop(0, hot);
    g.addColorStop(0.55, color);
    g.addColorStop(1, index === 1 ? "#14685a" : "#b86b00");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-r * 0.28, -r * 0.32, r * 0.18, r * 0.1, -0.6, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.8)";
    ctx.fill();
    if (pulse > 0.15 && index === 1) {
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = MALA_HOT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCrate(x, y, cell, pulse) {
    const s = cell * 0.62;
    ctx.save();
    ctx.translate(x, y);
    roundRect(ctx, -s / 2, -s / 2, s, s, cell * 0.08);
    const g = ctx.createLinearGradient(-s / 2, -s / 2, s / 2, s / 2);
    g.addColorStop(0, "#8a5340");
    g.addColorStop(1, WOOD_DARK);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = BRASS;
    ctx.lineWidth = Math.max(1.5, cell * 0.045);
    ctx.stroke();
    ctx.strokeStyle = "#6b3e2a";
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, 0);
    ctx.lineTo(s * 0.5, 0);
    ctx.moveTo(0, -s * 0.5);
    ctx.lineTo(0, s * 0.5);
    ctx.stroke();
    if (pulse > 0.15) {
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = AMBER_HOT;
      ctx.lineWidth = 2;
      ctx.strokeRect(-s / 2 - 2, -s / 2 - 2, s + 4, s + 4);
    }
    ctx.restore();
  }

  function drawParticle(p) {
    const t = Math.max(0, p.life / p.max);
    ctx.globalAlpha = t;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * t, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawHand(hand, m) {
    const travel = Math.sin(hand.t * Math.PI);
    const x = m.ox + hand.dir * (m.cell * 0.15 + travel * m.cell * 1.35);
    const y = m.oy + m.cell * 0.15 + (1 - travel) * 14;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(hand.dir * -0.4);
    ctx.fillStyle = BONE;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    roundRect(ctx, -11, -16, 22, 34, 10);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -16, 7, 8, 0, Math.PI, 0);
    ctx.fill();
    ctx.globalAlpha = 0.35 + travel * 0.4;
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-hand.dir * 18, 8);
    ctx.lineTo(hand.dir * 10, 8);
    ctx.stroke();
    ctx.restore();
  }

  return {
    resize,
    render,
    project(spin, x, y) {
      if (!last) return [cssW / 2, cssH / 2];
      return screenOf(last, spin, x, y);
    },
  };
}
