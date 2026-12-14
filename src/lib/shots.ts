// Ten seamless cinematic shots telling ONE continuous true story:
// "The Unarmed Hero of Hacksaw Ridge" — PFC Desmond T. Doss (May 1945).
// Stylized 3D animated film frames (9:16) + 2.5D camera motion + rich bespoke
// motion graphics, blended with 6 REAL public-domain archival photos & documents
// (1942 U.S. Army portrait, actual Okinawa cliff, Doss on Okinawa with medic bag,
// iconic photo of Doss atop Hacksaw Ridge with the rope, President Truman awarding
// the Medal of Honor, and the official signed Medal of Honor certificate).

import {
  DISPLAY,
  H,
  HEAD,
  MONO,
  W,
  beamCone,
  burst,
  clamp,
  drawPhoto,
  easeBack,
  easeInOut,
  easeOut,
  glow,
  hudPill,
  lerp,
  lightRays,
  measure,
  motes,
  rgba,
  rrPath,
  smokeTrail,
  smooth,
  sonarPulse,
  sparkles,
  text,
  vignette,
  windStreaks,
  withCamera,
} from "./draw";
import type { ShotFrame } from "./types";

type Ctx2D = CanvasRenderingContext2D;

// ───────────────────────── shared motion-graphic helpers ─────────────────────────

function topScrim(c: Ctx2D, h: number, a: number, col = "8, 10, 20") {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, `rgba(${col}, ${a})`);
  g.addColorStop(1, `rgba(${col}, 0)`);
  c.save();
  c.fillStyle = g;
  c.fillRect(0, 0, W, h);
  c.restore();
}

function noShadow(c: Ctx2D) {
  c.shadowColor = "transparent";
  c.shadowBlur = 0;
  c.shadowOffsetY = 0;
}

/** Crisp medic Red Cross emblem inside a white circle */
function medicCross(c: Ctx2D, cx: number, cy: number, r: number, alpha = 1) {
  if (alpha <= 0.01) return;
  c.save();
  c.globalAlpha *= clamp(alpha);
  c.fillStyle = "#f8fafc";
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = "#dc2626";
  const arm = r * 0.62;
  const th = r * 0.28;
  c.fillRect(cx - arm, cy - th, arm * 2, th * 2);
  c.fillRect(cx - th, cy - arm, th * 2, arm * 2);
  c.restore();
}

/** Tilted rubber stamp that slams onto the frame */
function rubberStamp(
  c: Ctx2D,
  label: string,
  cx: number,
  cy: number,
  o: { color: string; bg: string; rot: number; t: number; t0: number; size?: number },
) {
  const dt = o.t - o.t0;
  if (dt < 0) return;
  const size = o.size ?? 54;
  const ls = 3;
  const tw = measure(c, label, size, HEAD, "900", ls);
  const pw = tw + 68;
  const ph = size + 42;
  const sc = lerp(2.05, 1, easeOut(dt / 0.2)) * (1 + 0.04 * Math.exp(-dt * 8) * Math.sin(dt * 40));
  c.save();
  c.globalAlpha *= smooth(dt / 0.1);
  c.translate(cx, cy);
  c.rotate(o.rot);
  c.scale(sc, sc);
  rrPath(c, -pw / 2, -ph / 2, pw, ph, 14);
  c.fillStyle = o.bg;
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = o.color;
  c.stroke();
  rrPath(c, -pw / 2 + 10, -ph / 2 + 10, pw - 20, ph - 20, 8);
  c.lineWidth = 2;
  c.strokeStyle = rgba(o.color, 0.65);
  c.stroke();
  text(c, label, 0, 2, { size, font: HEAD, weight: "900", color: o.color, letterSpacing: ls });
  c.restore();
}

/** Real archival photo/document as a taped military-dossier print that slides in */
function realCard(
  c: Ctx2D,
  img: HTMLImageElement | undefined,
  o: {
    cx: number;
    cy: number;
    w: number;
    h: number;
    rot: number;
    t: number;
    t0: number;
    tag: string;
    caption: string;
    from: -1 | 1;
    capSize?: number;
    sepia?: number;
  },
) {
  const dt = o.t - o.t0;
  if (dt < 0) return;
  const k = easeOut(dt / 0.5);
  const pad = 14;
  const capH = 48;
  const pw = o.w + pad * 2;
  const ph = o.h + pad + capH;
  c.save();
  c.globalAlpha *= smooth(dt / 0.18);
  c.translate(o.cx + (1 - k) * 420 * o.from, o.cy + Math.sin(o.t * 1.3) * 3.5);
  c.rotate(o.rot + (1 - k) * 0.22 * o.from);
  const pop = 1 + 0.045 * Math.exp(-dt * 6) * Math.sin(dt * 18);
  c.scale(pop, pop);
  c.shadowColor = "rgba(0,0,0,0.68)";
  c.shadowBlur = 36;
  c.shadowOffsetY = 14;
  rrPath(c, -pw / 2, -ph / 2, pw, ph, 6);
  c.fillStyle = "#f4ecd8";
  c.fill();
  noShadow(c);
  const py = -ph / 2 + pad;
  c.save();
  c.beginPath();
  c.rect(-o.w / 2, py, o.w, o.h);
  c.clip();
  if (img && img.naturalWidth) {
    const z = 1.01 + 0.045 * clamp(dt / 5);
    const sc = Math.max(o.w / img.naturalWidth, o.h / img.naturalHeight) * z;
    const dw = img.naturalWidth * sc;
    const dh = img.naturalHeight * sc;
    const sep = o.sepia ?? 0.18;
    c.filter = `sepia(${sep}) contrast(1.06)`;
    c.drawImage(img, -dw / 2, py + o.h / 2 - dh / 2, dw, dh);
    c.filter = "none";
  } else {
    c.fillStyle = "#2b2620";
    c.fillRect(-o.w / 2, py, o.w, o.h);
  }
  c.restore();
  c.lineWidth = 1.5;
  c.strokeStyle = "rgba(60,45,25,0.35)";
  c.strokeRect(-o.w / 2, py, o.w, o.h);
  text(c, o.caption, 0, ph / 2 - capH / 2 + 1, {
    size: o.capSize ?? 18,
    font: MONO,
    weight: "700",
    color: "#3b2f1e",
  });
  // red archival evidence tab
  const tw = measure(c, o.tag, 18, HEAD, "900", 1.3) + 28;
  rrPath(c, -pw / 2 - 10, -ph / 2 - 17, tw, 35, 6);
  c.fillStyle = "#dc2626";
  c.fill();
  text(c, o.tag, -pw / 2 - 10 + tw / 2, -ph / 2 + 1, {
    size: 18,
    font: HEAD,
    weight: "900",
    color: "#ffffff",
    letterSpacing: 1.3,
  });
  // vintage masking tape corner
  c.save();
  c.translate(pw / 2 - 54, -ph / 2 - 2);
  c.rotate(0.12);
  c.fillStyle = "rgba(255, 240, 190, 0.62)";
  c.fillRect(-38, -12, 76, 24);
  c.restore();
  c.restore();
}

/** Stylized WWII rifle silhouette with an animated crimson prohibition slash */
function noWeaponBadge(c: Ctx2D, cx: number, cy: number, t: number, t0: number) {
  const dt = t - t0;
  if (dt < 0) return;
  const sc = easeBack(dt / 0.38);
  c.save();
  c.globalAlpha *= smooth(dt / 0.16);
  c.translate(cx, cy);
  c.scale(sc, sc);

  // Dark glass card
  rrPath(c, -165, -145, 330, 290, 24);
  c.fillStyle = "rgba(8, 12, 24, 0.84)";
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = "rgba(248, 113, 113, 0.55)";
  c.stroke();

  // Circle & rifle icon
  const r = 74;
  const oy = -26;
  c.save();
  c.translate(0, oy);
  c.rotate(-0.35);
  c.fillStyle = "#e2e8f0";
  // Stock + body + barrel
  c.beginPath();
  c.moveTo(-78, 12);
  c.lineTo(-42, -4);
  c.lineTo(30, -4);
  c.lineTo(30, 5);
  c.lineTo(-36, 9);
  c.lineTo(-74, 24);
  c.closePath();
  c.fill();
  c.fillRect(28, -3, 56, 4);
  c.fillRect(-10, 5, 14, 11);
  c.restore();

  // Red prohibition ring + animated diagonal slash
  const slashK = easeOut((dt - 0.15) / 0.28);
  c.strokeStyle = "#ef4444";
  c.lineWidth = 10;
  c.beginPath();
  c.arc(0, oy, r, 0, Math.PI * 2 * clamp(dt / 0.3));
  c.stroke();
  if (slashK > 0.02) {
    c.lineCap = "round";
    c.beginPath();
    const x1 = -r * 0.7;
    const y1 = oy - r * 0.7;
    const x2 = lerp(x1, r * 0.7, slashK);
    const y2 = lerp(y1, oy + r * 0.7, slashK);
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }

  text(c, "NO WEAPON", 0, 84, { size: 28, font: HEAD, weight: "900", color: "#fecaca", letterSpacing: 2 });
  text(c, "MEDIC ONLY", 0, 118, { size: 20, font: MONO, weight: "700", color: "#fde68a", letterSpacing: 1.5 });
  c.restore();
}

/** Graceful white seabird / dove silhouette gliding across the sunrise sky */
function glidingBird(c: Ctx2D, x: number, y: number, sz: number, flap: number, alpha: number) {
  if (alpha <= 0.02) return;
  const wy = Math.sin(flap) * sz * 0.42;
  c.save();
  c.globalAlpha *= alpha;
  c.strokeStyle = "#fffdf7";
  c.lineWidth = Math.max(2.2, sz * 0.13);
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(x - sz, y - wy);
  c.quadraticCurveTo(x - sz * 0.4, y - sz * 0.28, x, y);
  c.quadraticCurveTo(x + sz * 0.4, y - sz * 0.28, x + sz, y - wy);
  c.stroke();
  c.restore();
}

/** Glowing CTA pill: FOLLOW FOR MORE TRUE STORIES */
function ctaPill(c: Ctx2D, t: number, tFollow: number, py: number) {
  if (t < tFollow - 0.12) return;
  const dt = t - (tFollow - 0.12);
  const sc = easeBack(dt / 0.48) * (1 + 0.025 * Math.sin(dt * 6));
  const label = "FOLLOW FOR MORE TRUE STORIES";
  const fSize = 35;
  const ls = 1.5;
  const tw = measure(c, label, fSize, HEAD, "900", ls);
  const pw = tw + 92;
  const ph = 90;
  c.save();
  c.translate(W / 2, py);
  c.scale(sc, sc);
  c.shadowColor = "rgba(249, 115, 22, 0.55)";
  c.shadowBlur = 32;
  c.shadowOffsetY = 8;
  const g = c.createLinearGradient(-pw / 2, 0, pw / 2, 0);
  g.addColorStop(0, "#fbbf24");
  g.addColorStop(0.55, "#f97316");
  g.addColorStop(1, "#f43f5e");
  rrPath(c, -pw / 2, -ph / 2, pw, ph, ph / 2);
  c.fillStyle = g;
  c.fill();
  noShadow(c);
  c.lineWidth = 2.5;
  c.strokeStyle = "rgba(255, 255, 255, 0.68)";
  c.stroke();
  c.restore();
  text(c, label, W / 2, py + 1, {
    size: fSize,
    font: HEAD,
    weight: "900",
    color: "#ffffff",
    stroke: "rgba(30, 10, 10, 0.45)",
    strokeW: 5,
    letterSpacing: ls,
    scale: sc,
  });
  const bob = Math.sin(dt * 6) * 8;
  c.save();
  c.globalAlpha = smooth(dt / 0.35) * 0.9;
  c.strokeStyle = "#fde68a";
  c.lineWidth = 6;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(W / 2 - 22, py + 74 + bob);
  c.lineTo(W / 2, py + 96 + bob);
  c.lineTo(W / 2 + 22, py + 74 + bob);
  c.stroke();
  c.restore();
}

// ─────────────────────────────────── SHOTS ───────────────────────────────────

// 1 — HOOK (0.0–5.26s): Doss on the cliff edge with rope + 0 WEAPONS -> 75 SAVED
export function shotHook({ c, img, t, p, cue }: ShotFrame) {
  const tWeap = cue("weapon", 2.72);
  const t75 = cue("seventy", 3.83);
  const hit1 = t >= tWeap ? Math.exp(-(t - tWeap) * 4.2) : 0;
  const hit2 = t >= t75 ? Math.exp(-(t - t75) * 3.8) : 0;
  const shake = hit1 * 10 + hit2 * 13;

  const cam = {
    scale: lerp(1.05, 1.18, easeOut(p)) + (hit1 + hit2) * 0.018,
    x: lerp(-12, 12, p) + Math.sin(t * 73) * shake,
    y: lerp(18, -24, p) + Math.cos(t * 59) * shake * 0.7,
    rot: lerp(-0.005, 0.005, p),
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    // Fiery battle horizon glow & drifting cliff mist
    glow(c, 920, 960, 460, "#ff9e3d", 0.3 + 0.06 * Math.sin(t * 2.1));
    glow(c, 160, 1020, 320, "#fb7185", 0.22 + 0.06 * Math.sin(t * 3.1));
    smokeTrail(c, t, 880, 1340, { vx: -55, vy: -95, count: 12, seed: 7, size: 78, color: "#cbd5e1", alpha: 0.22, life: 3.0 });
    // Subtle heroic pulse on Doss's medic helmet cross
    sonarPulse(c, 505, 760, t, { period: 1.9, maxR: 130, color: "#fde047", alpha: 0.34, rings: 1 });
  });

  motes(c, t, { count: 34, seed: 13, color: "#fb923c", vx: 26, vy: -64, minR: 1.5, maxR: 4.2, alpha: 0.55, soft: true, composite: "screen" });

  topScrim(c, 500, 0.62, "10, 12, 24");
  hudPill(c, "TRUE STORY  •  OKINAWA, 1945", W / 2, 142, {
    size: 25,
    alpha: smooth(t / 0.4),
    dot: "#ef4444",
    accent: "#fef3c7",
    border: "rgba(251, 191, 36, 0.5)",
  });

  // Stage A: "0 WEAPONS" stamp on "weapon"
  if (t >= tWeap - 0.15 && t < t75 - 0.08) {
    const dt = t - (tWeap - 0.15);
    text(c, "0 WEAPONS", W / 2, 295, {
      size: 128,
      font: DISPLAY,
      weight: "400",
      color: "#fca5a5",
      stroke: "rgba(18, 6, 8, 0.92)",
      strokeW: 14,
      shadowColor: "rgba(239, 68, 68, 0.55)",
      shadowBlur: 32,
      scale: easeBack(dt / 0.32),
      letterSpacing: 5,
    });
  }

  // Stage B: Radiant "75 LIVES SAVED" counter on "seventy-five"
  if (t >= t75 - 0.08) {
    const dt = t - (t75 - 0.08);
    const n = Math.round(75 * easeOut(dt / 0.55));
    text(c, `${n} LIVES SAVED`, W / 2, 295, {
      size: 124,
      font: DISPLAY,
      weight: "400",
      color: "#fde047",
      stroke: "rgba(16, 10, 4, 0.92)",
      strokeW: 14,
      shadowColor: "rgba(251, 191, 36, 0.62)",
      shadowBlur: 36,
      scale: easeBack(dt / 0.36),
      letterSpacing: 4,
    });
    hudPill(c, "SINGLE-HANDEDLY  •  UNDER FIRE", W / 2, 418, {
      size: 24,
      alpha: smooth((dt - 0.15) / 0.3),
      dot: "#4ade80",
      accent: "#dcfce7",
      bg: "rgba(6, 28, 22, 0.84)",
      border: "rgba(74, 222, 128, 0.55)",
    });
  }
}

// 2 — THE VOW (5.26–10.88s): Barracks Bible + REAL 1942 Doss Portrait + No-Weapon Badge
export function shotVow({ c, img, t, p, cue, images }: ShotFrame) {
  const tDoss = cue("doss", 2.42);
  const tGun = cue("gun", 3.82);

  const cam = {
    scale: lerp(1.04, 1.15, easeInOut(p)),
    x: lerp(-10, 10, p),
    y: lerp(8, -16, p),
    rot: 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    const sway = Math.sin(t * 1.9) * 0.03;
    const fl = 0.9 + 0.1 * Math.sin(t * 4.2);
    glow(c, 748, 558, 230, "#ffe49e", 0.52 * fl);
    c.save();
    c.filter = "blur(18px)";
    beamCone(c, 748, 575, { angle: Math.PI * 0.58 + sway, spread: 0.34, length: 1050, color: "#ffe29a", alpha: 0.14 * fl, coreAlpha: 0.24 * fl });
    c.restore();
    glow(c, 640, 1230, 180, "#fde68a", 0.18);
  });

  motes(c, t, { count: 24, seed: 23, color: "#fde68a", vx: 8, vy: -12, minR: 1.4, maxR: 3.8, alpha: 0.34, yMin: 400, yMax: 1500, soft: true, composite: "screen" });
  vignette(c, 0.38, "#050712", 0.34);

  topScrim(c, 360, 0.58);
  hudPill(c, '1942  •  "CONSCIENTIOUS COOPERATOR"', W / 2, 138, {
    size: 23,
    alpha: smooth(t / 0.4),
    dot: "#fbbf24",
    accent: "#fef3c7",
    bg: "rgba(22, 14, 6, 0.82)",
    border: "rgba(251, 191, 36, 0.5)",
  });

  // Real U.S. Army portrait of Desmond Doss on the upper-left
  realCard(c, images["real:portrait"], {
    cx: 285,
    cy: 395,
    w: 300,
    h: 356,
    rot: -0.04,
    t,
    t0: Math.max(0.25, tDoss - 1.4),
    tag: "REAL U.S. ARMY PHOTO",
    caption: "PFC DESMOND T. DOSS",
    from: -1,
    capSize: 18,
  });

  // Animated crossed-out rifle badge on the upper-right
  noWeaponBadge(c, 800, 395, t, Math.max(0.8, tGun - 1.1));
}

// 3 — SCALING HACKSAW RIDGE (10.88–16.68s): 400-ft cargo net + Live Altimeter + REAL cliff photo
export function shotClimb({ c, img, t, p, cue, images }: ShotFrame) {
  const t400 = cue("four", 2.97);
  const tHack = cue("hacksaw", 4.69);

  const cam = {
    scale: lerp(1.06, 1.18, easeInOut(p)),
    x: lerp(8, -8, p),
    y: lerp(42, -46, easeInOut(p)),
    rot: lerp(-0.008, 0.008, p),
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    lightRays(c, 420, 120, t, { count: 7, baseAngle: Math.PI * 0.48, spread: 0.48, length: 1400, color: "#fff1c2", alpha: 0.16, seed: 31 });
    smokeTrail(c, t, 180, 1080, { vx: 90, vy: -35, count: 10, seed: 37, size: 88, color: "#e2e8f0", alpha: 0.2, life: 3.4 });
  });
  windStreaks(c, t, { count: 18, seed: 41, angle: -0.25, speed: 680, alpha: 0.14, color: "#f1f5f9" });

  topScrim(c, 340, 0.56, "8, 14, 28");
  hudPill(c, "MAY 1945  •  MAEDA ESCARPMENT", W / 2, 138, {
    size: 24,
    alpha: smooth(t / 0.4),
    dot: "#38bdf8",
    accent: "#e0f2fe",
    bg: "rgba(6, 18, 34, 0.82)",
    border: "rgba(56, 189, 248, 0.48)",
  });

  // Real photo of the actual jagged Hacksaw Ridge cliff on Okinawa (upper-left)
  realCard(c, images["real:ridge"], {
    cx: 270,
    cy: 410,
    w: 285,
    h: 350,
    rot: -0.04,
    t,
    t0: 0.35,
    tag: "ACTUAL CLIFF",
    caption: "HACKSAW RIDGE, OKINAWA",
    from: -1,
    capSize: 17,
    sepia: 0.08,
  });

  // Live Vertical 400-FT Cliff Elevation Gauge along the right side
  const gA = smooth((t - 0.25) / 0.4);
  const gx = 965;
  const gyTop = 270;
  const gyBot = 1090;
  const gh = gyBot - gyTop;
  const climbU = easeInOut(clamp((t - 0.3) / Math.max(2.0, t400 + 1.2)));
  const elev = Math.round(400 * climbU);

  c.save();
  c.globalAlpha = gA;
  rrPath(c, gx - 52, gyTop - 36, 92, gh + 72, 22);
  c.fillStyle = "rgba(6, 12, 24, 0.72)";
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = "rgba(148, 163, 184, 0.35)";
  c.stroke();

  // Track + rising golden fill
  rrPath(c, gx - 5, gyTop, 10, gh, 5);
  c.fillStyle = "rgba(255,255,255,0.16)";
  c.fill();
  const fillH = Math.max(12, gh * climbU);
  rrPath(c, gx - 5, gyBot - fillH, 10, fillH, 5);
  const gg = c.createLinearGradient(0, gyBot, 0, gyTop);
  gg.addColorStop(0, "#38bdf8");
  gg.addColorStop(1, "#fbbf24");
  c.fillStyle = gg;
  c.fill();

  for (let i = 0; i <= 4; i++) {
    const ty = gyBot - (gh * i) / 4;
    c.strokeStyle = "rgba(255,255,255,0.5)";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(gx - 22, ty);
    c.lineTo(gx - 10, ty);
    c.stroke();
  }
  const my = gyBot - fillH;
  medicCross(c, gx, my, 18, 1);

  // Floating altitude callout pill next to marker
  rrPath(c, gx - 238, my - 26, 172, 52, 14);
  c.fillStyle = "rgba(8, 16, 30, 0.9)";
  c.fill();
  c.strokeStyle = "#fbbf24";
  c.lineWidth = 2;
  c.stroke();
  text(c, `${elev} FT`, gx - 152, my + 1, { size: 30, font: MONO, weight: "700", color: "#fde047" });
  c.restore();

  rubberStamp(c, "HACKSAW RIDGE", 510, 680, {
    color: "#ef4444",
    bg: "rgba(48, 6, 8, 0.82)",
    rot: -0.05,
    t,
    t0: tHack - 0.15,
    size: 56,
  });
}

// 4 — AMBUSH & RETREAT (16.68–22.36s): Retreat diagram + REAL 1945 Doss Okinawa photo
export function shotRetreat({ c, img, t, p, cue, images }: ShotFrame) {
  const tFire = cue("fire", 0.42);
  const tStrand = cue("stranded", 4.46);
  const after = t - tFire;
  const shake = after >= 0 ? 22 * Math.exp(-after * 2.8) + 2 : 3;

  const cam = {
    scale: lerp(1.05, 1.17, easeInOut(p)),
    x: lerp(-12, 12, p) + Math.sin(t * 83) * shake,
    y: lerp(8, -14, p) + Math.cos(t * 67) * shake * 0.7,
    rot: lerp(-0.006, 0.006, p),
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    const fl = 0.82 + 0.18 * Math.sin(t * 13);
    glow(c, 815, 790, 380, "#ff7b1c", 0.44 * fl);
    glow(c, 220, 810, 260, "#fb923c", 0.34 * fl);
    burst(c, 815, 790, tFire, t, {
      count: 42,
      seed: 51,
      speed: 680,
      gravity: 420,
      life: 1.3,
      size: 8.5,
      colors: ["#fff3b0", "#ff9f2e", "#ff4d2e"],
      angle: -Math.PI * 0.55,
      spread: 1.6,
      streak: true,
      composite: "screen",
    });
  });
  motes(c, t, { count: 36, seed: 57, color: "#fb923c", vx: -30, vy: -75, minR: 1.5, maxR: 4.2, alpha: 0.55, soft: true, composite: "screen" });
  vignette(c, 0.38, "#2a0808", 0.32);

  topScrim(c, 340, 0.6);
  hudPill(c, "MAY 5, 1945  •  HEAVY COUNTERATTACK", W / 2, 138, {
    size: 24,
    alpha: smooth(t / 0.4),
    dot: "#ef4444",
    accent: "#fecaca",
    bg: "rgba(56, 10, 12, 0.84)",
    border: "rgba(248, 113, 113, 0.55)",
  });

  // Left Card: Tactical Retreat vs Doss Stays Alone diagram
  const cardA = smooth((t - 0.3) / 0.4);
  c.save();
  c.globalAlpha = cardA;
  const lx = 58;
  const ly = 212;
  const lw = 480;
  const lh = 330;
  rrPath(c, lx, ly, lw, lh, 22);
  c.fillStyle = "rgba(8, 12, 24, 0.86)";
  c.fill();
  c.lineWidth = 1.6;
  c.strokeStyle = "rgba(248, 113, 113, 0.5)";
  c.stroke();

  text(c, "RIDGE SUMMIT", lx + lw / 2, ly + 36, { size: 20, font: MONO, weight: "700", color: "#fca5a5", letterSpacing: 1.5 });
  // Cliff ledge line
  c.strokeStyle = "#94a3b8";
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(lx + 40, ly + 115);
  c.lineTo(lx + lw - 90, ly + 115);
  c.lineTo(lx + lw - 90, ly + lh - 34);
  c.stroke();

  // Pulsing lone Doss medic cross staying on the summit!
  sonarPulse(c, lx + 165, ly + 84, t, { period: 1.4, maxR: 58, color: "#4ade80", alpha: 0.65, rings: 2 });
  medicCross(c, lx + 165, ly + 84, 20, 1);
  text(c, "DOSS STAYS", lx + 165, ly + 148, { size: 20, font: HEAD, weight: "900", color: "#86efac", letterSpacing: 1 });
  if (t >= tStrand - 1.2) {
    text(c, "~75 WOUNDED", lx + 165, ly + 180, { size: 19, font: MONO, weight: "700", color: "#fde047" });
  }

  // Animated retreating dots sliding down the cliff wall on the right of the card
  for (let i = 0; i < 5; i++) {
    const ph = ((t * 0.55 + i * 0.2) % 1 + 1) % 1;
    const dy = lerp(ly + 125, ly + lh - 46, ph);
    c.fillStyle = rgba("#94a3b8", Math.sin(ph * Math.PI) * 0.9);
    c.beginPath();
    c.arc(lx + lw - 62, dy, 7, 0, Math.PI * 2);
    c.fill();
  }
  text(c, "RETREAT ↓", lx + lw - 165, ly + 265, { size: 20, font: MONO, weight: "700", color: "#cbd5e1" });
  c.restore();

  // Right Card: Real 1945 photo of Desmond Doss on Okinawa with his medic bag!
  realCard(c, images["real:okinawa"], {
    cx: 805,
    cy: 390,
    w: 270,
    h: 350,
    rot: 0.04,
    t,
    t0: 0.55,
    tag: "OKINAWA, 1945",
    caption: "DOSS & MEDIC BAG",
    from: 1,
    capSize: 17,
  });
}

// 5 — "ONE MORE" PRAYER (22.36–28.90s): Heavenly flare beam + illuminated quote card
export function shotPrayer({ c, img, t, p, cue }: ShotFrame) {
  const tLord = cue("lord", 4.54);
  const tMore = cue("more", 6.01);

  const cam = {
    scale: lerp(1.04, 1.16, easeInOut(p)),
    x: lerp(-8, 8, p),
    y: lerp(12, -16, p),
    rot: 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    const breath = 0.86 + 0.14 * Math.sin(t * 2.0);
    glow(c, 825, 285, 260, "#fff3c4", 0.62 * breath);
    c.save();
    c.filter = "blur(16px)";
    beamCone(c, 825, 285, { angle: Math.PI * 0.68, spread: 0.24, length: 1280, color: "#ffe29a", alpha: 0.2 * breath, coreAlpha: 0.34 * breath });
    c.restore();
    glow(c, 395, 1020, 260, "#fde68a", 0.16 + (t >= tLord - 0.2 ? 0.12 : 0));
  });

  motes(c, t, { count: 36, seed: 67, color: "#fff3c4", vx: -10, vy: -22, minR: 1.6, maxR: 5.0, alpha: 0.44, soft: true, composite: "screen" });
  vignette(c, 0.44, "#030612", 0.34);

  topScrim(c, 420, 0.56);
  hudPill(c, "NIGHT OF MAY 5  •  ALONE IN NO-MAN'S-LAND", W / 2, 142, {
    size: 22,
    alpha: smooth(t / 0.4),
    dot: "#fde047",
    accent: "#fef3c7",
    bg: "rgba(12, 16, 30, 0.82)",
    border: "rgba(253, 224, 71, 0.48)",
  });

  // Illuminated Prayer Quote Card appearing as Doss whispers his prayer
  const qStart = Math.max(0.8, tLord - 0.55);
  if (t >= qStart) {
    const dt = t - qStart;
    const sc = easeBack(dt / 0.42);
    c.save();
    c.globalAlpha = smooth(dt / 0.25);
    c.translate(W / 2, 340);
    c.scale(sc, sc);
    rrPath(c, -430, -108, 860, 216, 28);
    c.fillStyle = "rgba(8, 14, 28, 0.82)";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "rgba(253, 224, 71, 0.6)";
    c.stroke();

    text(c, "HIS WHISPERED PRAYER AFTER EVERY RESCUE:", 0, -56, {
      size: 20,
      font: MONO,
      weight: "700",
      color: "#93c5fd",
      letterSpacing: 1.5,
    });
    const highlightOneMore = t >= tMore - 0.35;
    text(c, "“LORD, HELP ME GET ONE MORE.”", 0, 24, {
      size: 46,
      font: DISPLAY,
      weight: "400",
      color: highlightOneMore ? "#fde047" : "#ffffff",
      shadowColor: "rgba(251, 191, 36, 0.55)",
      shadowBlur: highlightOneMore ? 28 : 12,
      letterSpacing: 3,
    });
    c.restore();
  }
}

// 6 — DOUBLE BOWLINE ROPE DESCENT (28.90–35.14s): Cliff lowering + REAL Maeda cliff photo!
export function shotRope({ c, img, t, p, cue, images }: ShotFrame) {
  const tKnot = cue("knot", 1.79);
  const tLow = cue("lowers", 3.26);

  const cam = {
    scale: lerp(1.05, 1.16, easeInOut(p)),
    x: lerp(-8, 10, p),
    y: lerp(-18, 22, easeInOut(p)),
    rot: 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    glow(c, 845, 315, 220, "#ffd27a", 0.38);
    glow(c, 420, 1680, 260, "#fbbf24", 0.24);
    // Subtle tension shimmer along the taut rope between stump & lowered soldier
    sparkles(c, t, { x0: 290, y0: 420, x1: 480, y1: 1220, count: 18, seed: 73, color: "#fef3c7", alpha: 0.55 });
  });

  // Note: Doss & tree stump are in upper-left [x: 40..510, y: 110..820]!
  // So we keep the upper-left clear of cards and place our Real Maeda Photo + Rope Schematic cleanly on the RIGHT [x: 540..1030]!
  hudPill(c, "DOUBLE BOWLINE KNOT", 775, 138, {
    size: 23,
    alpha: smooth(t / 0.4),
    dot: "#fbbf24",
    accent: "#fef3c7",
    bg: "rgba(18, 14, 8, 0.84)",
    border: "rgba(251, 191, 36, 0.52)",
  });

  // THE ICONIC REAL MAY 1945 PHOTO of Doss standing atop Hacksaw Ridge with the rope!
  realCard(c, images["real:maeda"], {
    cx: 785,
    cy: 435,
    w: 330,
    h: 414,
    rot: 0.035,
    t,
    t0: Math.max(0.25, tKnot - 1.2),
    tag: "REAL PHOTO, MAY 1945",
    caption: "DOSS ATOP HACKSAW RIDGE",
    from: 1,
    capSize: 17,
  });

  // Animated Rope-Sling Descent Mini-Tracker below the photo on the right
  if (t >= tLow - 0.8) {
    const dt = t - (tLow - 0.8);
    const a = smooth(dt / 0.35);
    const bx = 595;
    const by = 715;
    const bw = 380;
    const bh = 250;
    c.save();
    c.globalAlpha = a;
    rrPath(c, bx, by, bw, bh, 22);
    c.fillStyle = "rgba(6, 12, 24, 0.86)";
    c.fill();
    c.lineWidth = 1.6;
    c.strokeStyle = "rgba(74, 222, 128, 0.52)";
    c.stroke();

    text(c, "LOWERED ONE BY ONE", bx + bw / 2, by + 36, { size: 19, font: MONO, weight: "700", color: "#86efac", letterSpacing: 1.2 });

    // Animated rope + descending medic cross icon
    const cyc = (dt * 0.75) % 1;
    const rx = bx + 92;
    const ry0 = by + 72;
    const ry1 = by + bh - 34;
    const curY = lerp(ry0, ry1, easeInOut(cyc));
    c.strokeStyle = "#fde68a";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(rx, ry0);
    c.lineTo(rx, curY);
    c.stroke();
    medicCross(c, rx, curY, 17, 1);

    const rescued = Math.min(75, Math.max(1, Math.round(lerp(1, 58, clamp(dt / 3.2)))));
    text(c, `#${rescued}`, bx + 250, by + 132, { size: 74, font: DISPLAY, weight: "400", color: "#ffffff", letterSpacing: 2 });
    text(c, "TO SAFETY ↓", bx + 250, by + 196, { size: 20, font: MONO, weight: "700", color: "#fde047" });
    c.restore();
  }
}

// 7 — DAWN OF 75 MIRACLES (35.14–41.22s): Exhausted sunrise + 75-Icon Rescue Matrix!
export function shotDawn({ c, img, t, p, cue }: ShotFrame) {
  const tDawn = cue("dawn", 3.1);
  const t75 = cue("seventy", 4.33);

  const cam = {
    scale: lerp(1.04, 1.15, easeInOut(p)),
    x: lerp(-10, 10, p),
    y: lerp(10, -14, p),
    rot: 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    lightRays(c, 1050, 620, t, { count: 10, baseAngle: Math.PI * 0.78, spread: 0.68, length: 1550, color: "#ffe08a", alpha: 0.16, seed: 83 });
    glow(c, 980, 660, 480, "#ffeaad", 0.32 + 0.06 * Math.sin(t * 1.4));
  });
  motes(c, t, { count: 34, seed: 89, color: "#ffe28a", vx: -14, vy: -24, minR: 1.8, maxR: 6.0, alpha: 0.42, soft: true, composite: "screen" });

  // Showpiece 75-Icon Rescue Matrix Card in the generous upper sunrise sky
  const hudA = smooth(t / 0.4);
  const cw = 880;
  const ch = 350;
  const cx = (W - cw) / 2;
  const cy = 205;

  const fillProg = easeOut(clamp((t - 0.25) / Math.max(2.4, t75)));
  const litCount = Math.min(75, Math.round(75 * fillProg));

  c.save();
  c.globalAlpha = hudA;
  rrPath(c, cx, cy, cw, ch, 26);
  c.fillStyle = "rgba(8, 14, 28, 0.82)";
  c.fill();
  c.lineWidth = 1.8;
  c.strokeStyle = litCount >= 75 ? "rgba(74, 222, 128, 0.65)" : "rgba(251, 191, 36, 0.5)";
  c.stroke();

  text(c, "12 STRAIGHT HOURS  •  1 MAN EVERY ~10 MIN", cx + 34, cy + 44, {
    size: 20,
    font: MONO,
    weight: "700",
    color: "#93c5fd",
    align: "left",
    letterSpacing: 1.2,
  });
  text(c, `${litCount} / 75 SAVED`, cx + cw - 34, cy + 44, {
    size: 25,
    font: MONO,
    weight: "700",
    color: litCount >= 75 ? "#4ade80" : "#fde047",
    align: "right",
  });

  // 15 columns × 5 rows = 75 rescued soldiers!
  const cols = 15;
  const gapX = (cw - 96) / (cols - 1);
  const gapY = 46;
  for (let i = 0; i < 75; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ix = cx + 48 + col * gapX;
    const iy = cy + 102 + row * gapY;
    const on = i < litCount;
    if (on) {
      medicCross(c, ix, iy, 13.5, 0.96);
    } else {
      c.fillStyle = "rgba(148, 163, 184, 0.22)";
      c.beginPath();
      c.arc(ix, iy, 7, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();

  hudPill(c, t >= tDawn - 0.3 ? "DAWN ON HACKSAW RIDGE  •  ALL ALONE" : "THROUGH THE ENTIRE NIGHT", W / 2, 138, {
    size: 24,
    alpha: hudA,
    dot: "#4ade80",
    accent: "#dcfce7",
    bg: "rgba(6, 26, 20, 0.84)",
    border: "rgba(74, 222, 128, 0.52)",
  });
}

// 8 — WOUNDED SACRIFICE (41.22–47.02s): Grenade blast + Gave up his own stretcher
export function shotSacrifice({ c, img, t, p, cue }: ShotFrame) {
  const tGren = cue("grenade", 0.98);
  const tStr = cue("stretcher", 4.4);
  const after = t - tGren;
  const shake = after >= 0 ? 28 * Math.exp(-after * 3.4) : 0;

  const cam = {
    scale: lerp(1.05, 1.17, easeInOut(p)) + (after >= 0 ? 0.03 * Math.exp(-after * 4.5) : 0),
    x: lerp(-10, 12, p) + Math.sin(t * 89) * shake,
    y: lerp(8, -14, p) + Math.cos(t * 73) * shake * 0.75,
    rot: after >= 0 ? Math.sin(t * 53) * 0.018 * Math.exp(-after * 3.4) : 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    lightRays(c, 920, 120, t, { count: 7, baseAngle: Math.PI * 0.68, spread: 0.45, length: 1400, color: "#ffe49e", alpha: 0.15, seed: 97 });
    burst(c, 260, 1280, tGren - 0.05, t, {
      count: 46,
      seed: 101,
      speed: 740,
      gravity: 560,
      life: 1.25,
      size: 8.5,
      colors: ["#fff3b0", "#fb923c", "#ef4444"],
      angle: -Math.PI * 0.4,
      spread: 1.5,
      streak: true,
      composite: "screen",
    });
  });

  if (after >= 0 && after < 0.34) {
    const f = 1 - after / 0.34;
    c.save();
    c.globalCompositeOperation = "screen";
    c.fillStyle = rgba("#ffedd5", f * f * 0.58);
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  topScrim(c, 480, 0.6, "14, 10, 10");
  hudPill(c, "MAY 21, 1945  •  OKINAWA", W / 2, 138, {
    size: 24,
    alpha: smooth(t / 0.4),
    dot: "#ef4444",
    accent: "#fecaca",
    bg: "rgba(56, 10, 12, 0.84)",
    border: "rgba(248, 113, 113, 0.55)",
  });

  // Animated 3-Step Sacrifice Card in the upper sky
  const steps = [
    { title: "17 SHRAPNEL PIECES", sub: "TREATED HIS OWN LEGS", at: Math.max(0.35, tGren) },
    { title: "GAVE UP STRETCHER", sub: "SAVED ANOTHER MAN FIRST", at: Math.max(1.8, tStr - 1.3) },
    { title: "CRAWLED 300 YARDS", sub: "WITH SHATTERED ARM", at: Math.max(3.1, tStr - 0.1) },
  ];
  steps.forEach((st, i) => {
    const dt = t - st.at;
    if (dt < 0) return;
    const k = easeBack(dt / 0.35);
    const sy = 238 + i * 108;
    c.save();
    c.globalAlpha = smooth(dt / 0.18);
    c.translate(W / 2, sy);
    c.scale(k, k);
    rrPath(c, -390, -42, 780, 84, 20);
    c.fillStyle = i === 1 ? "rgba(20, 42, 28, 0.88)" : "rgba(12, 16, 28, 0.85)";
    c.fill();
    c.lineWidth = 1.8;
    c.strokeStyle = i === 1 ? "rgba(74, 222, 128, 0.6)" : "rgba(251, 191, 36, 0.48)";
    c.stroke();
    medicCross(c, -332, 0, 20, 1);
    text(c, st.title, -290, -10, { size: 25, font: HEAD, weight: "900", color: "#ffffff", align: "left", letterSpacing: 1.2 });
    text(c, st.sub, -290, 19, { size: 18, font: MONO, weight: "700", color: i === 1 ? "#86efac" : "#fde68a", align: "left" });
    c.restore();
  });
}

// 9 — MEDAL OF HONOR (47.02–52.83s): White House + REAL Truman Award Photo + REAL Citation!
export function shotMedal({ c, img, t, p, cue, images }: ShotFrame) {
  const tMedal = cue("medal", 2.07);
  const tFirst = cue("first", 3.17);

  const cam = {
    scale: lerp(1.04, 1.15, easeInOut(p)),
    x: lerp(-8, 8, p),
    y: lerp(10, -12, p),
    rot: 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    lightRays(c, 80, 100, t, { count: 8, baseAngle: 0.62, spread: 0.5, length: 1500, color: "#ffe49e", alpha: 0.17, seed: 113 });
    // Sparkling golden glint on the Medal of Honor ribbon/star
    const gl = 0.65 + 0.35 * Math.sin(t * 5);
    glow(c, 695, 1185, 130, "#fde047", 0.42 * gl);
    sparkles(c, t, { x0: 620, y0: 1080, x1: 760, y1: 1290, count: 14, seed: 119, color: "#fffbeb", alpha: 0.75 });
  });

  motes(c, t, { count: 34, seed: 127, color: "#fde68a", vx: 12, vy: -22, minR: 1.8, maxR: 6.2, alpha: 0.44, soft: true, composite: "screen" });

  topScrim(c, 360, 0.56, "18, 12, 6");
  hudPill(c, "OCTOBER 12, 1945  •  THE WHITE HOUSE", W / 2, 138, {
    size: 24,
    alpha: smooth(t / 0.4),
    dot: "#fde047",
    accent: "#fef3c7",
    bg: "rgba(24, 14, 6, 0.84)",
    border: "rgba(253, 224, 71, 0.55)",
  });

  // 1) REAL Oct 12, 1945 White House photo of Truman pinning the Medal of Honor on Doss!
  realCard(c, images["real:truman"], {
    cx: 268,
    cy: 392,
    w: 325,
    h: 298,
    rot: -0.04,
    t,
    t0: 0.25,
    tag: "REAL PHOTO, 1945",
    caption: "TRUMAN & DOSS",
    from: -1,
    capSize: 18,
    sepia: 0.08,
  });

  // 2) REAL Official Medal of Honor Certificate with animated golden highlighter!
  const cert = images["real:cert"];
  const cT0 = Math.max(0.75, tMedal - 1.1);
  const dt = t - cT0;
  if (dt >= 0) {
    const k = easeOut(dt / 0.48);
    const cw = 460;
    const ch = 192;
    const pw = cw + 28;
    const ph = ch + 62;
    c.save();
    c.globalAlpha = smooth(dt / 0.18);
    c.translate(778 + (1 - k) * 420, 392 + Math.sin(t * 1.4) * 3.5);
    c.rotate(0.035 + (1 - k) * 0.2);
    c.shadowColor = "rgba(0,0,0,0.65)";
    c.shadowBlur = 34;
    c.shadowOffsetY = 12;
    rrPath(c, -pw / 2, -ph / 2, pw, ph, 6);
    c.fillStyle = "#f6efdc";
    c.fill();
    noShadow(c);

    const sx = -cw / 2;
    const sy = -ph / 2 + 14;
    if (cert && cert.naturalWidth) c.drawImage(cert, sx, sy, cw, ch);
    c.strokeStyle = "rgba(60,45,25,0.35)";
    c.lineWidth = 1.5;
    c.strokeRect(sx, sy, cw, ch);

    // Animated golden highlighter across "PRIVATE FIRST CLASS DESMOND T. DOSS"
    const hk = easeOut((dt - 0.35) / 0.55);
    if (hk > 0.02) {
      c.save();
      c.globalCompositeOperation = "multiply";
      c.fillStyle = "rgba(253, 224, 71, 0.85)";
      c.fillRect(sx + cw * 0.24, sy + ch * 0.65, cw * 0.52 * hk, ch * 0.14);
      c.restore();
    }

    text(c, "OFFICIAL MEDAL OF HONOR CITATION", 0, ph / 2 - 23, { size: 17, font: MONO, weight: "700", color: "#3b2f1e" });
    const tag = "REAL DOCUMENT";
    const tw = measure(c, tag, 18, HEAD, "900", 1.3) + 26;
    rrPath(c, -pw / 2 - 8, -ph / 2 - 16, tw, 34, 6);
    c.fillStyle = "#dc2626";
    c.fill();
    text(c, tag, -pw / 2 - 8 + tw / 2, -ph / 2 + 1, { size: 18, font: HEAD, weight: "900", color: "#ffffff", letterSpacing: 1.3 });
    c.restore();
  }

  rubberStamp(c, "1ST CONSCIENTIOUS OBJECTOR", W / 2, 628, {
    color: "#fde047",
    bg: "rgba(32, 18, 4, 0.86)",
    rot: -0.025,
    t,
    t0: tFirst - 0.15,
    size: 38,
  });
}

// 10 — IMMORTAL FINALE & CTA (52.83–59.84s): Peaceful cliff sunrise + 0 SHOTS / 75 SAVED + CTA
export function shotFinale({ c, img, t, p, cue }: ShotFrame) {
  const t75 = cue("seventy", 1.73);
  const tFollow = cue("follow", 3.59);

  const cam = {
    scale: lerp(1.13, 1.02, easeOut(p)),
    x: lerp(-8, 6, p),
    y: lerp(-16, 12, p),
    rot: 0,
  };
  drawPhoto(c, img, cam);

  withCamera(c, cam, () => {
    lightRays(c, 845, 760, t, { count: 11, baseAngle: -Math.PI * 0.62, spread: Math.PI * 1.05, length: 1500, color: "#ffe08a", alpha: 0.16, seed: 139 });
    glow(c, 845, 760, 480, "#ffeaad", 0.34 + 0.06 * Math.sin(t * 1.3));
    sparkles(c, t, { x0: 420, y0: 840, x1: 1050, y1: 1280, count: 38, seed: 149, color: "#fff5c2", alpha: 0.68 });
    // Gentle warm halo on the resting M1 medic helmet & Bible
    glow(c, 585, 1365, 240, "#ffe49e", 0.22);

    // Animated white seabirds gliding peacefully into the golden light
    for (let i = 0; i < 4; i++) {
      const bx = 560 + i * 95 + t * (28 + i * 6);
      const by = 640 - i * 55 - t * (16 + i * 3);
      glidingBird(c, bx, by, 22 - i * 2.5, t * 5.2 + i * 1.4, 0.78);
    }
  });

  motes(c, t, { count: 36, seed: 163, color: "#ffe28a", vx: 12, vy: -34, minR: 2, maxR: 7, alpha: 0.42, soft: true, composite: "screen" });

  topScrim(c, 790, 0.64, "10, 12, 28");

  // Monumental Dual Stat Hero Header: 0 BULLETS FIRED  |  75 LIVES SAVED
  const a1 = smooth((t - 0.12) / 0.4);
  text(c, "0 SHOTS  •  75 SAVED", W / 2, 268, {
    size: 114,
    font: DISPLAY,
    weight: "400",
    color: "#ffffff",
    stroke: "rgba(16, 10, 6, 0.88)",
    strokeW: 13,
    shadowColor: "rgba(251, 191, 36, 0.58)",
    shadowBlur: 34,
    alpha: a1,
    letterSpacing: 4,
    scale: lerp(0.9, 1, easeBack((t - 0.12) / 0.48)),
  });

  text(c, t >= t75 - 0.3 ? "CORPORAL DESMOND T. DOSS (1919–2006)" : "THE HERO OF HACKSAW RIDGE", W / 2, 390, {
    size: 36,
    font: HEAD,
    weight: "900",
    color: "#fde047",
    stroke: "rgba(14, 10, 6, 0.88)",
    strokeW: 9,
    alpha: smooth((t - 0.4) / 0.45),
    letterSpacing: 2.5,
  });

  ctaPill(c, t, tFollow, 548);
}
