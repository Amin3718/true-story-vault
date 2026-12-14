// Studio-grade 1-click MP4 video exporter (1080x1920 Full HD @ 30fps).
// Uses WebCodecs (VideoEncoder + AudioEncoder) + mp4-muxer + OfflineAudioContext
// to render a frame-perfect, fastStart .mp4 file faster than real-time — even
// if the tab is in the background — with zero dropped frames.

import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { renderOfflineAudio } from "./audio";
import { H, W } from "./draw";
import { renderFrame, type RenderOptions } from "./renderer";
import type { Story } from "./types";

const FPS = 30;
const SAMPLE_RATE = 48_000;
const VIDEO_BITRATE = 8_000_000; // 8 Mbps — YouTube's recommended 1080p SDR bitrate (crisp & fast upload)
const AUDIO_BITRATE = 192_000;

interface SelectedCodecs {
  videoWebCodec: string;
  videoMuxCodec: "avc" | "vp9";
  audioWebCodec: string;
  audioMuxCodec: "aac" | "opus";
}

/** Fast non-throttled micro-yield (stays fast even if user switches tabs) */
function yieldImmediate(): Promise<void> {
  if (typeof MessageChannel !== "undefined") {
    return new Promise((resolve) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve();
      ch.port2.postMessage(null);
    });
  }
  return new Promise((r) => setTimeout(r, 0));
}

export async function probeStudioMp4Codecs(): Promise<SelectedCodecs | null> {
  if (
    typeof VideoEncoder === "undefined" ||
    typeof AudioEncoder === "undefined" ||
    typeof VideoFrame === "undefined" ||
    typeof AudioData === "undefined" ||
    typeof OfflineAudioContext === "undefined"
  ) {
    return null;
  }

  const videoCandidates: { web: string; mux: "avc" | "vp9" }[] = [
    { web: "avc1.640028", mux: "avc" }, // H.264 High L4.0
    { web: "avc1.4d0028", mux: "avc" }, // H.264 Main L4.0
    { web: "avc1.420028", mux: "avc" }, // H.264 Baseline L4.0
    { web: "vp09.00.10.08", mux: "vp9" }, // VP9 fallback inside MP4 container
  ];

  let chosenVideo: { web: string; mux: "avc" | "vp9" } | null = null;
  for (const c of videoCandidates) {
    try {
      const sup = await VideoEncoder.isConfigSupported({
        codec: c.web,
        width: W,
        height: H,
        bitrate: VIDEO_BITRATE,
        framerate: FPS,
      });
      if (sup.supported) {
        chosenVideo = c;
        break;
      }
    } catch {
      // try next profile
    }
  }
  if (!chosenVideo) return null;

  const audioCandidates: { web: string; mux: "aac" | "opus" }[] = [
    { web: "mp4a.40.2", mux: "aac" },
    { web: "opus", mux: "opus" },
  ];

  let chosenAudio: { web: string; mux: "aac" | "opus" } | null = null;
  for (const c of audioCandidates) {
    try {
      const sup = await AudioEncoder.isConfigSupported({
        codec: c.web,
        sampleRate: SAMPLE_RATE,
        numberOfChannels: 2,
        bitrate: AUDIO_BITRATE,
      });
      if (sup.supported) {
        chosenAudio = c;
        break;
      }
    } catch {
      // try next codec
    }
  }
  if (!chosenAudio) return null;

  return {
    videoWebCodec: chosenVideo.web,
    videoMuxCodec: chosenVideo.mux,
    audioWebCodec: chosenAudio.web,
    audioMuxCodec: chosenAudio.mux,
  };
}

export interface StudioMp4Options {
  story: Story;
  audioSrc: string;
  images: Record<string, HTMLImageElement>;
  includeMusic: boolean;
  renderOpts: RenderOptions;
  previewCanvas?: HTMLCanvasElement | null;
  signal: AbortSignal;
  onProgress: (pct: number, currentTime: number, etaSec: number) => void;
  /** Optional episode-specific local audio mix; Doss keeps its original mix by default. */
  renderAudio?: (sampleRate: number) => Promise<AudioBuffer>;
}

export async function exportStudioMp4(opts: StudioMp4Options): Promise<Blob> {
  const codecs = await probeStudioMp4Codecs();
  if (!codecs) {
    throw new Error("WebCodecs MP4 در این مرورگر در دسترس نیست.");
  }

  const { story, audioSrc, images, includeMusic, renderOpts, previewCanvas, signal, onProgress, renderAudio } = opts;
  const totalFrames = Math.max(1, Math.round(story.total * FPS));
  const startedAt = performance.now();

  onProgress(0.02, 0, Math.ceil(story.total * 0.4));

  // 1) Offline-render complete stereo audio mix (Narration + Music + SFX)
  const audioBuffer = renderAudio
    ? await renderAudio(SAMPLE_RATE)
    : await renderOfflineAudio(audioSrc, story, includeMusic, SAMPLE_RATE);
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  onProgress(0.08, 0, Math.ceil(story.total * 0.35));

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: codecs.videoMuxCodec,
      width: W,
      height: H,
      frameRate: FPS,
    },
    audio: {
      codec: codecs.audioMuxCodec,
      numberOfChannels: 2,
      sampleRate: SAMPLE_RATE,
    },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e));
    },
  });
  videoEncoder.configure({
    codec: codecs.videoWebCodec,
    width: W,
    height: H,
    bitrate: VIDEO_BITRATE,
    framerate: FPS,
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e));
    },
  });
  audioEncoder.configure({
    codec: codecs.audioWebCodec,
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 2,
    bitrate: AUDIO_BITRATE,
  });

  try {
    // 2) Encode stereo audio buffer in clean 4096-frame planar chunks
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : ch0;
    const totalSamples = audioBuffer.length;
    const chunkFrames = 4096;

    for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (encoderError) throw encoderError;

      const len = Math.min(chunkFrames, totalSamples - offset);
      const planar = new Float32Array(len * 2);
      planar.set(ch0.subarray(offset, offset + len), 0);
      planar.set(ch1.subarray(offset, offset + len), len);

      const ad = new AudioData({
        format: "f32-planar",
        sampleRate: SAMPLE_RATE,
        numberOfFrames: len,
        numberOfChannels: 2,
        timestamp: Math.round((offset * 1_000_000) / SAMPLE_RATE),
        data: planar,
      });
      audioEncoder.encode(ad);
      ad.close();

      if (audioEncoder.encodeQueueSize > 24) {
        await yieldImmediate();
      }
    }
    await audioEncoder.flush();
    onProgress(0.14, 0, Math.ceil(story.total * 0.3));

    // 3) Render & encode every 1080x1920 video frame deterministically
    const offCanvas = document.createElement("canvas");
    offCanvas.width = W;
    offCanvas.height = H;
    const offCtx = offCanvas.getContext("2d", { alpha: false });
    if (!offCtx) throw new Error("خطا در ساخت بوم رندر Full HD");
    const prevCtx = previewCanvas?.getContext("2d") ?? null;

    const frameStartWall = performance.now();
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (encoderError) throw encoderError;

      const t = i / FPS;
      renderFrame(offCtx, t, story, images, renderOpts);

      const vf = new VideoFrame(offCanvas, {
        timestamp: Math.round((i * 1_000_000) / FPS),
        duration: Math.round(1_000_000 / FPS),
      });
      videoEncoder.encode(vf, { keyFrame: i % (FPS * 2) === 0 });
      vf.close();

      // Mirror progress smoothly to the visible player canvas + UI every 4 frames
      if (i % 4 === 0 || i === totalFrames - 1) {
        if (prevCtx) prevCtx.drawImage(offCanvas, 0, 0);
        const doneFrac = (i + 1) / totalFrames;
        const elapsed = (performance.now() - frameStartWall) / 1000;
        const eta = doneFrac > 0.03 ? Math.max(1, Math.ceil((elapsed / doneFrac) * (1 - doneFrac))) : Math.ceil((totalFrames - i) / FPS / 2);
        onProgress(0.14 + doneFrac * 0.84, t, eta);
        await yieldImmediate();
      }

      // Respect hardware encoder queue backpressure
      while (videoEncoder.encodeQueueSize > 10) {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        await yieldImmediate();
      }
    }

    await videoEncoder.flush();
    if (encoderError) throw encoderError;

    muxer.finalize();
    onProgress(1, story.total, 0);

    void startedAt;
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    try {
      if (videoEncoder.state !== "closed") videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder.state !== "closed") audioEncoder.close();
    } catch {
      // ignore
    }
  }
}
