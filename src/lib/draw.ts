// Deterministic, seek-safe 1080x1920 cinema drawing toolkit.
// Every function depends purely on time so previewing, scrubbing, and
// 30fps MediaRecorder export are 100% frame-accurate.

import type { Ctx } from "./types";

export const W = 1080;
export const H = 1920;

export const DISPLAY = "'Anton', 'Montserrat', 'Impact', 'Arial Black', sans-serif";
export const HEAD = "'Montserrat', 'Arial Black', 'Helvetica Neue', Arial, sans-serif";
export const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Monaco, Consolas, monospace";

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
};
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const easeIn = (t: number) => Math.pow(clamp(t), 3);
export const easeInOut = (t: number) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const easeBack = (t: number) => {
  const x = clamp(t);
  const c1 = 1.65;
  return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

/** deterministic pseudo-random in [0, 1) */
export const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453123;
  return s - Math.floor(s);
};

/** "#rrggbb" or "#rgb" -> rgba() */
export function rgba(hex: string, a = 1): string {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((ch) => ch + ch).join("");
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${clamp(a)})`;
}

// ---------- basic geometry ----------

export function rrPath(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

export function glow(
  c: Ctx,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha = 1,
  composite: GlobalCompositeOperation = "screen",
) {
  if (alpha <= 0.001 || r <= 0) return;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.45, rgba(color, alpha * 0.38));
  g.addColorStop(1, rgba(color, 0));
  c.save();
  c.globalCompositeOperation = composite;
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

// ---------- 2.5D Ken Burns photo camera ----------

export interface CameraOpt {
  scale: number;
  /** focal shift in canvas px (positive moves image right) */
  x?: number;
  /** focal shift in canvas px (positive moves image down) */
  y?: number;
  /** subtle Dutch tilt in radians */
  rot?: number;
  /** optional CSS-like canvas filter string */
  filter?: string;
}

/**
 * Draws a 9:16 keyframe illustration filling the 1080x1920 frame with smooth
 * camera transform and automatic cover scaling. Returns the applied transform
 * so callers can wrap world-space overlays if desired.
 */
export function drawPhoto(c: Ctx, img: HTMLImageElement | null, cam: CameraOpt) {
  if (!img || !img.naturalWidth) {
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0b1428");
    g.addColorStop(1, "#05070f");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    return;
  }
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const cover = Math.max(W / iw, H / ih);
  const s = cover * cam.scale;
  const dw = iw * s;
  const dh = ih * s;

  c.save();
  if (cam.filter) c.filter = cam.filter;
  c.translate(W / 2 + (cam.x ?? 0), H / 2 + (cam.y ?? 0));
  if (cam.rot) c.rotate(cam.rot);
  c.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  c.restore();
}

/** Apply the exact same camera transform to world-space overlay drawings */
export function withCamera(c: Ctx, cam: CameraOpt, fn: () => void) {
  c.save();
  c.translate(W / 2 + (cam.x ?? 0), H / 2 + (cam.y ?? 0));
  if (cam.rot) c.rotate(cam.rot);
  c.scale(cam.scale, cam.scale);
  c.translate(-W / 2, -H / 2);
  fn();
  c.restore();
}

// ---------- typography (always forced LTR & bold) ----------

export function setFont(c: Ctx, size: number, font: string = HEAD, weight = "900") {
  c.font = `${weight} ${size}px ${font}`.trim();
  c.direction = "ltr";
}

export function measure(
  c: Ctx,
  s: string,
  size: number,
  font: string = HEAD,
  weight = "900",
  letterSpacing = 0,
) {
  c.save();
  setFont(c, size, font, weight);
  if ("letterSpacing" in c) {
    (c as Ctx & { letterSpacing: string }).letterSpacing = `${letterSpacing}px`;
  }
  const w = c.measureText(s).width;
  c.restore();
  return w;
}

export interface TextOpt {
  size?: number;
  font?: string;
  weight?: string;
  color?: string;
  stroke?: string;
  strokeW?: number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  alpha?: number;
  scale?: number;
  rot?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowY?: number;
  letterSpacing?: number;
}

export function text(c: Ctx, s: string, x: number, y: number, o: TextOpt = {}) {
  const size = o.size ?? 64;
  const alpha = clamp(o.alpha ?? 1);
  if (alpha <= 0.001) return;
  c.save();
  setFont(c, size, o.font ?? HEAD, o.weight ?? "900");
  c.textAlign = o.align ?? "center";
  c.textBaseline = o.baseline ?? "middle";
  c.globalAlpha *= alpha;
  c.translate(x, y);
  if (o.rot) c.rotate(o.rot);
  if (o.scale !== undefined && o.scale !== 1) c.scale(o.scale, o.scale);
  if (o.letterSpacing && "letterSpacing" in c) {
    (c as Ctx & { letterSpacing: string }).letterSpacing = `${o.letterSpacing}px`;
  }

  if (o.shadowColor) {
    c.save();
    c.shadowColor = o.shadowColor;
    c.shadowBlur = o.shadowBlur ?? size * 0.25;
    c.shadowOffsetY = o.shadowY ?? size * 0.06;
    c.fillStyle = o.stroke ?? "#000000";
    c.fillText(s, 0, 0);
    c.restore();
  }
  if (o.stroke) {
    c.lineJoin = "round";
    c.miterLimit = 2;
    c.lineWidth = o.strokeW ?? size * 0.14;
    c.strokeStyle = o.stroke;
    c.strokeText(s, 0, 0);
  }
  c.fillStyle = o.color ?? "#ffffff";
  c.fillText(s, 0, 0);
  c.restore();
}

/** Sleek frosted-glass cinema telemetry pill (top-area badge) */
export function hudPill(
  c: Ctx,
  label: string,
  cx: number,
  cy: number,
  o: {
    size?: number;
    alpha?: number;
    dot?: string;
    accent?: string;
    bg?: string;
    border?: string;
    font?: string;
    weight?: string;
    padX?: number;
    padY?: number;
  } = {},
) {
  const alpha = clamp(o.alpha ?? 1);
  if (alpha <= 0.001) return;
  const size = o.size ?? 28;
  const font = o.font ?? HEAD;
  const weight = o.weight ?? "800";
  const ls = 1.4;
  const tw = measure(c, label, size, font, weight, ls);
  const dotSpace = o.dot ? 30 : 0;
  const padX = o.padX ?? 32;
  const padY = o.padY ?? 15;
  const w = tw + dotSpace + padX * 2;
  const h = size + padY * 2;
  const x = cx - w / 2;
  const y = cy - h / 2;

  c.save();
  c.globalAlpha *= alpha;
  rrPath(c, x, y, w, h, h / 2);
  c.fillStyle = o.bg ?? "rgba(7, 12, 24, 0.68)";
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = o.border ?? "rgba(255, 255, 255, 0.24)";
  c.stroke();

  if (o.dot) {
    c.fillStyle = o.dot;
    c.beginPath();
    c.arc(x + padX + 6, cy, 6, 0, Math.PI * 2);
    c.fill();
  }
  text(c, label, x + padX + dotSpace + tw / 2, cy + 1, {
    size,
    font,
    weight,
    color: o.accent ?? "#f8fafc",
    letterSpacing: ls,
  });
  c.restore();
}

// ---------- atmospheric & VFX layers ----------

/** Drifting ambient particles (snow, icy mist, dust motes, golden bokeh) */
export function motes(
  c: Ctx,
  t: number,
  o: {
    count: number;
    seed: number;
    color: string;
    vx: number;
    vy: number;
    minR: number;
    maxR: number;
    alpha: number;
    yMin?: number;
    yMax?: number;
    soft?: boolean;
    composite?: GlobalCompositeOperation;
  },
) {
  const yMin = o.yMin ?? 0;
  const yMax = o.yMax ?? H;
  const spanY = yMax - yMin;
  c.save();
  if (o.composite) c.globalCompositeOperation = o.composite;
  for (let i = 0; i < o.count; i++) {
    const rx = hash(o.seed + i * 3.17);
    const ry = hash(o.seed + i * 7.41);
    const sp = 0.55 + hash(o.seed + i * 11.3) * 0.9;
    const x = (((rx * W + t * o.vx * sp + Math.sin(t * 1.1 + i) * 28) % (W + 80)) + (W + 80)) % (W + 80) - 40;
    const y = yMin + ((((ry * spanY + t * o.vy * sp) % (spanY + 80)) + (spanY + 80)) % (spanY + 80)) - 40;
    const r = lerp(o.minR, o.maxR, hash(o.seed + i * 13.7));
    const tw = 0.55 + 0.45 * Math.sin(t * (1.5 + hash(i + o.seed) * 2.5) + i * 1.9);
    const a = o.alpha * tw;
    if (o.soft) {
      const g = c.createRadialGradient(x, y, 0, x, y, r * 2.2);
      g.addColorStop(0, rgba(o.color, a));
      g.addColorStop(1, rgba(o.color, 0));
      c.fillStyle = g;
      c.beginPath();
      c.arc(x, y, r * 2.2, 0, Math.PI * 2);
      c.fill();
    } else {
      c.fillStyle = rgba(o.color, a);
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

/** Rushing directional wind/speed streaks */
export function windStreaks(
  c: Ctx,
  t: number,
  o: { count: number; seed: number; angle: number; speed: number; alpha: number; color?: string },
) {
  const dx = Math.cos(o.angle);
  const dy = Math.sin(o.angle);
  c.save();
  c.lineCap = "round";
  for (let i = 0; i < o.count; i++) {
    const len = 90 + hash(o.seed + i * 2.9) * 220;
    const sp = o.speed * (0.7 + hash(o.seed + i * 5.1) * 0.8);
    const x0 = (((hash(o.seed + i * 3.7) * (W + 400) + t * dx * sp) % (W + 400)) + (W + 400)) % (W + 400) - 200;
    const y0 = (((hash(o.seed + i * 9.3) * (H + 400) + t * dy * sp) % (H + 400)) + (H + 400)) % (H + 400) - 200;
    const a = o.alpha * (0.3 + 0.7 * hash(o.seed + i * 17));
    const g = c.createLinearGradient(x0, y0, x0 - dx * len, y0 - dy * len);
    g.addColorStop(0, rgba(o.color ?? "#ffffff", a));
    g.addColorStop(1, rgba(o.color ?? "#ffffff", 0));
    c.strokeStyle = g;
    c.lineWidth = 1.5 + hash(o.seed + i) * 2.2;
    c.beginPath();
    c.moveTo(x0, y0);
    c.lineTo(x0 - dx * len, y0 - dy * len);
    c.stroke();
  }
  c.restore();
}

/** Billowing continuous smoke trail drifting from (ox, oy) along (vx, vy) */
export function smokeTrail(
  c: Ctx,
  t: number,
  ox: number,
  oy: number,
  o: { vx: number; vy: number; count: number; seed: number; size: number; color: string; alpha: number; life: number },
) {
  c.save();
  for (let i = 0; i < o.count; i++) {
    const phase = ((t / o.life + i / o.count) % 1 + 1) % 1;
    const age = phase * o.life;
    const jitterX = (hash(o.seed + i * 4.3) - 0.5) * 45 * phase;
    const jitterY = (hash(o.seed + i * 8.1) - 0.5) * 35 * phase;
    const x = ox + o.vx * age + jitterX;
    const y = oy + o.vy * age + jitterY;
    const r = o.size * (0.45 + phase * 1.9);
    const a = o.alpha * Math.sin(phase * Math.PI) * (1 - phase * 0.4);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(o.color, a));
    g.addColorStop(0.6, rgba(o.color, a * 0.35));
    g.addColorStop(1, rgba(o.color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Analytic particle burst starting at t0 (sparks, feathers, water droplets) */
export function burst(
  c: Ctx,
  cx: number,
  cy: number,
  t0: number,
  t: number,
  o: {
    count: number;
    seed: number;
    speed: number;
    gravity: number;
    life: number;
    size: number;
    colors: string[];
    angle?: number;
    spread?: number;
    streak?: boolean;
    composite?: GlobalCompositeOperation;
  },
) {
  const age0 = t - t0;
  if (age0 <= 0) return;
  const angle = o.angle ?? 0;
  const spread = o.spread ?? Math.PI * 2;
  c.save();
  if (o.composite) c.globalCompositeOperation = o.composite;
  for (let i = 0; i < o.count; i++) {
    const a = angle + (hash(o.seed + i * 3.31) - 0.5) * spread;
    const sp = o.speed * (0.35 + hash(o.seed + i * 7.13) * 0.95);
    const age = age0 - hash(o.seed + i * 1.79) * 0.14;
    if (age <= 0 || age > o.life) continue;
    const k = age / o.life;
    const vx = Math.cos(a) * sp;
    const vy = Math.sin(a) * sp + o.gravity * age;
    const x = cx + Math.cos(a) * sp * age;
    const y = cy + Math.sin(a) * sp * age + 0.5 * o.gravity * age * age;
    const s = o.size * (1 - 0.55 * k);
    const col = o.colors[i % o.colors.length];
    const alpha = Math.pow(1 - k, 1.3);
    if (o.streak) {
      c.strokeStyle = rgba(col, alpha);
      c.lineWidth = Math.max(1.5, s * 0.35);
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x - vx * 0.028, y - vy * 0.028);
      c.stroke();
    } else {
      c.fillStyle = rgba(col, alpha);
      c.beginPath();
      c.arc(x, y, Math.max(0.8, s / 2), 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

/** Soft diagonal volumetric sunbeams */
export function lightRays(
  c: Ctx,
  ox: number,
  oy: number,
  t: number,
  o: { count: number; baseAngle: number; spread: number; length: number; color: string; alpha: number; seed: number },
) {
  c.save();
  c.globalCompositeOperation = "screen";
  for (let i = 0; i < o.count; i++) {
    const frac = o.count === 1 ? 0 : i / (o.count - 1) - 0.5;
    const sway = Math.sin(t * (0.45 + hash(o.seed + i) * 0.4) + i * 1.4) * 0.03;
    const ang = o.baseAngle + frac * o.spread + sway;
    const halfW = 0.025 + hash(o.seed + i * 3.1) * 0.045;
    const pulse = 0.65 + 0.35 * Math.sin(t * 0.9 + i * 2.2);
    const g = c.createRadialGradient(ox, oy, 20, ox, oy, o.length);
    g.addColorStop(0, rgba(o.color, o.alpha * pulse));
    g.addColorStop(0.55, rgba(o.color, o.alpha * pulse * 0.35));
    g.addColorStop(1, rgba(o.color, 0));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(ox, oy);
    c.lineTo(ox + Math.cos(ang - halfW) * o.length, oy + Math.sin(ang - halfW) * o.length);
    c.lineTo(ox + Math.cos(ang + halfW) * o.length, oy + Math.sin(ang + halfW) * o.length);
    c.closePath();
    c.fill();
  }
  c.restore();
}

/** Rising translucent underwater air bubbles with specular highlights */
export function bubbles(
  c: Ctx,
  t: number,
  o: {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    count: number;
    seed: number;
    speed: number;
    minR: number;
    maxR: number;
    alpha: number;
    driftX?: number;
    color?: string;
  },
) {
  const spanY = Math.max(10, o.y1 - o.y0);
  const col = o.color ?? "#d8f6ff";
  c.save();
  c.globalCompositeOperation = "screen";
  for (let i = 0; i < o.count; i++) {
    const sp = o.speed * (0.55 + hash(o.seed + i * 5.3) * 0.95);
    const phase = (((hash(o.seed + i * 7.1) + (t * sp) / spanY) % 1) + 1) % 1;
    const y = o.y1 - phase * spanY;
    const baseX = lerp(o.x0, o.x1, hash(o.seed + i * 2.9));
    const wobble = Math.sin(t * (2.2 + hash(i + o.seed) * 2.4) + i * 1.7) * (10 + hash(i) * 14);
    const x = baseX + wobble + (o.driftX ?? 0) * phase;
    const r = lerp(o.minR, o.maxR, hash(o.seed + i * 11.7)) * (0.8 + 0.35 * phase);
    const a = o.alpha * Math.sin(phase * Math.PI);
    if (a < 0.02) continue;
    c.strokeStyle = rgba(col, a);
    c.lineWidth = Math.max(1, r * 0.22);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.stroke();
    // tiny crisp highlight dot
    c.fillStyle = rgba("#ffffff", a * 0.9);
    c.beginPath();
    c.arc(x - r * 0.32, y - r * 0.32, Math.max(0.7, r * 0.24), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Volumetric directional flashlight / helmet-LED beam cone */
export function beamCone(
  c: Ctx,
  ox: number,
  oy: number,
  o: {
    angle: number;
    spread: number;
    length: number;
    color: string;
    alpha: number;
    coreAlpha?: number;
  },
) {
  if (o.alpha <= 0.002) return;
  c.save();
  c.globalCompositeOperation = "screen";
  const g = c.createRadialGradient(ox, oy, 8, ox, oy, o.length);
  g.addColorStop(0, rgba("#ffffff", o.coreAlpha ?? o.alpha * 1.35));
  g.addColorStop(0.18, rgba(o.color, o.alpha));
  g.addColorStop(0.65, rgba(o.color, o.alpha * 0.28));
  g.addColorStop(1, rgba(o.color, 0));
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(ox, oy);
  c.lineTo(ox + Math.cos(o.angle - o.spread) * o.length, oy + Math.sin(o.angle - o.spread) * o.length);
  c.lineTo(ox + Math.cos(o.angle + o.spread) * o.length, oy + Math.sin(o.angle + o.spread) * o.length);
  c.closePath();
  c.fill();
  c.restore();
}

/** Falling ceiling water droplets (for flooded/air-pocket interior) */
export function waterDrips(
  c: Ctx,
  t: number,
  o: { xs: number[]; yTop: number; yBottom: number; seed: number; alpha: number; color?: string },
) {
  c.save();
  c.strokeStyle = rgba(o.color ?? "#d9f3ff", o.alpha);
  c.lineCap = "round";
  o.xs.forEach((x, i) => {
    const period = 0.95 + hash(o.seed + i * 3.1) * 0.85;
    const phase = ((t / period + hash(o.seed + i * 7.7)) % 1 + 1) % 1;
    const y = lerp(o.yTop, o.yBottom, phase * phase);
    const len = 14 + phase * 34;
    c.globalAlpha = o.alpha * Math.sin(phase * Math.PI);
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x, y + len);
    c.stroke();
  });
  c.restore();
}

/** Expanding elliptical water ripples */
export function ripples(c: Ctx, x: number, y: number, t0: number, t: number, count = 4, life = 2.0, maxRx = 560) {
  c.save();
  for (let k = 0; k < count; k++) {
    const age = t - t0 - k * 0.28;
    if (age <= 0 || age > life) continue;
    const u = age / life;
    const rx = 80 + easeOut(u) * maxRx;
    c.strokeStyle = rgba("#e6f6ff", (1 - u) * 0.65);
    c.lineWidth = lerp(6, 1.5, u);
    c.beginPath();
    c.ellipse(x, y, rx, rx * 0.24, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}

/** Soft water sparkles over a rectangular region */
export function sparkles(
  c: Ctx,
  t: number,
  o: { x0: number; y0: number; x1: number; y1: number; count: number; seed: number; color: string; alpha: number },
) {
  c.save();
  c.globalCompositeOperation = "screen";
  for (let i = 0; i < o.count; i++) {
    const x = lerp(o.x0, o.x1, hash(o.seed + i * 2.71));
    const y = lerp(o.y0, o.y1, hash(o.seed + i * 6.19));
    const p = Math.pow(0.5 + 0.5 * Math.sin(t * (2.5 + hash(i + o.seed) * 4) + i * 2.3), 4);
    if (p < 0.15) continue;
    const r = (2 + hash(o.seed + i * 9.1) * 4) * p;
    c.fillStyle = rgba(o.color, o.alpha * p);
    c.beginPath();
    c.ellipse(x, y, r * 2.6, r * 0.7, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Subtle vignette (optionally tinted crimson during danger beats) */
export function vignette(c: Ctx, strength = 0.52, tint = "#000000", inner = 0.36) {
  const g = c.createRadialGradient(W / 2, H * 0.48, H * inner, W / 2, H * 0.5, H * 0.82);
  g.addColorStop(0, rgba(tint, 0));
  g.addColorStop(1, rgba(tint, strength));
  c.save();
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.restore();
}

// ---------- cached film grain (fast 60fps texture) ----------

let grainCanvas: HTMLCanvasElement | null = null;
function getGrain(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (grainCanvas) return grainCanvas;
  const g = document.createElement("canvas");
  g.width = 180;
  g.height = 180;
  const gc = g.getContext("2d");
  if (!gc) return null;
  const img = gc.createImageData(g.width, g.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.floor(hash(i * 0.13) * 255);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 28;
  }
  gc.putImageData(img, 0, 0);
  grainCanvas = g;
  return g;
}

export function filmGrain(c: Ctx, t: number, alpha = 0.22) {
  const g = getGrain();
  if (!g) return;
  const pat = c.createPattern(g, "repeat");
  if (!pat) return;
  const ox = Math.floor(hash(Math.floor(t * 24) * 1.7) * 180);
  const oy = Math.floor(hash(Math.floor(t * 24) * 3.9) * 180);
  c.save();
  c.globalAlpha *= alpha;
  c.globalCompositeOperation = "overlay";
  c.translate(-ox, -oy);
  c.fillStyle = pat;
  c.fillRect(0, 0, W + 180, H + 180);
  c.restore();
}

/** Expanding circular sonar / acoustic pulse ring */
export function sonarPulse(
  c: Ctx,
  cx: number,
  cy: number,
  t: number,
  o: { period: number; maxR: number; color: string; alpha: number; rings?: number },
) {
  const rings = o.rings ?? 2;
  c.save();
  c.globalCompositeOperation = "screen";
  for (let i = 0; i < rings; i++) {
    const p = ((t / o.period + i / rings) % 1 + 1) % 1;
    c.strokeStyle = rgba(o.color, o.alpha * (1 - p));
    c.lineWidth = lerp(3.5, 1, p);
    c.beginPath();
    c.arc(cx, cy, 18 + easeOut(p) * o.maxR, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}

/** Crisp twinkling North Atlantic starfield across the upper sky */
export function starfield(
  c: Ctx,
  t: number,
  o: { count: number; yMax: number; seed: number; alpha: number },
) {
  c.save();
  c.globalCompositeOperation = "screen";
  for (let i = 0; i < o.count; i++) {
    const x = hash(o.seed + i * 3.17) * W;
    const y = Math.pow(hash(o.seed + i * 7.31), 1.15) * o.yMax;
    const fadeY = 1 - smooth((y - o.yMax * 0.65) / (o.yMax * 0.35));
    const tw = 0.45 + 0.55 * Math.sin(t * (1.2 + hash(o.seed + i * 2.1) * 3.2) + i * 1.9);
    const r = 0.9 + hash(o.seed + i * 11.3) * 2.3;
    const a = o.alpha * tw * fadeY;
    if (a < 0.02) continue;
    const warm = i % 7 === 0;
    c.fillStyle = rgba(warm ? "#ffe9b8" : "#e0f2fe", a);
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Animated distress flare rocket rising and bursting into falling glowing stars */
export function distressFlare(
  c: Ctx,
  t: number,
  t0: number,
  o: { sx: number; sy: number; ex: number; ey: number; seed: number; color?: string },
) {
  const age = t - t0;
  if (age < 0 || age > 3.6) return;
  const riseDur = 0.95;
  const col = o.color ?? "#fff8dc";

  c.save();
  c.globalCompositeOperation = "screen";
  if (age < riseDur) {
    const u = easeOut(age / riseDur);
    const x = lerp(o.sx, o.ex, u);
    const y = lerp(o.sy, o.ey, u);
    const px = lerp(o.sx, o.ex, Math.max(0, u - 0.18));
    const py = lerp(o.sy, o.ey, Math.max(0, u - 0.18));
    const g = c.createLinearGradient(x, y, px, py);
    g.addColorStop(0, rgba("#ffffff", 0.95));
    g.addColorStop(0.5, rgba(col, 0.45));
    g.addColorStop(1, rgba(col, 0));
    c.strokeStyle = g;
    c.lineWidth = 4;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(px, py);
    c.stroke();
    glow(c, x, y, 52, col, 0.75);
  } else {
    const ba = age - riseDur;
    const flash = Math.exp(-ba * 3.8);
    glow(c, o.ex, o.ey, 290, col, 0.65 * flash);
    glow(c, o.ex, o.ey, 120, "#ffffff", 0.85 * flash);
    // Falling starburst sparks (white distress rocket)
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + (hash(o.seed + i) - 0.5) * 0.35;
      const sp = 85 + hash(o.seed + i * 4.7) * 150;
      const life = 1.9 + hash(o.seed + i * 9.1) * 0.6;
      if (ba > life) continue;
      const k = ba / life;
      const x = o.ex + Math.cos(ang) * sp * ba;
      const y = o.ey + Math.sin(ang) * sp * ba * 0.75 + 0.5 * 145 * ba * ba;
      const a = Math.pow(1 - k, 1.35) * 0.95;
      c.fillStyle = rgba("#ffffff", a);
      c.beginPath();
      c.arc(x, y, lerp(4.2, 1.4, k), 0, Math.PI * 2);
      c.fill();
      glow(c, x, y, 22, col, a * 0.5);
    }
  }
  c.restore();
}

/** Subtle animated horizontal ocean shimmer lines for extended water regions */
export function oceanWaves(
  c: Ctx,
  t: number,
  o: { y0: number; y1: number; count: number; seed: number; color: string; alpha: number; speed?: number },
) {
  const sp = o.speed ?? 28;
  c.save();
  c.globalCompositeOperation = "screen";
  c.lineCap = "round";
  for (let i = 0; i < o.count; i++) {
    const ry = hash(o.seed + i * 5.3);
    const y = lerp(o.y0, o.y1, ry);
    const len = lerp(60, 210, ry) * (0.65 + hash(o.seed + i * 2.7) * 0.7);
    const dir = i % 2 === 0 ? 1 : -1;
    const x = (((hash(o.seed + i * 9.1) * (W + 300) + t * sp * dir * (0.5 + ry)) % (W + 300)) + (W + 300)) % (W + 300) - 150;
    const tw = 0.4 + 0.6 * Math.sin(t * (1.1 + hash(i + o.seed) * 1.4) + i);
    const g = c.createLinearGradient(x, y, x + len, y);
    g.addColorStop(0, rgba(o.color, 0));
    g.addColorStop(0.5, rgba(o.color, o.alpha * tw));
    g.addColorStop(1, rgba(o.color, 0));
    c.strokeStyle = g;
    c.lineWidth = lerp(1.2, 2.8, ry);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + len, y);
    c.stroke();
  }
  c.restore();
}
