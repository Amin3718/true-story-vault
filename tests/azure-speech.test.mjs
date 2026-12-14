import assert from "node:assert/strict";
import test from "node:test";
import { cuesToCaptionChunks } from "../src/lib/episodes/production-core.mjs";
import {
  AZURE_VOICE_FALLBACK,
  DEFAULT_AZURE_VOICE,
  getAzureSpeechStatus,
  listAvailableAndrewVoices,
  synthesizeAzureSpeech,
  wordBoundariesToSubtitleCues,
} from "../server/providers/azure-speech.mjs";

const keyEnv = { AZURE_SPEECH_ENABLED: "true", AZURE_SPEECH_KEY: "test-only-not-a-real-key", AZURE_SPEECH_REGION: "eastus" };
const script = "Andrew tells a brief story. The next sentence follows.";
const scenes = [
  { order: 1, narrationText: "Andrew tells a brief story." },
  { order: 2, narrationText: "The next sentence follows." },
];

function fakeSdk(voiceNames = [DEFAULT_AZURE_VOICE]) {
  const spoken = [];
  const config = { speechSynthesisVoiceName: "", speechSynthesisOutputFormat: null };
  class SpeechSynthesizer {
    constructor(settings) { this.config = settings; this.wordBoundary = () => {}; }
    async getVoicesAsync(locale) { assert.equal(locale, "en-US"); return { voices: voiceNames.map((name) => ({ name })) }; }
    speakTextAsync(text, done) {
      spoken.push({ text, voice: this.config.speechSynthesisVoiceName });
      const tokens = [...text.matchAll(/\S+/gu)];
      tokens.forEach((token, index) => this.wordBoundary(this, {
        text: token[0], textOffset: token.index, wordLength: token[0].length,
        audioOffset: index * 500_000_000, duration: 350_000_000,
      }));
      done({ audioData: Uint8Array.from([82, 73, 70, 70, 1, 2, 3, 4]).buffer, audioDuration: tokens.length * 500_000_000, errorDetails: "" });
    }
    close(done) { done?.(); }
  }
  return {
    spoken,
    SpeechSynthesisOutputFormat: { Riff24Khz16BitMonoPcm: "riff24" },
    SpeechConfig: { fromSubscription(key, region) { assert.equal(key, keyEnv.AZURE_SPEECH_KEY); assert.equal(region, keyEnv.AZURE_SPEECH_REGION); return config; } },
    SpeechSynthesizer,
  };
}

test("Azure provider reports missing credentials without claiming narration is ready", () => {
  const status = getAzureSpeechStatus({});
  assert.equal(status.configured, false);
  assert.deepEqual(status.missing, ["AZURE_SPEECH_ENABLED=true (explicit opt-in)", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"]);
  assert.match(status.message, /synthesized/);
});

test("Andrew Neural voice availability is verified from the configured service response", async () => {
  const sdk = fakeSdk([DEFAULT_AZURE_VOICE, AZURE_VOICE_FALLBACK]);
  const result = await listAvailableAndrewVoices({ env: keyEnv, sdk });
  assert.equal(result.verified, true);
  assert.deepEqual(result.voices, [DEFAULT_AZURE_VOICE, AZURE_VOICE_FALLBACK]);
  assert.equal(result.defaultVoice, DEFAULT_AZURE_VOICE);
});

test("Andrew multilingual is selected only after service voice-list confirmation", async () => {
  const sdk = fakeSdk([AZURE_VOICE_FALLBACK]);
  const result = await synthesizeAzureSpeech({ text: script, scenes, env: keyEnv, sdk });
  assert.equal(result.voiceName, AZURE_VOICE_FALLBACK);
  assert.equal(sdk.spoken[0].voice, AZURE_VOICE_FALLBACK);
  assert.equal(result.audio.subarray(0, 4).toString(), "RIFF");
  assert.equal(result.cues[0].text, "Andrew tells a brief story.");
  assert.equal(result.cues.at(-1).text, "The next sentence follows.");
  assert.ok(result.cues.every((cue) => cue.end > cue.start));
});

test("word-boundary timestamps become phrase subtitles with audio-derived times and scene mapping", () => {
  const boundaries = [
    { text: "Hello", textOffset: 0, audioOffset: 0, duration: 3_000_000 },
    { text: "there.", textOffset: 6, audioOffset: 4_500_000, duration: 2_500_000 },
    { text: "Again", textOffset: 13, audioOffset: 9_000_000, duration: 3_000_000 },
    { text: "now.", textOffset: 19, audioOffset: 13_000_000, duration: 3_000_000 },
  ];
  const cues = wordBoundariesToSubtitleCues(boundaries, [
    { order: 1, narrationText: "Hello there." },
    { order: 2, narrationText: "Again now." },
  ], 2);
  assert.deepEqual(cues, [
    { start: 0, end: 0.7, text: "Hello there.", sceneOrder: 1, words: [{ text: "Hello", start: 0, end: 0.3 }, { text: "there.", start: 0.45, end: 0.7 }] },
    { start: 0.9, end: 1.6, text: "Again now.", sceneOrder: 2, words: [{ text: "Again", start: 0.9, end: 1.2 }, { text: "now.", start: 1.3, end: 1.6 }] },
  ]);
  const chunks = cuesToCaptionChunks(cues);
  assert.equal(chunks[1].words[1].start, 1.3, "renderer gets exact word-boundary offsets, not a phrase-duration estimate");
});

test("a requested Andrew voice absent from both verified names never silently substitutes another voice", async () => {
  const sdk = fakeSdk(["en-US-GuyNeural"]);
  await assert.rejects(synthesizeAzureSpeech({ text: script, scenes, env: keyEnv, sdk }), { code: "AZURE_VOICE_UNAVAILABLE", statusCode: 422 });
  assert.equal(sdk.spoken.length, 0);
});
