import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { exportStudioMp4, probeStudioMp4Codecs } from "../lib/mp4Export";
import { renderFrame } from "../lib/renderer";
import { renderEpisodeAudio, audioBufferToWav } from "../lib/episodes/episodeAudio";
import { buildEpisodeRenderData, type EpisodeRenderData } from "../lib/episodes/episodeRender";
import { computeSceneDurations, makeSubtitleCues, subtitlesToSrt, subtitlesToVtt, validateProductionTimeline } from "../lib/episodes/production-core.mjs";
import { createAudioUrl, readEpisodeAudio, removeEpisodeAudio, saveEpisodeAudio } from "../lib/episodes/mediaStore";
import { EpisodeProject, EpisodeAsset, EpisodeProduction, EpisodeSubtitleCue } from "../lib/episodes/types";
import { H, W } from "../lib/draw";
import { generateKokoroNarration, KOKORO_VOICE } from "../lib/episodes/kokoroNarration.mjs";

interface Props {
  episode: EpisodeProject;
  onSave: (episode: EpisodeProject) => Promise<void>;
}

const cardClass = "rounded-3xl border border-white/10 bg-white/[0.035] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.24)]";
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const DEFAULT_NARRATION_VOICE = KOKORO_VOICE;

function initialProduction(episode: EpisodeProject): EpisodeProduction {
  const scenes = episode.scenes;
  const suggested = computeSceneDurations(scenes, episode.script.targetDurationSeconds ?? 58);
  const stored = episode.production;
  const sceneDurations = stored?.sceneDurations.length === scenes.length ? stored.sceneDurations : suggested;
  const subtitleCues = stored?.subtitleCues.length ? stored.subtitleCues : makeSubtitleCues(scenes, sceneDurations);
  return {
    sceneDurations,
    subtitleCues,
    narrationAssetId: stored?.narrationAssetId ?? null,
    musicAssetId: stored?.musicAssetId ?? null,
    soundEffects: stored?.soundEffects ?? [],
    narrationVoice: stored?.narrationVoice ?? DEFAULT_NARRATION_VOICE,
    narrationScript: stored?.narrationScript ?? null,
    narrationVolume: stored?.narrationVolume ?? 0.96,
    musicVolume: stored?.musicVolume ?? 0.22,
    narrationOffset: stored?.narrationOffset ?? 0,
  };
}

function moveSubtitleCue(cue: EpisodeSubtitleCue, start: number, end: number): EpisodeSubtitleCue {
  const oldSpan = cue.end - cue.start;
  const newSpan = end - start;
  return {
    ...cue,
    start,
    end,
    ...(cue.words && oldSpan > 0 ? { words: cue.words.map((word) => ({
      ...word,
      start: start + ((word.start - cue.start) / oldSpan) * newSpan,
      end: start + ((word.end - cue.start) / oldSpan) * newSpan,
    })) } : {}),
  };
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toFixed(1).padStart(4, "0")}`;
}

function saveDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function audioMime(file: File): string | null {
  if (file.type.startsWith("audio/")) return file.type;
  const extension = file.name.split(".").at(-1)?.toLowerCase();
  const known: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", opus: "audio/opus", webm: "audio/webm", flac: "audio/flac" };
  return extension ? known[extension] ?? null : null;
}

export default function EpisodeProductionStudio({ episode, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentTimeRef = useRef(0);
  const lastFrameRef = useRef(0);
  const [production, setProduction] = useState(() => initialProduction(episode));
  const [renderData, setRenderData] = useState<EpisodeRenderData | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedScene, setSelectedScene] = useState(0);
  const [assets, setAssets] = useState<EpisodeAsset[]>(episode.assets);
  const [audioBlobs, setAudioBlobs] = useState<Record<string, Blob>>({});
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [subtitleDirty, setSubtitleDirty] = useState(false);
  const [codecStatus, setCodecStatus] = useState<"checking" | "supported" | "unsupported">("checking");
  const [sfxScene, setSfxScene] = useState(0);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceProgress, setVoiceProgress] = useState<{ phase: string; percent: number | null; detail: string } | null>(null);
  const generatedNarrationIsCurrent = production.narrationScript === episode.script.text && Boolean(production.narrationAssetId);
  const generatedNarrationIsStale = Boolean(production.narrationScript) && !generatedNarrationIsCurrent;
  const narrationOffset = production.narrationAssetId && !generatedNarrationIsStale ? (production.narrationOffset ?? 0) : 0;
  const audioProduction = useMemo(() => generatedNarrationIsStale ? { ...production, narrationAssetId: null } : production, [production, generatedNarrationIsStale]);
  const effectiveSceneDurations = useMemo(() => production.sceneDurations.map((duration, index) => index === 0 ? duration + narrationOffset : duration), [production.sceneDurations, narrationOffset]);
  const effectiveSubtitleCues = useMemo(() => production.subtitleCues.map((cue) => ({ ...cue, start: cue.start + narrationOffset, end: cue.end + narrationOffset })), [production.subtitleCues, narrationOffset]);
  const totalDuration = useMemo(() => effectiveSceneDurations.reduce((sum, duration) => sum + duration, 0), [effectiveSceneDurations]);
  const timelineCheck = useMemo(() => validateProductionTimeline(episode.scenes, effectiveSceneDurations, effectiveSubtitleCues), [episode.scenes, effectiveSceneDurations, effectiveSubtitleCues]);
  const canProduce = episode.script.text.trim().length > 0 && Boolean(episode.styleProfile) && episode.scenes.length >= 10 && episode.scenes.length <= 15;
  const busy = uploading || saving || exporting || voiceBusy;

  useEffect(() => {
    setProduction(initialProduction(episode));
    setAssets(episode.assets);
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setSelectedScene(0);
    setVideoUrl("");
    setError("");
    setMessage("");
  }, [episode.id, episode.updatedAt]);

  useEffect(() => {
    let alive = true;
    const urls: Record<string, string> = {};
    const blobs: Record<string, Blob> = {};
    Promise.all(episode.assets.map(async (asset) => {
      try {
        const blob = await readEpisodeAudio(episode.id, asset.id);
        if (blob) { blobs[asset.id] = blob; urls[asset.id] = createAudioUrl(blob); }
      } catch { /* IndexedDB may be disabled; the UI reports the missing local file. */ }
    })).then(() => {
      if (!alive) { Object.values(urls).forEach(URL.revokeObjectURL); return; }
      setAudioBlobs(blobs);
      setAudioUrls((old) => { Object.values(old).forEach(URL.revokeObjectURL); return urls; });
    });
    return () => { alive = false; };
  }, [episode.id, episode.assets, episode.updatedAt]);

  useEffect(() => {
    let alive = true;
    if (!canProduce || !timelineCheck.valid || !episode.styleProfile) { setRenderData(null); return; }
    setError("");
    setRenderData(null);
    buildEpisodeRenderData(episode, effectiveSceneDurations, effectiveSubtitleCues)
      .then((data) => { if (alive) setRenderData(data); })
      .catch((cause: unknown) => { if (alive) setError(cause instanceof Error ? cause.message : "Could not prepare procedural scenes."); });
    return () => { alive = false; };
  }, [episode, canProduce, timelineCheck.valid, effectiveSceneDurations, effectiveSubtitleCues]);

  useEffect(() => {
    let active = true;
    probeStudioMp4Codecs().then((codecs) => { if (active) setCodecStatus(codecs ? "supported" : "unsupported"); }).catch(() => { if (active) setCodecStatus("unsupported"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (playing || !renderData) return;
    const ctx = canvasRef.current?.getContext("2d", { alpha: false });
    if (ctx) renderFrame(ctx, currentTimeRef.current, renderData.story, renderData.images, { showCaptions: true, captionTheme: "gold", showEffects: true });
  }, [renderData, currentTime, playing]);

  useEffect(() => {
    if (!playing || !renderData) return;
    let raf = 0;
    const ctx = canvasRef.current?.getContext("2d", { alpha: false });
    if (!ctx) return;
    lastFrameRef.current = performance.now();
    let lastUiUpdate = 0;
    const draw = (now: number) => {
      const delta = (now - lastFrameRef.current) / 1000;
      const next = currentTimeRef.current + delta;
      currentTimeRef.current = next >= renderData.story.total ? 0 : next;
      lastFrameRef.current = now;
      renderFrame(ctx, currentTimeRef.current, renderData.story, renderData.images, { showCaptions: true, captionTheme: "gold", showEffects: true });
      if (now - lastUiUpdate > 120) {
        lastUiUpdate = now;
        setCurrentTime(currentTimeRef.current);
        let boundary = 0;
        const activeScene = effectiveSceneDurations.findIndex((duration) => { boundary += duration; return currentTimeRef.current < boundary; });
        setSelectedScene(Math.max(0, activeScene < 0 ? effectiveSceneDurations.length - 1 : activeScene));
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); lastFrameRef.current = 0; };
  }, [renderData, playing, effectiveSceneDurations]);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);
  useEffect(() => () => { Object.values(audioUrls).forEach(URL.revokeObjectURL); }, [audioUrls]);

  const persist = async (nextAssets: EpisodeAsset[], nextProduction: EpisodeProduction) => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await onSave({ ...episode, assets: nextAssets, production: nextProduction });
      setAssets(nextAssets);
      setProduction(nextProduction);
      setMessage("تنظیمات تولید در همین اپیزود ذخیره شد.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ذخیره تنظیمات تولید انجام نشد.");
      throw cause;
    } finally { setSaving(false); }
  };

  const handleDurationChange = (index: number, value: string) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 30) return;
    const durations = production.sceneDurations.map((duration, i) => i === index ? Math.round(parsed * 10) / 10 : duration);
    const cues = generatedNarrationIsCurrent ? production.subtitleCues : makeSubtitleCues(episode.scenes, durations);
    setProduction((current) => ({ ...current, sceneDurations: durations, subtitleCues: cues }));
    setSubtitleDirty(false);
    setVideoUrl("");
  };

  const handleSubtitleChange = (index: number, field: keyof EpisodeSubtitleCue, value: string) => {
    setProduction((current) => ({
      ...current,
      subtitleCues: current.subtitleCues.map((cue, i) => {
        if (i !== index) return cue;
        if (field === "text") return { ...cue, text: value };
        const next = Number(value);
        return field === "start" ? moveSubtitleCue(cue, next, cue.end) : field === "end" ? moveSubtitleCue(cue, cue.start, next) : cue;
      }),
    }));
    setSubtitleDirty(true);
    setVideoUrl("");
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>, kind: EpisodeAsset["kind"]) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setError("");
    const mime = audioMime(file);
    if (!mime) { setError("این فایل صوتی پشتیبانی نمی‌شود. MP3، WAV، M4A/AAC، OGG، OPUS، WEBM یا FLAC را انتخاب کنید."); return; }
    if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) { setError("حداکثر اندازه هر فایل صوتی ۵۰ مگابایت است."); return; }
    setUploading(true);
    const id = crypto.randomUUID();
    const asset: EpisodeAsset = { id, fileName: file.name.slice(0, 240), mediaType: mime, sizeBytes: file.size, kind };
    const nextAssets = [...assets, asset];
    let nextProduction: EpisodeProduction = { ...production };
    if (kind === "narration") { nextProduction.narrationAssetId = id; nextProduction.narrationScript = null; nextProduction.subtitleCues = makeSubtitleCues(episode.scenes, production.sceneDurations); }
    else if (kind === "music") nextProduction.musicAssetId = id;
    else {
      let at = 0;
      for (let i = 0; i < sfxScene; i++) at += production.sceneDurations[i] ?? 0;
      nextProduction.soundEffects = [...production.soundEffects, { assetId: id, at, gain: 0.42 }];
    }
    try {
      await saveEpisodeAudio(episode.id, asset, file);
      await persist(nextAssets, nextProduction);
      setAudioBlobs((current) => ({ ...current, [id]: file }));
      setAudioUrls((current) => ({ ...current, [id]: createAudioUrl(file) }));
    } catch { await removeEpisodeAudio(episode.id, id).catch(() => {}); }
    finally { setUploading(false); }
  };

  const removeAsset = async (asset: EpisodeAsset) => {
    const nextAssets = assets.filter((item) => item.id !== asset.id);
    const nextProduction: EpisodeProduction = {
      ...production,
      narrationAssetId: production.narrationAssetId === asset.id ? null : production.narrationAssetId,
      musicAssetId: production.musicAssetId === asset.id ? null : production.musicAssetId,
      soundEffects: production.soundEffects.filter((effect) => effect.assetId !== asset.id),
      ...(production.narrationAssetId === asset.id ? { narrationScript: null, subtitleCues: makeSubtitleCues(episode.scenes, production.sceneDurations) } : {}),
    };
    try {
      await persist(nextAssets, nextProduction);
      await removeEpisodeAudio(episode.id, asset.id);
      setAudioUrls((current) => { const copy = { ...current }; delete copy[asset.id]; return copy; });
      setAudioBlobs((current) => { const copy = { ...current }; delete copy[asset.id]; return copy; });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not remove the local audio file."); }
  };

  const moveToScene = (index: number) => {
    setSelectedScene(index);
    const start = production.sceneDurations.slice(0, index).reduce((sum, duration) => sum + duration, 0);
    currentTimeRef.current = start;
    setCurrentTime(start);
    setPlaying(false);
  };

  const handleSaveProduction = async () => {
    if (!timelineCheck.valid) { setError(timelineCheck.errors.slice(0, 4).join(" ")); return; }
    await persist(assets, production);
    setSubtitleDirty(false);
  };

  const handleExport = async () => {
    setError(""); setMessage(""); setExportProgress(0);
    if (!renderData) { setError("The scene renderer is not ready yet."); return; }
    if (codecStatus !== "supported") { setError("This browser cannot export 1080×1920 MP4 with its available WebCodecs. Try a current Chromium-based browser with H.264/AAC support."); return; }
    if (!timelineCheck.valid) { setError(timelineCheck.errors.slice(0, 5).join(" ")); return; }
    if (generatedNarrationIsStale) { setError("The script changed after this neural audio was generated. Regenerate narration before rendering to keep speech and captions synchronized."); return; }
    setExporting(true); setPlaying(false);
    try {
      const controller = new AbortController();
      const blob = await exportStudioMp4({
        story: renderData.story,
        audioSrc: "",
        images: renderData.images,
        includeMusic: false,
        renderOpts: { showCaptions: true, captionTheme: "gold", showEffects: true },
        previewCanvas: canvasRef.current,
        signal: controller.signal,
        renderAudio: (sampleRate) => renderEpisodeAudio(totalDuration, assets, audioProduction, audioBlobs, sampleRate),
        onProgress: (pct) => setExportProgress(Math.round(pct * 100)),
      });
      setVideoUrl(URL.createObjectURL(blob));
      setMessage("ویدیوی MP4 آماده است؛ بازبینی کنید و سپس فایل را دانلود کنید.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "MP4 export failed in this browser."); }
    finally { setExporting(false); }
  };

  const handleDownloadAudioMix = async () => {
    setError(""); setMessage("");
    try {
      const buffer = await renderEpisodeAudio(totalDuration, assets, audioProduction, audioBlobs);
      saveDownload(audioBufferToWav(buffer), `${episode.id}-audio-mix.wav`);
      setMessage("میکس WAV فقط از فایل‌های صوتی آپلودشده ساخته شد.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Audio mix export failed."); }
  };

  const generateKokoroTrack = async () => {
    setError(""); setMessage(""); setVoiceBusy(true); setVoiceProgress({ phase: "download", percent: null, detail: "Starting local Kokoro worker…" });
    try {
      const result = await generateKokoroNarration(episode.scenes, (progress) => setVoiceProgress(progress));
      if (result.blob.size > MAX_UPLOAD_BYTES) throw new Error("Generated WAV exceeds the 50 MB local audio limit.");
      const asset: EpisodeAsset = { id: crypto.randomUUID(), fileName: `${episode.id}-kokoro-am-michael.wav`, mediaType: "audio/wav", sizeBytes: result.blob.size, kind: "narration" };
      const durations = result.sceneDurations;
      if (durations.some((duration) => duration < 1 || duration > 30)) throw new Error("Generated scene timings are outside the supported one-to-thirty-second range.");
      const nextAssets = [...assets, asset];
      const nextProduction: EpisodeProduction = {
        ...production,
        narrationAssetId: asset.id,
        narrationVoice: result.voice,
        narrationScript: episode.script.text,
        narrationVolume: production.narrationVolume ?? 0.96,
        narrationOffset: 0,
        sceneDurations: durations,
        subtitleCues: result.cues,
      };
      if (Math.abs(durations.reduce((sum, value) => sum + value, 0) - result.duration) > 0.06) throw new Error("Generated timing metadata does not match the WAV duration closely enough; nothing was saved.");
      await saveEpisodeAudio(episode.id, asset, result.blob);
      try { await persist(nextAssets, nextProduction); }
      catch (cause) { await removeEpisodeAudio(episode.id, asset.id).catch(() => {}); throw cause; }
      setAudioBlobs((current) => ({ ...current, [asset.id]: result.blob }));
      setAudioUrls((current) => ({ ...current, [asset.id]: createAudioUrl(result.blob) }));
      setSubtitleDirty(false);
      setVideoUrl("");
      setMessage(`Local Kokoro WAV created with ${result.voice}; timestamped captions and audio are on the timeline.`);
      setVoiceProgress({ phase: "complete", percent: 100, detail: `WAV ready · ${(result.blob.size / 1024 / 1024).toFixed(1)} MB` });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Local Kokoro narration failed; no new audio was stored.");
    } finally { setVoiceBusy(false); }
  };

  const downloadSubtitle = (format: "srt" | "vtt") => {
    const content = format === "srt" ? subtitlesToSrt(effectiveSubtitleCues) : subtitlesToVtt(effectiveSubtitleCues);
    saveDownload(new Blob([content], { type: format === "srt" ? "application/x-subrip;charset=utf-8" : "text/vtt;charset=utf-8" }), `${episode.id}-subtitles.${format}`);
  };

  if (!canProduce) return (
    <section className={cardClass}>
      <h2 className="text-base font-black text-amber-200">استودیوی تولید ویدیو</h2>
      <p className="mt-2 text-xs leading-6 text-slate-300">برای ساخت ویدیوی مستند، ابتدا یک داستان پذیرفته‌شده با ۱۰ تا ۱۵ صحنه وارد یا تولید کنید. تصویرسازی این فاز Procedural است؛ از AI تصویرسازی استفاده نمی‌شود.</p>
    </section>
  );

  return (
    <section className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-black text-amber-200">استودیوی سینمایی ویدیوی کوتاه</h2>
          <p className="mt-1 text-xs leading-6 text-slate-400">تصویرسازی SVG/Canvas به‌صورت محلی ساخته می‌شود؛ هیچ API تصویری یا موسیقی پیش‌فرض استفاده نمی‌شود. زمان‌بندی زیرنویس تخمینی است و با صوت واقعی قابل تنظیم است.</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${codecStatus === "supported" ? "bg-emerald-400/10 text-emerald-200" : codecStatus === "unsupported" ? "bg-amber-400/10 text-amber-100" : "bg-white/10 text-slate-300"}`}>
          {codecStatus === "supported" ? "MP4/WebCodecs آماده" : codecStatus === "unsupported" ? "MP4 در این مرورگر پشتیبانی نمی‌شود" : "در حال بررسی WebCodecs…"}
        </span>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl border border-rose-300/20 bg-rose-500/10 px-3 py-2.5 text-xs leading-6 text-rose-100">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl border border-emerald-300/20 bg-emerald-500/[0.08] px-3 py-2.5 text-xs text-emerald-100">{message}</p>}

      <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(250px,340px)_1fr]">
        <div className="space-y-3">
          <div className="mx-auto overflow-hidden rounded-2xl border border-white/10 bg-black shadow-xl" style={{ width: 270 }}>
            <canvas ref={canvasRef} width={W} height={H} className="block h-auto w-full" aria-label="Episode scene preview" />
          </div>
          <p className="text-center text-[11px] text-slate-400">صحنه {selectedScene + 1} از {episode.scenes.length} · {formatDuration(currentTime)} / {formatDuration(totalDuration)}</p>
          <input type="range" min={0} max={Math.max(0.01, totalDuration)} step={0.05} value={Math.min(currentTime, totalDuration)} onChange={(event) => { const value = Number(event.currentTarget.value); currentTimeRef.current = value; setCurrentTime(value); setPlaying(false); const sceneIndex = effectiveSceneDurations.findIndex((_, i) => value < effectiveSceneDurations.slice(0, i + 1).reduce((sum, d) => sum + d, 0)); setSelectedScene(Math.max(0, sceneIndex < 0 ? effectiveSceneDurations.length - 1 : sceneIndex)); }} className="w-full accent-amber-300" />
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" disabled={!renderData || exporting} onClick={() => setPlaying((value) => !value)} className="rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">{playing ? "مکث پیش‌نمایش" : "پخش پیش‌نمایش"}</button>
            <button type="button" disabled={!renderData || exporting} onClick={() => { currentTimeRef.current = 0; setCurrentTime(0); setSelectedScene(0); setPlaying(false); }} className="rounded-xl border border-white/10 px-3 py-2 text-xs text-slate-300 disabled:opacity-40">شروع از ابتدا</button>
          </div>
          {renderData && <div className="flex flex-wrap justify-center gap-1.5">{episode.scenes.map((scene, index) => <button type="button" key={scene.id} onClick={() => moveToScene(index)} className={`h-8 min-w-8 rounded-lg px-2 text-[10px] font-bold ${selectedScene === index ? "bg-amber-300 text-slate-950" : "bg-white/10 text-slate-200"}`}>{scene.order}</button>)}</div>}
          <section className="rounded-2xl border border-emerald-300/20 bg-emerald-400/[0.045] p-3">
            <h3 className="text-xs font-black text-emerald-100">روایت Kokoro محلی · صدای آمریکایی am_michael</h3>
            <p className="mt-1 text-[10px] leading-5 text-slate-300">تولید WAV و زمان‌بندی واژه‌ها روی همین دستگاه با WebGPU و جایگزین WASM؛ سرویس گفتار پولی یا کلید API ندارد. بارگیری نخستین مدل از Hugging Face و فایل‌های موتور از jsDelivr نیازمند اینترنت است و مرورگر آن‌ها را برای دفعات بعد cache می‌کند.</p>
            <p className="mt-1 text-[10px] leading-5 text-slate-400">مدل Kokoro-82M، وزن کوانتیزه حدود 86 MB در WebGPU یا 92 MB در WASM، به‌علاوه tokenizer/صدا؛ صدای am_michael حدود 0.5 MB. WebGPU در Chrome/Edge جدیدتر و مرورگرهای سازگار؛ WASM در مرورگرهای دارای module worker و WebAssembly. کارایی و حافظه به دستگاه بستگی دارد.</p>
            {production.narrationAssetId && !generatedNarrationIsCurrent && <p className="mt-2 rounded-lg bg-amber-400/10 p-2 text-[10px] leading-5 text-amber-100">متن روایت از زمان تولید فایل تغییر کرده است؛ برای همگام‌سازی دوباره تولید کنید. MP4 تا آن زمان از این فایل قدیمی استفاده نمی‌کند.</p>}
            <button type="button" disabled={busy || !episode.script.text.trim()} onClick={() => void generateKokoroTrack()} className="mt-2 w-full rounded-lg bg-emerald-300 px-2 py-2 text-[10px] font-black text-slate-950 disabled:opacity-40">{voiceBusy ? "در حال تولید روی این دستگاه…" : "تولید روایت محلی و WAV واقعی"}</button>
            {voiceBusy && <div className="mt-2" aria-live="polite"><div className="flex justify-between text-[10px] text-emerald-100"><span>{voiceProgress?.detail ?? "Starting local model…"}</span><span>{voiceProgress?.percent == null ? "…" : `${voiceProgress.percent}%`}</span></div><progress className="mt-1 h-2 w-full accent-emerald-300" max={100} value={voiceProgress?.percent ?? 0} /></div>}
            {production.narrationAssetId && generatedNarrationIsCurrent && audioUrls[production.narrationAssetId] && <div className="mt-2 rounded-lg bg-white/[0.04] p-2"><audio className="h-9 w-full" controls src={audioUrls[production.narrationAssetId]} /><a href={audioUrls[production.narrationAssetId]} download={`${episode.id}-kokoro-am-michael.wav`} className="mt-1 inline-block text-[10px] text-emerald-100">دانلود WAV · Kokoro {production.narrationVoice}</a></div>}
            <p className="mt-2 text-[9px] leading-4 text-slate-500">HeadTTS و Transformers.js: MIT / Apache-2.0؛ Kokoro weights و voice pack: Apache-2.0 (مدل‌کارت upstream). مجوز، هزینه زیرساخت و دسترسی CDN/Hugging Face تابع ارائه‌دهندگان است؛ این رابط تضمین سرعت یا دسترسی نمی‌دهد.</p>
          </section>
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/25 px-3 py-2.5">
            <div className="text-xs text-slate-300">{episode.scenes.length} صحنه · {formatDuration(totalDuration)} · MP4 عمودی 1080×1920</div>
            <button type="button" onClick={() => void handleSaveProduction()} disabled={busy || !timelineCheck.valid} className="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-bold text-slate-200 disabled:opacity-40">{saving ? "در حال ذخیره…" : "ذخیره زمان‌بندی و زیرنویس"}</button>
          </div>
          {!timelineCheck.valid && <p className="text-xs leading-5 text-rose-200">{timelineCheck.errors.slice(0, 4).join(" ")}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            {episode.scenes.map((scene, index) => (
              <div key={scene.id} className={`rounded-xl border p-3 ${selectedScene === index ? "border-amber-300/35 bg-amber-300/[0.06]" : "border-white/8 bg-black/15"}`}>
                <button type="button" onClick={() => moveToScene(index)} className="w-full text-left text-xs font-bold leading-5 text-slate-100">{String(scene.order).padStart(2, "0")} · {scene.metadata.setting}</button>
                <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-slate-400">{scene.visualDescription}</p>
                <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-300">مدت صحنه (ثانیه)
                  <input type="number" min="1" max="30" step="0.1" value={production.sceneDurations[index] ?? 4} onChange={(event) => handleDurationChange(index, event.currentTarget.value)} className="w-20 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-right text-xs text-white" />
                </label>
              </div>
            ))}
          </div>

          <section className="rounded-2xl border border-white/8 bg-black/15 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h3 className="text-xs font-black text-amber-100">{generatedNarrationIsCurrent ? "زیرنویس انگلیسی · زمان‌بندی واژه‌های Kokoro" : "زیرنویس انگلیسی · زمان‌بندی تخمینی"}</h3><p className="mt-1 text-[10px] leading-4 text-slate-400">{generatedNarrationIsCurrent ? "زمان‌بندی از metadata واژه‌ای مدل timestamped و همان فایل WAV ساخته شده؛ متن و شروع/پایان هر عبارت را ویرایش کنید." : "بر اساس متن هر صحنه و مدت آن برآورد شده؛ متن و شروع/پایان هر خط را ویرایش کنید."}{subtitleDirty ? " تغییرات ذخیره‌نشده است." : ""}</p></div>
              <div className="flex gap-1.5"><button type="button" onClick={() => downloadSubtitle("srt")} className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[10px] font-bold text-slate-100">دانلود SRT</button><button type="button" onClick={() => downloadSubtitle("vtt")} className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[10px] font-bold text-slate-100">دانلود VTT</button></div>
            </div>
            <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
              {production.subtitleCues.map((cue, index) => (
                <div key={`${index}-${cue.sceneOrder}`} className="grid grid-cols-[1fr_76px_76px] gap-1.5 rounded-lg bg-white/[0.035] p-2">
                  <input aria-label={`Subtitle ${index + 1} text`} maxLength={200} value={cue.text} onChange={(event) => handleSubtitleChange(index, "text", event.currentTarget.value)} className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-1.5 text-xs text-white" />
                  <input aria-label={`Subtitle ${index + 1} start`} type="number" min="0" max={totalDuration} step="0.05" value={cue.start} onChange={(event) => handleSubtitleChange(index, "start", event.currentTarget.value)} className="w-full rounded-md border border-white/10 bg-black/30 px-1 py-1.5 text-center text-[10px] text-white" />
                  <input aria-label={`Subtitle ${index + 1} end`} type="number" min="0" max={totalDuration} step="0.05" value={cue.end} onChange={(event) => handleSubtitleChange(index, "end", event.currentTarget.value)} className="w-full rounded-md border border-white/10 bg-black/30 px-1 py-1.5 text-center text-[10px] text-white" />
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-white/8 bg-black/15 p-3">
            <h3 className="text-xs font-black text-amber-100">فایل‌های صوتی خودتان</h3>
            <p className="mt-1 text-[10px] leading-4 text-slate-400">فقط فایل‌های آپلودشده وارد میکس می‌شوند؛ موسیقی پیش‌فرض/copyrighted وجود ندارد. فایل‌ها محلی در IndexedDB همین مرورگر ذخیره می‌شوند و با JSON به دستگاه دیگر منتقل نمی‌شوند.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <label className="cursor-pointer rounded-lg border border-white/10 px-2 py-2 text-center text-[10px] font-bold text-slate-200 hover:bg-white/5">افزودن روایت ضبط‌شده<input type="file" disabled={busy} accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.webm,.flac" onChange={(event) => void handleUpload(event, "narration")} className="hidden" /></label>
              <label className="cursor-pointer rounded-lg border border-white/10 px-2 py-2 text-center text-[10px] font-bold text-slate-200 hover:bg-white/5">افزودن موسیقی<input type="file" disabled={busy} accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.webm,.flac" onChange={(event) => void handleUpload(event, "music")} className="hidden" /></label>
              <label className="cursor-pointer rounded-lg border border-white/10 px-2 py-2 text-center text-[10px] font-bold text-slate-200 hover:bg-white/5">افزودن افکت صوتی<input type="file" disabled={busy} accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.webm,.flac" onChange={(event) => void handleUpload(event, "sfx")} className="hidden" /></label>
            </div>
            <label className="mt-2 flex items-center gap-2 text-[10px] text-slate-400">صحنهٔ محل افکت بعدی
              <select value={sfxScene} onChange={(event) => setSfxScene(Number(event.currentTarget.value))} className="rounded-md border border-white/10 bg-[#0c1220] px-2 py-1 text-xs text-white">{episode.scenes.map((scene, index) => <option key={scene.id} value={index}>صحنه {scene.order}</option>)}</select>
            </label>
            {assets.length > 0 ? <ul className="mt-3 space-y-2">{assets.map((asset) => <li key={asset.id} className="rounded-lg bg-white/[0.04] p-2">
              <div className="flex items-center justify-between gap-2 text-[10px]"><span className="min-w-0 truncate text-slate-200">{asset.kind === "narration" ? "روایت" : asset.kind === "music" ? "موسیقی" : "افکت"} · {asset.fileName} · {(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB</span><button type="button" onClick={() => void removeAsset(asset)} disabled={busy} className="text-rose-200 disabled:opacity-40">حذف</button></div>
              {audioUrls[asset.id] ? <audio className="mt-2 h-8 w-full" controls src={audioUrls[asset.id]} /> : <p className="mt-1 text-[10px] text-amber-200">فایل صوتی در این مرورگر موجود نیست؛ دوباره بارگذاری کنید.</p>}
              {audioUrls[asset.id] && <a href={audioUrls[asset.id]} download={asset.fileName} className="mt-1 inline-block text-[10px] text-sky-200">دانلود فایل اصلی</a>}
            </li>)}</ul> : <p className="mt-2 text-[10px] text-slate-500">هنوز فایل صوتی اضافه نشده؛ خروجی ویدیو در این حالت بی‌صدا خواهد بود.</p>}
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="text-[10px] text-slate-300">حجم صدای روایت · {Math.round((production.narrationVolume ?? 0.96) * 100)}%
                <input type="range" min="0" max="1.5" step="0.01" value={production.narrationVolume ?? 0.96} onChange={(event) => { setProduction((current) => ({ ...current, narrationVolume: Number(event.currentTarget.value) })); setVideoUrl(""); }} className="mt-1 w-full accent-emerald-300" />
              </label>
              <label className="text-[10px] text-slate-300">حجم موسیقی · {Math.round((production.musicVolume ?? 0.22) * 100)}%
                <input type="range" min="0" max="1.5" step="0.01" value={production.musicVolume ?? 0.22} onChange={(event) => { setProduction((current) => ({ ...current, musicVolume: Number(event.currentTarget.value) })); setVideoUrl(""); }} className="mt-1 w-full accent-amber-300" />
              </label>
            </div>
            {production.narrationAssetId && <label className="mt-2 block text-[10px] text-slate-300">تأخیر ورود روایت / همگام‌سازی · {(production.narrationOffset ?? 0).toFixed(1)} ثانیه
              <input type="range" min="0" max="5" step="0.1" value={production.narrationOffset ?? 0} onChange={(event) => { setProduction((current) => ({ ...current, narrationOffset: Number(event.currentTarget.value) })); setVideoUrl(""); }} className="mt-1 w-full accent-sky-300" />
              <span className="text-slate-500">زیرنویس‌ها و شروع بصری به همان اندازه جلو می‌روند.</span>
            </label>}
            <button type="button" onClick={() => void handleDownloadAudioMix()} disabled={busy || assets.length === 0} className="mt-3 rounded-lg border border-white/10 px-3 py-2 text-[10px] font-bold text-slate-200 disabled:opacity-40">دانلود میکس صوتی WAV</button>
          </section>

          <div className="rounded-2xl border border-amber-300/20 bg-amber-300/[0.045] p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h3 className="text-sm font-black text-white">خروجی نهایی</h3><p className="mt-1 text-[10px] leading-5 text-slate-400">ویدیوی MP4 فقط در مرورگر سازگار با WebCodecs ساخته می‌شود؛ هیچ سرویس پولی یا موسیقی آماده استفاده نمی‌شود.</p></div>
              <button type="button" onClick={() => void handleExport()} disabled={busy || !renderData || codecStatus !== "supported" || !timelineCheck.valid || generatedNarrationIsStale} className="rounded-xl bg-gradient-to-l from-amber-300 via-amber-400 to-orange-500 px-4 py-2.5 text-xs font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-45">{exporting ? `در حال رندر ${exportProgress}%…` : "Generate Video · ساخت MP4"}</button>
            </div>
            {exporting && <div role="progressbar" aria-label="MP4 export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={exportProgress} className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-amber-300 transition-all" style={{ width: `${exportProgress}%` }} /></div>}
            {videoUrl && <div className="mt-3 space-y-2"><video src={videoUrl} controls playsInline className="mx-auto max-h-[70vh] w-auto rounded-xl bg-black" /><a href={videoUrl} download={`${episode.id}-short-1080x1920.mp4`} className="inline-flex rounded-lg bg-emerald-400/15 px-3 py-2 text-xs font-bold text-emerald-100">دانلود MP4 · 9:16</a></div>}
          </div>
        </div>
      </div>
    </section>
  );
}
