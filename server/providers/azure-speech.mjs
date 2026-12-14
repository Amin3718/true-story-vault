import * as SpeechSDK from "microsoft-cognitiveservices-speech-sdk";

export const DEFAULT_AZURE_VOICE = "en-US-AndrewNeural";
export const AZURE_VOICE_FALLBACK = "en-US-AndrewMultilingualNeural";
const MAX_SYNTHESIS_CHARACTERS = 1600;
const TICKS_PER_SECOND = 10_000_000;

export function getAzureSpeechStatus(env = process.env) {
  const missing = [];
  if (env.AZURE_SPEECH_ENABLED !== "true") missing.push("AZURE_SPEECH_ENABLED=true (explicit opt-in)");
  if (!env.AZURE_SPEECH_KEY) missing.push("AZURE_SPEECH_KEY");
  if (!env.AZURE_SPEECH_REGION) missing.push("AZURE_SPEECH_REGION");
  return {
    provider: "azure-speech-sdk",
    configured: missing.length === 0,
    missing,
    voice: DEFAULT_AZURE_VOICE,
    message: missing.length ? "Azure Speech is not configured; no narration has been synthesized." : "Credentials configured. Check service voice availability before synthesis.",
  };
}

function createClient(env, sdk) {
  const status = getAzureSpeechStatus(env);
  if (!status.configured) {
    const error = new Error(`Azure Speech synthesis requires ${status.missing.join(" and ")}. No audio was generated.`);
    error.code = "AZURE_SPEECH_NOT_CONFIGURED";
    error.statusCode = 503;
    throw error;
  }
  const config = sdk.SpeechConfig.fromSubscription(env.AZURE_SPEECH_KEY, env.AZURE_SPEECH_REGION);
  config.speechSynthesisOutputFormat = sdk.SpeechSynthesisOutputFormat.Riff24Khz16BitMonoPcm;
  return config;
}

function closeSynthesizer(synthesizer) {
  return new Promise((resolve) => synthesizer.close(() => resolve(), () => resolve()));
}

async function withSynthesizer(env, sdk, voiceName, callback) {
  const config = createClient(env, sdk);
  if (voiceName) config.speechSynthesisVoiceName = voiceName;
  const synthesizer = new sdk.SpeechSynthesizer(config);
  try {
    return await callback(synthesizer);
  } finally {
    await closeSynthesizer(synthesizer);
  }
}

function synthesisError(message, code = "AZURE_SPEECH_FAILED", statusCode = 502) {
  const error = new Error(message || "Azure Speech synthesis failed.");
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

export async function listAvailableAndrewVoices({ env = process.env, sdk = SpeechSDK } = {}) {
  return withSynthesizer(env, sdk, undefined, async (synthesizer) => {
    const result = await synthesizer.getVoicesAsync("en-US");
    if (result.errorDetails) throw synthesisError("Azure Speech could not verify available English voices. Check the Speech resource region and credentials.");
    const names = new Set((result.voices ?? []).map((voice) => voice.name));
    return {
      voices: [DEFAULT_AZURE_VOICE, AZURE_VOICE_FALLBACK].filter((name) => names.has(name)),
      defaultVoice: names.has(DEFAULT_AZURE_VOICE) ? DEFAULT_AZURE_VOICE : names.has(AZURE_VOICE_FALLBACK) ? AZURE_VOICE_FALLBACK : null,
      verified: true,
    };
  });
}

function cleanWordBoundary(event) {
  return {
    text: String(event.text ?? ""),
    textOffset: Number(event.textOffset),
    wordLength: Number(event.wordLength),
    audioOffset: Number(event.audioOffset),
    duration: Number(event.duration),
  };
}

export function wordBoundariesToSubtitleCues(boundaries, scenes, audioDuration) {
  const words = [];
  let textOffset = 0;
  for (const scene of scenes) {
    const tokens = [...String(scene.narrationText).matchAll(/\S+/gu)];
    for (const token of tokens) {
      const start = textOffset + token.index;
      words.push({ start, end: start + token[0].length, sceneOrder: scene.order });
    }
    textOffset += String(scene.narrationText).length + 1;
  }
  const timed = boundaries
    .filter((item) => item.text.trim() && Number.isFinite(item.audioOffset) && item.audioOffset >= 0 && item.audioOffset / TICKS_PER_SECOND < audioDuration)
    .map((item) => {
      const start = item.audioOffset / TICKS_PER_SECOND;
      const rawEnd = (item.audioOffset + (Number.isFinite(item.duration) && item.duration > 0 ? item.duration : 0)) / TICKS_PER_SECOND;
      const sceneOrder = words.find((word) => item.textOffset >= word.start && item.textOffset < word.end)?.sceneOrder ?? 1;
      return { text: item.text.trim(), start, end: Math.min(audioDuration, Math.max(start + 0.02, rawEnd)), sceneOrder };
    })
    .sort((a, b) => a.start - b.start);
  const cues = [];
  let group = [];
  const flush = () => {
    if (!group.length) return;
    const start = group[0].start;
    const end = Math.max(start + 0.04, group.at(-1).end);
    cues.push({
      start: Number(start.toFixed(3)),
      end: Number(Math.min(audioDuration, end).toFixed(3)),
      text: group.map((word) => word.text).join(" "),
      sceneOrder: group[0].sceneOrder,
      words: group.map((word) => ({ text: word.text, start: Number(word.start.toFixed(3)), end: Number(Math.min(audioDuration, word.end).toFixed(3)) })),
    });
    group = [];
  };
  timed.forEach((word, index) => {
    if (group.length && (group.length >= 5 || group[0].sceneOrder !== word.sceneOrder)) flush();
    group.push(word);
    if (/[.!?;:]$/.test(word.text) || index === timed.length - 1) flush();
  });
  return cues;
}

export async function synthesizeAzureSpeech({ text, voiceName = DEFAULT_AZURE_VOICE, scenes, env = process.env, sdk = SpeechSDK }) {
  const normalized = typeof text === "string" ? text.trim() : "";
  if (!normalized || normalized.length > MAX_SYNTHESIS_CHARACTERS) throw synthesisError(`Narration text must contain 1–${MAX_SYNTHESIS_CHARACTERS} characters.`, "NARRATION_TEXT_INVALID", 400);
  if (!Array.isArray(scenes) || !scenes.length) throw synthesisError("Episode scenes are required for synchronized subtitles.", "NARRATION_SCENES_INVALID", 400);
  const available = await listAvailableAndrewVoices({ env, sdk });
  const selectedVoice = available.voices.includes(voiceName)
    ? voiceName
    : voiceName === DEFAULT_AZURE_VOICE ? available.defaultVoice : null;
  if (!selectedVoice) {
    const error = synthesisError(available.defaultVoice
      ? `The selected voice ${voiceName} was not verified in this Speech resource. Choose the verified voice ${available.defaultVoice}.`
      : "Neither en-US-AndrewNeural nor en-US-AndrewMultilingualNeural is available in the configured Speech resource region.", "AZURE_VOICE_UNAVAILABLE", 422);
    error.details = available;
    throw error;
  }
  return withSynthesizer(env, sdk, selectedVoice, (synthesizer) => new Promise((resolve, reject) => {
    const wordBoundaries = [];
    synthesizer.wordBoundary = (_sender, event) => wordBoundaries.push(cleanWordBoundary(event));
    synthesizer.speakTextAsync(normalized, (result) => {
      if (result.errorDetails || !result.audioData?.byteLength) {
        reject(synthesisError(result.errorDetails || "Azure returned an empty speech audio result."));
        return;
      }
      const audioDuration = Number(result.audioDuration) / TICKS_PER_SECOND;
      const cues = wordBoundariesToSubtitleCues(wordBoundaries, scenes, audioDuration);
      if (!cues.length) {
        reject(synthesisError("Azure generated audio but did not return word-boundary timing. The result was not accepted because synchronized subtitles are required."));
        return;
      }
      resolve({ audio: Buffer.from(result.audioData), audioDuration, cues, voiceName: selectedVoice, wordBoundaries });
    }, (error) => reject(synthesisError(String(error))));
  }));
}
