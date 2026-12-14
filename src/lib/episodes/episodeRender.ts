import { cuesToCaptionChunks } from "./production-core.mjs";
import { createEpisodeSceneSvgLayers, sceneSvgDataUrl, type EpisodeArtKind } from "./sceneArt.mjs";
import type { EpisodeProject, EpisodeSubtitleCue } from "./types";
import type { Shot, ShotFrame, Story } from "../types";

export interface EpisodeRenderData {
  story: Story;
  images: Record<string, HTMLImageElement>;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("A generated vector scene could not be loaded by this browser."));
    image.src = url;
  });
}

function paintImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement | undefined, scale: number, x: number, y: number) {
  if (!image) return;
  ctx.save();
  ctx.translate(540 + x, 960 + y);
  ctx.scale(scale, scale);
  ctx.drawImage(image, -540, -960, 1080, 1920);
  ctx.restore();
}

function drawAtmosphere(ctx: CanvasRenderingContext2D, kind: EpisodeArtKind, seed: number, time: number, colors: string[]) {
  const light = colors[2] ?? "#e8dfc8";
  const accent = colors[3] ?? "#c7794f";
  const ctxAlpha = ctx.globalAlpha;
  const count = kind === "archive" ? 30 : 48;
  for (let i = 0; i < count; i++) {
    const base = Math.abs(Math.sin((i + 1) * 91.73 + seed * 13.7));
    const phase = (time * (0.022 + (i % 5) * 0.006) + base) % 1;
    const x = (base * 1080 + Math.sin(time * 0.18 + i) * (kind === "maritime" ? 64 : 24) + 1080) % 1080;
    const y = (phase * 2050 + i * 31) % 2000 - 40;
    const radius = 2 + (i % 4) * 1.5;
    ctx.globalAlpha = ctxAlpha * (0.08 + 0.12 * (0.5 + Math.sin(time * 0.7 + i) * 0.5));
    ctx.fillStyle = kind === "mountain" ? light : (i % 7 === 0 ? accent : light);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === "maritime") {
    ctx.globalAlpha = ctxAlpha * 0.15;
    ctx.strokeStyle = light;
    ctx.lineWidth = 5;
    for (let row = 0; row < 5; row++) {
      const y = 1360 + row * 105;
      ctx.beginPath();
      for (let x = 0; x <= 1080; x += 24) {
        const py = y + Math.sin(x * 0.012 + time * (0.5 + row * 0.08) + row) * 14;
        if (x === 0) ctx.moveTo(x, py); else ctx.lineTo(x, py);
      }
      ctx.stroke();
    }
  }
  if (kind === "mountain" || kind === "landscape") {
    const fog = ctx.createLinearGradient(0, 1000, 0, 1800);
    fog.addColorStop(0, `${light}00`);
    fog.addColorStop(0.5, `${light}14`);
    fog.addColorStop(1, `${light}00`);
    ctx.globalAlpha = ctxAlpha * (0.55 + Math.sin(time * 0.17) * 0.08);
    ctx.fillStyle = fog;
    ctx.fillRect(-60 + Math.sin(time * 0.05) * 100, 1000, 1200, 800);
  }
  if (kind === "archive") {
    const beam = ctx.createLinearGradient(210, 180, 850, 1250);
    beam.addColorStop(0, `${light}00`);
    beam.addColorStop(0.5, `${light}16`);
    beam.addColorStop(1, `${light}00`);
    ctx.globalAlpha = ctxAlpha * (0.5 + Math.sin(time * 0.28) * 0.1);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(280, 180); ctx.lineTo(830, 180); ctx.lineTo(690, 1380); ctx.lineTo(390, 1380); ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = ctxAlpha;
}

function sceneDrawer(kind: EpisodeArtKind, seed: number, palette: string[]) {
  return (frame: ShotFrame) => {
    const { c, images, gt, p } = frame;
    const background = images[`${seed}:background`];
    const subject = images[`${seed}:subject`];
    const foreground = images[`${seed}:foreground`];
    const close = kind === "artifact" || kind === "archive";
    const zoom = (close ? 1.08 : 1.015) + 0.065 * (0.5 - 0.5 * Math.cos(Math.PI * p));
    const sway = Math.sin(gt * 0.23 + seed) * (kind === "maritime" ? 18 : 10);
    const rise = Math.sin(gt * 0.18 + seed * 0.7) * 9;
    paintImage(c, background, 1.035 + 0.02 * Math.sin(gt * 0.08), Math.sin(gt * 0.07 + seed) * 7, 0);
    paintImage(c, subject, zoom, sway, rise);
    paintImage(c, foreground, 1.1 + 0.035 * p, -sway * 1.45, Math.sin(gt * 0.35 + seed) * 10);
    drawAtmosphere(c, kind, seed, gt, palette);
    const glow = c.createRadialGradient(540, 770, 70, 540, 770, 870);
    glow.addColorStop(0, `${palette[2] ?? "#e8dfc8"}00`);
    glow.addColorStop(1, `${palette[2] ?? "#e8dfc8"}13`);
    c.fillStyle = glow;
    c.fillRect(0, 0, 1080, 1920);
  };
}

export async function buildEpisodeRenderData(episode: EpisodeProject, sceneDurations: number[], subtitleCues: EpisodeSubtitleCue[]): Promise<EpisodeRenderData> {
  if (!episode.scenes.length || episode.scenes.length !== sceneDurations.length) throw new Error("This episode needs an accepted script and a duration for every scene before preview.");
  const images: Record<string, HTMLImageElement> = {};
  const prepared = episode.scenes.map((scene, index) => {
    if (scene.order !== index + 1) throw new Error(`Scene order is invalid at scene ${index + 1}.`);
    const layers = createEpisodeSceneSvgLayers(scene, episode.styleProfile!, scene.order);
    return { scene, duration: sceneDurations[index], layers };
  });
  await Promise.all(prepared.flatMap(({ scene, layers }) => (['background', 'subject', 'foreground'] as const).map(async (layer) => {
    images[`${scene.order}:${layer}`] = await loadImage(sceneSvgDataUrl(layers[layer]));
  })));
  let start = 0;
  const shots: Shot[] = prepared.map(({ scene, duration, layers }) => {
    const shotStart = start;
    start += duration;
    return {
      id: `episode-scene-${scene.order}`,
      phase: `${String(scene.order).padStart(2, "0")} · ${scene.metadata.setting}`,
      imageUrl: sceneSvgDataUrl(layers.background),
      start: shotStart,
      end: start,
      dur: duration,
      transition: scene.transition,
      cues: {},
      draw: sceneDrawer(layers.kind, scene.order, episode.styleProfile?.palette ?? []),
    };
  });
  const captionChunks = cuesToCaptionChunks(subtitleCues);
  return {
    story: { shots, chunks: captionChunks, total: start, duration: start, sfxCues: {}, extras: [] },
    images,
  };
}
