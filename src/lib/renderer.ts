// Master 1080x1920 frame renderer:
// seamless cinematic transitions, subtle film grain & vignette,
// and viral YouTube Shorts dynamic word-by-word captions with customizable color themes.

import { H, HEAD, W, clamp, easeInOut, filmGrain, measure, text, vignette } from "./draw";
import type { Ctx, Shot, Story, TLChunk } from "./types";

const TRANSITION = 0.36; // snappy cinematic cut duration (seconds)
const CAPTION_Y = 1485; // lower-third safe zone above YouTube Shorts UI

/** Dramatic words highlighted in vivid accent colors when spoken */
const DANGER_WORDS = new Set([
  "deadliest", "battle", "weapon", "gun", "mocked", "fierce", "fire", "stranded",
  "smoke", "dark", "grenade", "shrapnel", "tore", "zero", "bullets",
]);
const HOPE_WORDS = new Set([
  "saved", "seventyfive", "doss", "hacksaw", "unarmed", "lord", "one", "more",
  "twelve", "dawn", "alive", "stretcher", "truman", "medal", "honor", "first",
  "follow", "true", "stories",
]);

const cleanWord = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export type CaptionTheme = "gold" | "cyan" | "green" | "orange";

export interface RenderOptions {
  showCaptions?: boolean;
  captionTheme?: CaptionTheme;
  captionScale?: number;
  showEffects?: boolean;
}

function drawShotLayer(
  c: Ctx,
  shot: Shot,
  images: Record<string, HTMLImageElement>,
  lt: number,
  gt: number,
) {
  const p = clamp(lt / Math.max(0.001, shot.dur));
  shot.draw({
    c,
    img: images[shot.id] ?? null,
    images,
    t: lt,
    d: shot.dur,
    p,
    gt,
    cue: (name, fallback = 0) => shot.cues[name] ?? fallback,
  });
}

function drawTransition(
  c: Ctx,
  prev: Shot,
  next: Shot,
  images: Record<string, HTMLImageElement>,
  lt: number,
  gt: number,
) {
  const k = easeInOut(lt / TRANSITION);
  switch (next.transition) {
    case "dissolve": {
      drawShotLayer(c, prev, images, prev.dur, gt);
      c.save();
      c.globalAlpha = k;
      drawShotLayer(c, next, images, lt, gt);
      c.restore();
      return;
    }
    case "zoom": {
      c.save();
      c.translate(W / 2, H / 2);
      c.scale(1 + 0.14 * k, 1 + 0.14 * k);
      c.translate(-W / 2, -H / 2);
      drawShotLayer(c, prev, images, prev.dur, gt);
      c.restore();
      c.save();
      c.globalAlpha = k;
      c.translate(W / 2, H / 2);
      const ns = 1.08 - 0.08 * k;
      c.scale(ns, ns);
      c.translate(-W / 2, -H / 2);
      drawShotLayer(c, next, images, lt, gt);
      c.restore();
      return;
    }
    case "whip": {
      const shift = W * k;
      c.save();
      c.translate(-shift, 0);
      drawShotLayer(c, prev, images, prev.dur, gt);
      c.restore();
      c.save();
      c.translate(W - shift, 0);
      drawShotLayer(c, next, images, lt, gt);
      c.restore();
      const seamAlpha = Math.sin(k * Math.PI) * 0.22;
      c.save();
      c.fillStyle = `rgba(255,255,255,${seamAlpha})`;
      c.fillRect(0, 0, W, H);
      c.restore();
      return;
    }
    case "flash": {
      if (lt < TRANSITION * 0.45) drawShotLayer(c, prev, images, prev.dur, gt);
      else drawShotLayer(c, next, images, lt, gt);
      c.save();
      c.globalAlpha = Math.sin(clamp(lt / TRANSITION) * Math.PI) * 0.55;
      c.fillStyle = "#fff8eb";
      c.fillRect(0, 0, W, H);
      c.restore();
      return;
    }
  }
}

/**
 * Viral-style dynamic word-by-word captions:
 * - Sits over a soft cinematic lower-third gradient scrim
 * - Bold Montserrat 900 uppercase with crisp outline & drop shadow
 * - Active spoken word pops with theme-controlled vibrant colors
 * - Auto-wraps to 2 balanced lines if a chunk is wide so text stays HUGE
 */
function drawCaptions(c: Ctx, chunks: TLChunk[], time: number, theme: CaptionTheme = "gold", scale = 1.0) {
  let ch: TLChunk | undefined;
  for (let i = 0; i < chunks.length; i++) {
    const cur = chunks[i];
    const next = chunks[i + 1];
    const endWindow = next ? Math.min(cur.end + 0.22, next.start - 0.02) : cur.end + 0.35;
    if (time >= cur.start - 0.04 && time <= Math.max(cur.end, endWindow)) {
      ch = cur;
      break;
    }
  }
  if (!ch) return;

  const scrim = c.createLinearGradient(0, 1220, 0, 1840);
  scrim.addColorStop(0, "rgba(0, 0, 0, 0)");
  scrim.addColorStop(0.45, "rgba(0, 0, 0, 0.5)");
  scrim.addColorStop(0.75, "rgba(0, 0, 0, 0.22)");
  scrim.addColorStop(1, "rgba(0, 0, 0, 0)");
  c.save();
  c.fillStyle = scrim;
  c.fillRect(0, 1220, W, 620);
  c.restore();

  const words = ch.words.map((w) => w.text.toUpperCase());
  const maxW = 860;

  let lines: number[][] = [words.map((_, i) => i)];
  let size = Math.round(86 * scale);
  const lineWidth = (idxs: number[], sz: number) => {
    const gap = sz * 0.34;
    return idxs.reduce((acc, idx, j) => acc + measure(c, words[idx], sz, HEAD, "900") + (j > 0 ? gap : 0), 0);
  };

  while (size > Math.round(64 * scale) && lineWidth(lines[0], size) > maxW) size -= 2;
  if (lineWidth(lines[0], size) > maxW && words.length >= 2) {
    const mid = Math.ceil(words.length / 2);
    lines = [words.slice(0, mid).map((_, i) => i), words.slice(mid).map((_, i) => i + mid)];
    size = Math.round(80 * scale);
    while (size > Math.round(56 * scale) && Math.max(lineWidth(lines[0], size), lineWidth(lines[1], size)) > maxW) {
      size -= 2;
    }
  }

  let active = 0;
  ch.words.forEach((w, i) => {
    if (time >= w.start - 0.025) active = i;
  });

  const enter = clamp((time - (ch.start - 0.04)) / 0.14);
  const chunkScale = 0.94 + 0.06 * easeInOut(enter);

  const lineH = size * 1.18;
  const startY = CAPTION_Y - ((lines.length - 1) * lineH) / 2;

  c.save();
  c.translate(W / 2, CAPTION_Y);
  c.scale(chunkScale, chunkScale);
  c.translate(-W / 2, -CAPTION_Y);

  lines.forEach((idxs, li) => {
    const y = startY + li * lineH;
    const gap = size * 0.34;
    const widths = idxs.map((idx) => measure(c, words[idx], size, HEAD, "900"));
    const total = widths.reduce((a, b) => a + b, 0) + gap * (idxs.length - 1);
    let x = W / 2 - total / 2;

    idxs.forEach((idx, j) => {
      const w = words[idx];
      const on = idx === active;
      const past = idx < active;
      const since = Math.max(0, time - ch!.words[idx].start);
      const pop = on ? 1 + 0.09 * Math.exp(-since * 11) : 1;
      const key = cleanWord(w);

      let color = past ? "#f8fafc" : "rgba(255, 255, 255, 0.86)";
      if (on) {
        if (DANGER_WORDS.has(key)) {
          color = "#FF6B4A";
        } else if (HOPE_WORDS.has(key)) {
          color = theme === "cyan" ? "#38BDF8" : "#4ADE80";
        } else {
          switch (theme) {
            case "cyan":
              color = "#38BDF8";
              break;
            case "green":
              color = "#4ADE80";
              break;
            case "orange":
              color = "#FB923C";
              break;
            case "gold":
            default:
              color = "#FFE14D";
              break;
          }
        }
      }

      text(c, w, x + widths[j] / 2, y, {
        size,
        font: HEAD,
        weight: "900",
        color,
        stroke: "#05070d",
        strokeW: size * 0.18,
        shadowColor: "rgba(0, 0, 0, 0.78)",
        shadowBlur: size * 0.28,
        shadowY: size * 0.08,
        scale: pop,
      });
      x += widths[j] + gap;
    });
  });
  c.restore();
}

/** Renders the complete 1080x1920 frame at `time` seconds */
export function renderFrame(
  c: Ctx,
  time: number,
  story: Story,
  images: Record<string, HTMLImageElement>,
  opts: RenderOptions = {},
) {
  const { shots, total } = story;
  const t = clamp(time, 0, total);
  let idx = shots.length - 1;
  for (let i = 0; i < shots.length; i++) {
    if (t < shots[i].end) {
      idx = i;
      break;
    }
  }
  const shot = shots[idx];
  const lt = Math.max(0, t - shot.start);

  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.direction = "ltr";
  c.fillStyle = "#05070f";
  c.fillRect(0, 0, W, H);

  if (idx > 0 && lt < TRANSITION) {
    drawTransition(c, shots[idx - 1], shot, images, lt, t);
  } else {
    drawShotLayer(c, shot, images, lt, t);
  }

  // Unified cinema vignette + subtle organic film grain across the whole story
  if (opts.showEffects !== false) {
    vignette(c, 0.42, "#02050e", 0.42);
    filmGrain(c, t, 0.2);
  }

  if (opts.showCaptions !== false) {
    drawCaptions(c, story.chunks, t, opts.captionTheme ?? "gold", opts.captionScale ?? 1.0);
  }

  // Ultra-sleek top progress bar
  c.fillStyle = "rgba(255, 255, 255, 0.16)";
  c.fillRect(0, 0, W, 8);
  const pg = c.createLinearGradient(0, 0, W, 0);
  pg.addColorStop(0, "#fbbf24");
  pg.addColorStop(0.5, "#f97316");
  pg.addColorStop(1, "#ef4444");
  c.fillStyle = pg;
  c.fillRect(0, 0, W * clamp(t / total), 8);

  // Frame 0 stays 100% vivid (instant viral hook & crisp thumbnail);
  // gentle fade-out only at the very tail for a clean ending.
  if (t > total - 0.28) {
    c.fillStyle = `rgba(0,0,0,${((t - (total - 0.28)) / 0.28) * 0.85})`;
    c.fillRect(0, 0, W, H);
  }

  c.restore();
}
