import { HeadTTS } from "@met4citizen/headtts/modules/headtts.mjs";

export const KOKORO_VOICE = "am_michael";
export const KOKORO_MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";

function splitSentences(text, maxChars = 360) {
  const sentences = (text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) ?? []).map((part) => part.trim()).filter(Boolean);
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      const words = sentence.split(/\s+/);
      for (const word of words) {
        if (current && `${current} ${word}`.length > maxChars) {
          chunks.push(current);
          current = word;
        } else current = current ? `${current} ${word}` : word;
      }
      continue;
    }
    if (current && `${current} ${sentence}`.length > maxChars) {
      chunks.push(current);
      current = sentence;
    } else current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  return chunks;
}

function synthesizeWithTimeout(tts, request, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("Kokoro inference timed out.")), timeoutMs);
    tts.synthesize(request).then(resolve, reject).finally(() => window.clearTimeout(timeout));
  });
}

function makeWav(audioBuffers) {
  const sampleRate = audioBuffers[0].sampleRate;
  if (audioBuffers.some((buffer) => buffer.sampleRate !== sampleRate || buffer.numberOfChannels < 1)) {
    throw new Error("Kokoro returned audio buffers with incompatible formats.");
  }
  const frameCount = audioBuffers.reduce((sum, buffer) => sum + buffer.length, 0);
  const bytes = new ArrayBuffer(44 + frameCount * 2);
  const view = new DataView(bytes);
  const write = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  write(0, "RIFF"); view.setUint32(4, 36 + frameCount * 2, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, frameCount * 2, true);
  let offset = 44;
  for (const buffer of audioBuffers) {
    const samples = buffer.getChannelData(0);
    for (const value of samples) {
      const sample = Math.max(-1, Math.min(1, value));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function buildSceneCues(words, sceneOrder, startAt) {
  const cues = [];
  for (let index = 0; index < words.length;) {
    let count = Math.min(5, words.length - index);
    while (count > 1 && words.slice(index, index + count).map((word) => word.text).join(" ").length > 44) count--;
    const group = words.slice(index, index + count);
    const start = startAt + group[0].start / 1000;
    const end = startAt + group.at(-1).end / 1000;
    cues.push({
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      text: group.map((word) => word.text).join(" "),
      sceneOrder,
      words: group.map((word) => ({
        text: word.text,
        start: Math.round((startAt + word.start / 1000) * 1000) / 1000,
        end: Math.round((startAt + word.end / 1000) * 1000) / 1000,
      })),
    });
    index += count;
  }
  return cues;
}

/** Local browser Kokoro synthesis through HeadTTS. Model and voice files are cached by Transformers.js in Cache Storage. */
export async function generateKokoroNarration(scenes, onProgress = () => {}) {
  if (!Array.isArray(scenes) || !scenes.length) throw new Error("This episode has no scene narration to synthesize.");
  const backends = globalThis.navigator?.gpu ? ["webgpu", "wasm"] : ["wasm"];
  const failures = [];
  for (const backend of backends) {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    const tts = new HeadTTS({
      audioCtx: audioContext,
      endpoints: [backend],
      model: KOKORO_MODEL,
      dtypeWebgpu: "q8f16",
      dtypeWasm: "q8",
      workerModule: "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4.0/modules/worker-tts.mjs",
      transformersModule: "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js",
      dictionaryURL: "https://cdn.jsdelivr.net/npm/@met4citizen/headtts@1.4.0/dictionaries",
      voiceURL: "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices",
      defaultVoice: KOKORO_VOICE,
      defaultLanguage: "en-us",
      defaultAudioEncoding: "wav",
      splitSentences: false,
      splitLength: 400,
    });
    let activeScene = 0;
    try {
      onProgress({ phase: "download", percent: 0, detail: `Loading Kokoro with ${backend.toUpperCase()}…` });
      let setupError = "";
      await tts.connect({ voices: [KOKORO_VOICE] }, (event) => {
        const total = Number(event.total) || 0;
        const loaded = Number(event.loaded) || 0;
        onProgress({ phase: "download", percent: total > 0 ? Math.min(99, Math.round(loaded / total * 100)) : null, loaded, total, detail: total > 0 ? `${backend.toUpperCase()} · ${(loaded / 1024 / 1024).toFixed(1)} / ${(total / 1024 / 1024).toFixed(1)} MB` : `Downloading model assets · ${backend.toUpperCase()}` });
      }, (event) => { setupError = event?.message ?? String(event ?? "Kokoro initialization failed."); });
      if (!tts.isConnected) throw new Error(setupError || `Could not start Kokoro on ${backend.toUpperCase()}.`);

      const audioBuffers = [];
      const cues = [];
      const sceneDurations = [];
      let elapsed = 0;
      for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex++) {
        activeScene = sceneIndex;
        const scene = scenes[sceneIndex];
        const chunks = splitSentences(scene.narrationText);
        if (!chunks.length) throw new Error(`Scene ${scene.order} has no narration text.`);
        const sceneWords = [];
        let sceneSeconds = 0;
        for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
          onProgress({ phase: "generate", percent: Math.round((sceneIndex + chunkIndex / chunks.length) / scenes.length * 100), scene: sceneIndex + 1, scenes: scenes.length, detail: `${backend.toUpperCase()} · scene ${sceneIndex + 1} of ${scenes.length} · chunk ${chunkIndex + 1} of ${chunks.length}` });
          const result = await synthesizeWithTimeout(tts, { input: chunks[chunkIndex], voice: KOKORO_VOICE, language: "en-us", audioEncoding: "wav", speed: 1 });
          if (result.type === "error") throw new Error(result.data?.error ?? "Kokoro failed to generate a narration chunk.");
          const data = result.data;
          const buffer = data?.audio;
          if (!buffer || typeof buffer.getChannelData !== "function" || buffer.length < 1) throw new Error("Kokoro returned an empty audio chunk.");
          if (buffer.sampleRate !== 24000) throw new Error(`Unexpected Kokoro sample rate: ${buffer.sampleRate} Hz.`);
          if (!Array.isArray(data.words) || data.words.length !== data.wtimes?.length || data.words.length !== data.wdurations?.length || !data.words.length) {
            throw new Error("Kokoro did not return complete word-alignment metadata; no narration was saved.");
          }
          const chunkDuration = buffer.length / buffer.sampleRate;
          const timedWords = data.words.map((word, index) => ({
            text: String(word).trim(),
            start: Math.max(0, Number(data.wtimes[index])),
            end: Math.min(chunkDuration * 1000, Number(data.wtimes[index]) + Number(data.wdurations[index])),
          }));
          if (timedWords.some((word) => !word.text || !Number.isFinite(word.start) || !Number.isFinite(word.end) || word.end <= word.start)) {
            throw new Error("Kokoro returned invalid word timing data; no narration was saved.");
          }
          sceneWords.push(...timedWords.map((word) => ({ ...word, start: word.start + sceneSeconds * 1000, end: word.end + sceneSeconds * 1000 })));
          sceneSeconds += chunkDuration;
          audioBuffers.push(buffer);
        }
        if (sceneSeconds < 1 || sceneSeconds > 30) throw new Error(`Generated audio for scene ${scene.order} is ${sceneSeconds.toFixed(1)} seconds; each scene must be 1–30 seconds.`);
        cues.push(...buildSceneCues(sceneWords, scene.order, elapsed));
        sceneDurations.push(Math.round(sceneSeconds * 1000) / 1000);
        elapsed += sceneSeconds;
      }

      const blob = makeWav(audioBuffers);
      if (blob.size < 44) throw new Error("Kokoro returned no WAV samples.");
      const pcmBytes = new Uint8Array(await blob.slice(44).arrayBuffer());
      let peak = 0;
      for (let offset = 0; offset < pcmBytes.length; offset += 2) peak = Math.max(peak, Math.abs(new DataView(pcmBytes.buffer, pcmBytes.byteOffset + offset, 2).getInt16(0, true)));
      if (peak < 50) throw new Error("Generated audio is silent or nearly silent; no narration was saved.");
      onProgress({ phase: "complete", percent: 100, detail: `WAV and timestamped captions ready · ${backend.toUpperCase()}` });
      return { blob, cues, duration: elapsed, sceneDurations, voice: KOKORO_VOICE, sampleRate: 24000, backend };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${backend.toUpperCase()}${activeScene ? ` at scene ${activeScene + 1}` : ""}: ${message}`);
      if (backend === backends.at(-1)) throw new Error(`Kokoro local synthesis failed. ${failures.join(" | ")}`);
      onProgress({ phase: "fallback", percent: 0, detail: `WebGPU failed; restarting on WASM…` });
    } finally {
      tts.clear();
      if (tts.ww) tts.ww.terminate();
      audioContext.close().catch(() => {});
    }
  }
  throw new Error(`Kokoro local synthesis failed. ${failures.join(" | ")}`);
}
