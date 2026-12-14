import type { EpisodeScene, EpisodeSubtitleCue } from "./types";

export const KOKORO_VOICE: "am_michael";
export const KOKORO_MODEL: "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";

export interface KokoroProgress {
  phase: "download" | "generate" | "complete" | "fallback";
  percent: number | null;
  detail: string;
  scene?: number;
  scenes?: number;
  loaded?: number;
  total?: number;
}

export function generateKokoroNarration(
  scenes: EpisodeScene[],
  onProgress?: (progress: KokoroProgress) => void,
): Promise<{
  blob: Blob;
  cues: EpisodeSubtitleCue[];
  duration: number;
  sceneDurations: number[];
  voice: string;
  sampleRate: 24000;
  backend: "webgpu" | "wasm";
}>;
