import type { EpisodeAsset, EpisodeProduction } from "./types";

export async function renderEpisodeAudio(
  totalSeconds: number,
  assets: EpisodeAsset[],
  production: EpisodeProduction,
  blobs: Record<string, Blob>,
  sampleRate = 48_000,
): Promise<AudioBuffer> {
  if (typeof OfflineAudioContext === "undefined") throw new Error("Offline audio rendering is not supported by this browser.");
  const frameCount = Math.ceil(totalSeconds * sampleRate);
  const offline = new OfflineAudioContext(2, frameCount, sampleRate);
  const master = offline.createDynamicsCompressor();
  master.threshold.value = -12;
  master.knee.value = 16;
  master.ratio.value = 3;
  master.attack.value = 0.006;
  master.release.value = 0.2;
  master.connect(offline.destination);

  const allIds = [...new Set([
    production.narrationAssetId,
    production.musicAssetId,
    ...production.soundEffects.map((effect) => effect.assetId),
  ].filter((id): id is string => Boolean(id)))];
  const decoded = new Map<string, AudioBuffer>();
  await Promise.all(allIds.map(async (assetId) => {
    const asset = assets.find((item) => item.id === assetId);
    const blob = blobs[assetId];
    if (!asset || !blob) throw new Error(`Local audio file “${asset?.fileName ?? assetId}” is unavailable in this browser. Re-upload it before export.`);
    const buffer = await offline.decodeAudioData(await blob.arrayBuffer());
    decoded.set(assetId, buffer);
  }));

  const play = (assetId: string, at: number, gainValue: number, loop = false) => {
    const buffer = decoded.get(assetId);
    if (!buffer || at >= totalSeconds) return;
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    const gain = offline.createGain();
    gain.gain.value = gainValue;
    source.connect(gain);
    gain.connect(master);
    source.start(Math.max(0, at));
    if (!loop && buffer.duration + at > totalSeconds) source.stop(totalSeconds);
  };

  if (production.narrationAssetId) play(production.narrationAssetId, production.narrationOffset ?? 0, production.narrationVolume ?? 0.96);
  if (production.musicAssetId) play(production.musicAssetId, 0, production.musicVolume ?? 0.22, true);
  for (const effect of production.soundEffects) play(effect.assetId, effect.at, effect.gain);
  return offline.startRendering();
}


export { audioBufferToWav } from "./wav.mjs";
