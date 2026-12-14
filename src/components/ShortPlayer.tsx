import { useEffect, useMemo, useRef, useState } from "react";
import { CinemaAudio } from "../lib/audio";
import { H, W, clamp } from "../lib/draw";
import { exportStudioMp4, probeStudioMp4Codecs } from "../lib/mp4Export";
import { renderFrame, type CaptionTheme } from "../lib/renderer";
import type { Shot, Story } from "../lib/types";

interface Props {
  story: Story;
  audioSrc: string;
  fileBase: string;
}

interface Download {
  url: string;
  name: string;
  sizeMb: string;
}

const BITRATE = { videoBitsPerSecond: 9_000_000, audioBitsPerSecond: 192_000 };

/** Fallback container selection for live MediaRecorder */
function pickLiveMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
}

function fmt(sec: number) {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

const THEMES: { id: CaptionTheme; label: string; color: string }[] = [
  { id: "gold", label: "طلایی", color: "#FFE14D" },
  { id: "cyan", label: "فیروزه‌ای", color: "#38BDF8" },
  { id: "green", label: "سبز نئونی", color: "#4ADE80" },
  { id: "orange", label: "آتشین", color: "#FB923C" },
];

export default function ShortPlayer({ story, audioSrc, fileBase }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const imagesRef = useRef<Record<string, HTMLImageElement>>({});
  const cinemaRef = useRef<CinemaAudio | null>(null);

  const clockRef = useRef({ media: 0, wall: 0 });
  const playingRef = useRef(false);
  const exportingRef = useRef(false);
  const studioRenderingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);
  const captionsRef = useRef(true);
  const themeRef = useRef<CaptionTheme>("gold");
  const scaleRef = useRef(1.0);
  const effectsRef = useRef(true);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [ready, setReady] = useState(false);
  const [loadPct, setLoadPct] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportEta, setExportEta] = useState(0);
  const [studioSupported, setStudioSupported] = useState(true);
  const [time, setTime] = useState(0);
  const [musicOn, setMusicOn] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [captionTheme, setCaptionTheme] = useState<CaptionTheme>("gold");
  const [captionScale, setCaptionScale] = useState(1.0);
  const [effectsOn, setEffectsOn] = useState(true);
  const [status, setStatus] = useState("");
  const [download, setDownload] = useState<Download | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const total = story.total;
  const liveMime = useMemo(() => pickLiveMime(), []);
  const buttonExt = studioSupported || liveMime.includes("mp4") ? "MP4" : "WebM";

  useEffect(() => {
    probeStudioMp4Codecs().then((res) => setStudioSupported(Boolean(res)));
  }, []);

  // Preload all embedded 9:16 keyframe illustrations + real archival photos + web fonts
  useEffect(() => {
    let alive = true;
    let done = 0;
    const extras = story.extras ?? [];
    const count = story.shots.length + extras.length;

    const loadImg = (id: string, url: string) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          imagesRef.current[id] = img;
          done++;
          if (alive) setLoadPct(Math.round((done / count) * 100));
          resolve();
        };
        img.onerror = () => {
          done++;
          if (alive) setLoadPct(Math.round((done / count) * 100));
          resolve();
        };
        img.src = url;
      });

    const fontWait =
      typeof document !== "undefined" && document.fonts
        ? Promise.race([
            Promise.all([
              document.fonts.load("900 80px Montserrat"),
              document.fonts.load("800 28px Montserrat"),
              document.fonts.load("400 120px Anton"),
            ]).then(() => document.fonts.ready),
            new Promise((r) => setTimeout(r, 3000)),
          ]).catch(() => undefined)
        : Promise.resolve();

    Promise.all([
      ...story.shots.map((s) => loadImg(s.id, s.imageUrl)),
      ...extras.map((e) => loadImg(e.id, e.url)),
      fontWait,
    ]).then(() => {
      if (!alive) return;
      setReady(true);
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        renderFrame(ctx, 0, story, imagesRef.current, {
          showCaptions: captionsRef.current,
          captionTheme: themeRef.current,
          captionScale: scaleRef.current,
          showEffects: effectsRef.current,
        });
      }
    });

    return () => {
      alive = false;
    };
  }, [story]);

  useEffect(() => {
    captionsRef.current = captionsOn;
    themeRef.current = captionTheme;
    scaleRef.current = captionScale;
    effectsRef.current = effectsOn;

    const ctx = canvasRef.current?.getContext("2d");
    if (ctx && ready && !playingRef.current && !studioRenderingRef.current) {
      renderFrame(ctx, clockRef.current.media, story, imagesRef.current, {
        showCaptions: captionsOn,
        captionTheme,
        captionScale,
        showEffects: effectsOn,
      });
    }
  }, [captionsOn, captionTheme, captionScale, effectsOn, ready, story]);

  useEffect(() => {
    cinemaRef.current?.setEnabled(musicOn);
  }, [musicOn]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      cinemaRef.current?.silence();
      if (download) URL.revokeObjectURL(download.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setClock = (media: number) => {
    clockRef.current = { media, wall: performance.now() };
  };

  const readClock = (now: number) => {
    const a = audioRef.current;
    if (playingRef.current && a && !a.paused && !a.ended) {
      clockRef.current = { media: a.currentTime, wall: now };
    }
    const k = clockRef.current;
    return playingRef.current ? k.media + (now - k.wall) / 1000 : k.media;
  };

  const ensureAudio = async () => {
    const a = audioRef.current;
    if (!a) return null;
    if (!cinemaRef.current) {
      cinemaRef.current = new CinemaAudio(a, story);
      cinemaRef.current.setEnabled(musicOn);
    }
    await cinemaRef.current.resume();
    return cinemaRef.current;
  };

  const stopAt = (at: number) => {
    audioRef.current?.pause();
    cinemaRef.current?.silence();
    playingRef.current = false;
    setClock(at);
    setPlaying(false);
    setTime(at);
  };

  const seek = (v: number) => {
    const a = audioRef.current;
    const target = clamp(v, 0, total);
    if (a) {
      const maxA = Number.isFinite(a.duration) && a.duration > 0 ? a.duration - 0.01 : target;
      a.currentTime = Math.min(target, Math.max(0, maxA));
    }
    cinemaRef.current?.resetCues(target);
    setClock(target);
    setTime(target);
  };

  const play = async () => {
    const a = audioRef.current;
    if (!a || !ready || exportingRef.current) return;
    let start = clockRef.current.media;
    if (start >= total - 0.08) start = 0;
    try {
      await ensureAudio();
      const maxA = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : story.duration;
      if (start < maxA) {
        a.currentTime = start;
        await a.play();
      }
      cinemaRef.current?.resetCues(start);
      setClock(start);
      playingRef.current = true;
      setPlaying(true);
      setStatus("");
    } catch {
      setStatus("برای پخش صدا، دوباره روی دکمه پخش کلیک کنید.");
    }
  };

  const pause = () => {
    if (exportingRef.current) return;
    const t = readClock(performance.now());
    stopAt(t);
  };

  const jumpToShot = (shot: Shot) => {
    if (exportingRef.current) return;
    seek(shot.start);
    if (!playingRef.current) {
      void play();
    }
  };

  const saveBlobDownload = (blob: Blob, ext: string) => {
    const url = URL.createObjectURL(blob);
    const name = `${fileBase}.${ext}`;
    const sizeMb = (blob.size / 1024 / 1024).toFixed(1);

    setDownload((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { url, name, sizeMb };
    });

    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setStatus(`فایل ویدیوی ${ext.toUpperCase()} آماده و دانلود شد: ${name} (${sizeMb} MB) — آماده آپلود در یوتیوب شورت!`);
  };

  const downloadSnapshot = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = `${fileBase}-thumbnail-${fmt(time).replace(":", "m")}s.jpg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setStatus("کاور تصویر بندانگشتی (1080×1920) با موفقیت دانلود شد!");
  };

  // Master animation + audio-sync loop
  useEffect(() => {
    let raf = 0;
    let lastUi = 0;
    let lastDrawn = -1;

    const frame = (now: number) => {
      // While fast offline studio MP4 export is running, let exportStudioMp4 drive the preview canvas
      if (studioRenderingRef.current) {
        raf = requestAnimationFrame(frame);
        return;
      }

      let t = readClock(now);
      if (playingRef.current && t >= total) {
        t = total;
        stopAt(total);
        const rec = recorderRef.current;
        if (exportingRef.current && rec && rec.state === "recording") {
          rec.stop();
        }
      }

      cinemaRef.current?.update(t, playingRef.current);

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx && ready && (t !== lastDrawn || playingRef.current)) {
        renderFrame(ctx, t, story, imagesRef.current, {
          showCaptions: captionsRef.current,
          captionTheme: themeRef.current,
          captionScale: scaleRef.current,
          showEffects: effectsRef.current,
        });
        lastDrawn = t;
      }

      if (now - lastUi > 90) {
        lastUi = now;
        setTime(t);
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story, total, ready]);

  // Fallback live MediaRecorder export
  const startLiveRecorderExport = async () => {
    const canvas = canvasRef.current;
    const a = audioRef.current;
    if (!canvas || !a || !ready || exportingRef.current) return;
    if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setStatus("مرورگر شما از ضبط ویدیو پشتیبانی نمی‌کند. لطفاً از Chrome، Edge یا Safari استفاده کنید.");
      return;
    }

    try {
      const cinema = await ensureAudio();
      if (!cinema) throw new Error("سیستم صدا آماده نشد.");

      const mime = pickLiveMime();
      const stream = new MediaStream([
        ...canvas.captureStream(30).getVideoTracks(),
        ...cinema.dest.stream.getAudioTracks(),
      ]);
      const rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, ...BITRATE })
        : new MediaRecorder(stream, BITRATE);

      chunksRef.current = [];
      cancelledRef.current = false;

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      rec.onstop = () => {
        exportingRef.current = false;
        setExporting(false);
        if (cancelledRef.current) {
          setStatus("ساخت ویدیو لغو شد.");
          return;
        }
        const type = rec.mimeType || mime || "video/webm";
        const blob = new Blob(chunksRef.current, { type: type.split(";")[0] });
        const ext = type.includes("mp4") ? "mp4" : "webm";
        saveBlobDownload(blob, ext);
      };

      recorderRef.current = rec;
      seek(0);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        renderFrame(ctx, 0, story, imagesRef.current, {
          showCaptions: captionsRef.current,
          captionTheme: themeRef.current,
          captionScale: scaleRef.current,
          showEffects: effectsRef.current,
        });
      }

      rec.start(1000);
      exportingRef.current = true;
      setExporting(true);
      setExportPct(0);
      setExportEta(Math.ceil(total));
      setDownload(null);
      setStatus("در حال ضبط زنده (Full HD 1080×1920)… لطفاً این تب را باز نگه دارید.");

      cinema.resetCues(0);
      setClock(0);
      playingRef.current = true;
      setPlaying(true);
      await a.play();
    } catch (err) {
      exportingRef.current = false;
      setExporting(false);
      stopAt(0);
      setStatus(`خطا در خروجی گرفتن: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Primary 1-Click Fast Studio MP4 Exporter (falls back to Live Recorder if WebCodecs unavailable)
  const startMp4Export = async () => {
    if (!ready || exportingRef.current) return;

    const codecs = await probeStudioMp4Codecs();
    if (!codecs) {
      await startLiveRecorderExport();
      return;
    }

    stopAt(0);
    const ac = new AbortController();
    abortRef.current = ac;
    studioRenderingRef.current = true;
    exportingRef.current = true;
    setExporting(true);
    setExportPct(2);
    setExportEta(Math.ceil(total * 0.35));
    setDownload(null);
    setStatus("در حال ساخت مستقیم فایل MP4 با کیفیت اصلی Full HD (1080×1920 • بدون افت فریم)…");

    try {
      const mp4Blob = await exportStudioMp4({
        story,
        audioSrc,
        images: imagesRef.current,
        includeMusic: musicOn,
        renderOpts: {
          showCaptions: captionsRef.current,
          captionTheme: themeRef.current,
          captionScale: scaleRef.current,
          showEffects: effectsRef.current,
        },
        previewCanvas: canvasRef.current,
        signal: ac.signal,
        onProgress: (pct, curT, eta) => {
          setExportPct(Math.round(pct * 100));
          setExportEta(eta);
          setTime(curT);
        },
      });

      studioRenderingRef.current = false;
      exportingRef.current = false;
      setExporting(false);
      stopAt(0);
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        renderFrame(ctx, 0, story, imagesRef.current, {
          showCaptions: captionsRef.current,
          captionTheme: themeRef.current,
          captionScale: scaleRef.current,
          showEffects: effectsRef.current,
        });
      }
      saveBlobDownload(mp4Blob, "mp4");
    } catch (err) {
      studioRenderingRef.current = false;
      exportingRef.current = false;
      setExporting(false);
      if (err instanceof DOMException && err.name === "AbortError") {
        stopAt(0);
        setStatus("ساخت فایل MP4 لغو شد.");
        return;
      }
      // Automatic fallback to live recorder if hardware encoder threw unexpectedly
      await startLiveRecorderExport();
    }
  };

  const cancelExport = () => {
    cancelledRef.current = true;
    abortRef.current?.abort();
    const rec = recorderRef.current;
    if (rec && rec.state === "recording") rec.stop();
    studioRenderingRef.current = false;
    exportingRef.current = false;
    setExporting(false);
    stopAt(0);
    setStatus("ساخت ویدیو لغو شد.");
  };

  const activeShotIndex = story.shots.findIndex((s) => time >= s.start && time < s.end);
  const resolvedIndex = activeShotIndex >= 0 ? activeShotIndex : story.shots.length - 1;
  const currentPhase = story.shots[resolvedIndex]?.phase ?? "";
  const progress = total > 0 ? clamp(time / total) : 0;
  const shownPct = studioRenderingRef.current ? exportPct : Math.round(progress * 100);
  const shownEta = studioRenderingRef.current ? exportEta : Math.max(0, Math.ceil(total - time));

  return (
    <div className="flex flex-col items-center gap-4">
      {/* 9:16 Cinema Frame */}
      <div className="relative aspect-[9/16] h-[min(76vh,760px)] overflow-hidden rounded-[30px] bg-[#05070f] shadow-[0_32px_100px_rgba(0,0,0,0.78)] ring-1 ring-white/15">
        <canvas
          ref={canvasRef}
          dir="ltr"
          width={W}
          height={H}
          onClick={() => (playing ? pause() : void play())}
          className="h-full w-full cursor-pointer block"
        />

        {!ready && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#060913]">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-amber-400/30 border-t-amber-400" />
            <p className="text-sm font-medium text-slate-300">آماده‌سازی انیمیشن… {loadPct}٪</p>
          </div>
        )}

        {ready && !playing && !exporting && (
          <button
            type="button"
            onClick={() => void play()}
            aria-label="پخش داستان"
            className="group absolute inset-0 flex items-center justify-center bg-black/20 transition hover:bg-black/10"
          >
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-amber-400/95 text-slate-950 shadow-[0_12px_40px_rgba(251,191,36,0.5)] transition duration-200 group-hover:scale-110">
              <svg viewBox="0 0 24 24" className="h-9 w-9 translate-x-0.5 fill-current">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          </button>
        )}

        {exporting && (
          <div className="pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-rose-600/95 px-3.5 py-1 text-xs font-bold text-white shadow-lg">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
            <span>MP4 RENDER • {shownPct}%</span>
          </div>
        )}

        {/* Quick snapshot icon overlay */}
        {ready && !exporting && (
          <button
            type="button"
            onClick={downloadSnapshot}
            title="ذخیره این فریم به عنوان کاور (بندانگشتی یوتیوب)"
            className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white/80 backdrop-blur-md transition hover:bg-black/75 hover:text-white"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="w-full max-w-[430px] space-y-3.5">
        <div className="space-y-1.5" dir="ltr">
          <input
            type="range"
            min={0}
            max={total}
            step={0.05}
            value={time}
            disabled={exporting || !ready}
            onChange={(e) => seek(Number(e.target.value))}
            className="short-scrubber w-full disabled:opacity-50"
            style={{
              background: `linear-gradient(to right, #fbbf24 ${progress * 100}%, rgba(255,255,255,0.14) ${progress * 100}%)`,
            }}
          />
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono text-slate-200">
              {fmt(time)} / {fmt(total)}
            </span>
            <span dir="rtl" className="rounded-full bg-white/8 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
              مسیر داستان: {currentPhase}
            </span>
          </div>
        </div>

        {/* Playback + Direct 1-Click MP4 Download */}
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => (playing ? pause() : void play())}
              disabled={exporting || !ready}
              className="flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 px-3 py-3 text-sm font-bold text-white transition hover:bg-white/18 disabled:opacity-40"
            >
              {playing ? "توقف" : "پخش"}
            </button>
            <button
              type="button"
              onClick={() => {
                seek(0);
                void play();
              }}
              disabled={exporting || !ready}
              className="flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 px-3 py-3 text-sm font-bold text-white transition hover:bg-white/18 disabled:opacity-40"
            >
              از اول
            </button>
          </div>

          {!exporting ? (
            <button
              type="button"
              onClick={() => void startMp4Export()}
              disabled={!ready}
              className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-amber-300 via-amber-400 to-orange-500 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-amber-500/25 transition hover:brightness-110 disabled:opacity-50"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" />
              </svg>
              <span>دانلود ویدیو {buttonExt}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={cancelExport}
              className="rounded-2xl bg-rose-500/20 px-5 py-3 text-sm font-bold text-rose-200 ring-1 ring-rose-400/40 transition hover:bg-rose-500/30"
            >
              لغو ساخت
            </button>
          )}
        </div>

        {/* Export progress bar */}
        {exporting && (
          <div className="space-y-1.5 rounded-2xl border border-amber-400/30 bg-amber-400/[0.08] p-3">
            <div className="flex items-center justify-between text-xs text-amber-200">
              <span>
                {studioRenderingRef.current
                  ? `رندر مستقیم MP4 با کیفیت اصلی… ${shownPct}٪`
                  : `در حال ضبط ویدیو… ${shownPct}٪`}
              </span>
              <span className="font-mono">~{shownEta}s مانده</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-300 via-orange-400 to-rose-500 transition-[width] duration-150"
                style={{ width: `${shownPct}%` }}
              />
            </div>
          </div>
        )}

        {download && !exporting && (
          <a
            href={download.url}
            download={download.name}
            className="flex items-center justify-center gap-2 rounded-2xl border border-emerald-400/50 bg-emerald-400/15 px-4 py-3 text-sm font-black text-emerald-200 shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400/25"
          >
            <span>⬇ دانلود فایل آماده MP4</span>
            <span dir="ltr" className="font-mono text-xs text-emerald-300/90">
              ({download.sizeMb} MB)
            </span>
          </a>
        )}

        {status && (
          <p className="rounded-xl bg-white/[0.04] px-3.5 py-2.5 text-xs leading-6 text-slate-200 ring-1 ring-white/8">
            {status}
          </p>
        )}

        {/* Quick tools: Cover Snapshot + Settings Toggle */}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            disabled={!ready || exporting}
            onClick={downloadSnapshot}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-40"
          >
            <span>📸 دانلود کاور این ثانیه</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => setShowSettings((v) => !v)}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-medium transition ${
              showSettings
                ? "border-amber-400/35 bg-amber-400/10 text-amber-200"
                : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10"
            }`}
          >
            <span>⚙️ تنظیمات ظاهر ویدیو</span>
          </button>
        </div>

        {/* Expandable Customization Panel */}
        {showSettings && (
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-3.5 backdrop-blur-sm">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-300">رنگ هایلایت زیرنویس:</span>
              <div className="grid grid-cols-4 gap-1.5">
                {THEMES.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => setCaptionTheme(th.id)}
                    className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-bold transition ${
                      captionTheme === th.id
                        ? "border-white/40 bg-white/15 text-white"
                        : "border-white/5 bg-black/20 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: th.color }} />
                    <span>{th.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-300">اندازه زیرنویس:</span>
              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                {[
                  { s: 0.85, lbl: "کوچک" },
                  { s: 1.0, lbl: "استاندارد" },
                  { s: 1.15, lbl: "بزرگ" },
                ].map((item) => (
                  <button
                    key={item.s}
                    type="button"
                    onClick={() => setCaptionScale(item.s)}
                    className={`rounded-lg border py-1 font-bold transition ${
                      captionScale === item.s
                        ? "border-amber-400/40 bg-amber-400/15 text-amber-200"
                        : "border-white/5 bg-black/20 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {item.lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMusicOn((v) => !v)}
                className={`rounded-lg border py-1.5 font-bold transition ${
                  musicOn ? "border-cyan-400/35 bg-cyan-400/10 text-cyan-200" : "border-white/5 bg-black/20 text-slate-500"
                }`}
              >
                موسیقی: {musicOn ? "روشن" : "خاموش"}
              </button>
              <button
                type="button"
                onClick={() => setCaptionsOn((v) => !v)}
                className={`rounded-lg border py-1.5 font-bold transition ${
                  captionsOn ? "border-amber-400/35 bg-amber-400/10 text-amber-200" : "border-white/5 bg-black/20 text-slate-500"
                }`}
              >
                زیرنویس: {captionsOn ? "روشن" : "خاموش"}
              </button>
              <button
                type="button"
                onClick={() => setEffectsOn((v) => !v)}
                className={`rounded-lg border py-1.5 font-bold transition ${
                  effectsOn ? "border-emerald-400/35 bg-emerald-400/10 text-emerald-200" : "border-white/5 bg-black/20 text-slate-500"
                }`}
              >
                گرین فیلم: {effectsOn ? "روشن" : "خاموش"}
              </button>
            </div>
          </div>
        )}

        {/* Shot-by-Shot Visual Selector Strip */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-bold text-slate-300">نماهای سینمایی داستان (۱۰ شات پیوسته):</span>
            <span>کلیک برای پرش به نما</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin" dir="ltr">
            {story.shots.map((s, i) => {
              const active = i === resolvedIndex;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => jumpToShot(s)}
                  className={`group relative shrink-0 overflow-hidden rounded-xl border transition ${
                    active
                      ? "border-amber-400 ring-2 ring-amber-400/40"
                      : "border-white/10 opacity-70 hover:opacity-100"
                  }`}
                  style={{ width: "68px", height: "100px" }}
                  title={`شات ${i + 1}: ${s.phase} (${fmt(s.start)})`}
                >
                  <img
                    src={s.imageUrl}
                    alt={s.phase}
                    className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                  <span className="absolute top-1 left-1.5 rounded-full bg-black/60 px-1.5 text-[9px] font-mono font-bold text-amber-200">
                    #{String(i + 1).padStart(2, "0")}
                  </span>
                  <span
                    dir="rtl"
                    className="absolute bottom-1 right-1 left-1 text-center text-[10px] font-bold text-white leading-tight"
                  >
                    {s.phase}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <audio ref={audioRef} src={audioSrc} preload="auto" />
    </div>
  );
}
