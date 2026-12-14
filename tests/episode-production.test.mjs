import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { validateEpisodeProject } from "../server/episode-validation.mjs";
import { createEpisodeApiServer } from "../server/app.mjs";
import { classifyEpisodeScene, createEpisodeSceneSvgLayers } from "../src/lib/episodes/sceneArt.mjs";
import { computeSceneDurations, makeSubtitleCues, subtitlesToSrt, subtitlesToVtt, validateProductionTimeline } from "../src/lib/episodes/production-core.mjs";
import { audioBufferToWav } from "../src/lib/episodes/wav.mjs";

const maryCeleste = JSON.parse(await readFile(new URL("../exports/mary-celeste-episode.json", import.meta.url), "utf8"));

function makeTunguskaProject() {
  const fragments = [
    "Before dawn in 1908, a brilliant fireball crossed Siberia's remote skies.",
    "Minutes later, an enormous blast flattened forest near the Podkamennaya Tunguska River.",
    "No crater appeared, complicating early guesses about what had struck the ground.",
    "The explosion knocked people down far away and shattered windows in settlements.",
    "Years passed before Leonid Kulik led a scientific expedition into the devastated region.",
    "He found miles of scorched trees radiating outward from a strangely empty center.",
    "Local Evenki accounts described a thunderous sky and a blinding flash.",
    "Scientists now favor an airburst, likely from a small asteroid or comet.",
    "Yet no fragment or crater settled every question about the precise object.",
    "Over Siberia, the forest still records a cosmic mystery without a confirmed culprit.",
  ];
  const project = structuredClone(maryCeleste);
  project.schemaVersion = 3;
  project.id = "6f14ce82-1290-459a-904d-03445c1d740e";
  project.title = "Tunguska: The Siberian Airburst";
  project.topic = "The 1908 Tunguska event and the mystery of its airburst";
  project.script = { language: "en", text: fragments.join(" "), targetDurationSeconds: 55 };
  project.scenes = project.scenes.slice(0, fragments.length).map((scene, index) => ({
    ...scene,
    id: `7f14ce82-1290-459a-904d-${String(index + 1).padStart(12, "0")}`,
    order: index + 1,
    narrationText: fragments[index],
    visualDescription: `Scene ${index + 1}: cinematic historical reconstruction of the Tunguska event with period-accurate Siberian landscape details and restrained documentary atmosphere.`,
    imagePrompt: `${project.styleProfile.promptPrefix}. A historically grounded Siberian forest scene ${index + 1}, cinematic vertical composition, layered foreground, atmospheric light, no modern objects.`,
    metadata: {
      setting: index < 2 ? "Remote Siberian forest" : index < 6 ? "Tunguska expedition site" : "Siberian research landscape",
      timePeriod: index < 4 ? "June 1908" : "1927 to present day",
      subjects: [index < 6 ? "Siberian forest" : "Tunguska researchers"],
      mood: ["tense", "urgent", "curious", "somber", "curious", "reflective", "quiet", "curious", "somber", "hopeful"][index],
      shotType: ["establishing", "wide", "detail", "medium", "tracking", "aerial", "medium", "close-up", "detail", "establishing"][index],
    },
    transition: ["dissolve", "zoom", "flash", "whip"][index % 4],
  }));
  project.timeline.sceneIds = project.scenes.map((scene) => scene.id);
  project.production = null;
  return project;
}

async function startApi(dataDirectory, options = {}) {
  const server = createEpisodeApiServer({ dataDirectory, ...options });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return {
    server,
    url: `http://127.0.0.1:${server.address().port}`,
    async close() { await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }); },
  };
}

test("Mary Celeste JSON migrates and imports through the actual API without changing Doss", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "mary-import-phase3-"));
  const api = await startApi(directory);
  t.after(async () => { await api.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const importResponse = await fetch(`${api.url}/api/episodes/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(maryCeleste) });
  assert.equal(importResponse.status, 201);
  const created = (await importResponse.json()).episode;
  assert.equal(created.schemaVersion, 3);
  assert.equal(created.production.narrationVoice, "en-US-AndrewNeural");
  assert.equal(created.production.narrationAssetId, null);
  assert.equal(created.scenes.length, 12);
  assert.equal(validateEpisodeProject(created).valid, true);
  const sceneDurations = computeSceneDurations(created.scenes, 58);
  const subtitleCues = makeSubtitleCues(created.scenes, sceneDurations);
  const updated = await fetch(`${api.url}/api/episodes/${created.id}`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...created, production: { ...created.production, sceneDurations, subtitleCues } }),
  });
  assert.equal(updated.status, 200);
  const readResponse = await fetch(`${api.url}/api/episodes/${created.id}`);
  assert.equal(readResponse.status, 200);
  const roundTrip = await readResponse.json();
  assert.equal(roundTrip.episode.title, "The Mary Celeste: A Ship Without Its Crew");
  assert.equal(roundTrip.episode.scenes.length, 12);
  assert.equal(roundTrip.episode.production.sceneDurations.length, 12);
  assert.ok(roundTrip.episode.production.subtitleCues.length > 12);
});

test("arbitrary 10-scene imported episode passes the same API and derives a timed production", async (t) => {
  const project = makeTunguskaProject();
  const validation = validateEpisodeProject(project);
  assert.equal(validation.valid, true, validation.errors.join(" "));
  const art = createEpisodeSceneSvgLayers(project.scenes[0], project.styleProfile, 1);
  assert.ok(["maritime", "mountain", "archive", "city", "portrait", "landscape", "artifact"].includes(art.kind));
  assert.match(art.subject, /<svg/);
  const durations = computeSceneDurations(project.scenes, project.script.targetDurationSeconds);
  const cues = makeSubtitleCues(project.scenes, durations);
  const timeline = validateProductionTimeline(project.scenes, durations, cues);
  assert.equal(timeline.valid, true, timeline.errors.join(" "));
  assert.equal(durations.length, 10);
  assert.ok(Math.abs(timeline.duration - 55) < 0.1);
  assert.ok(cues.length > project.scenes.length);
  assert.ok(cues.every((cue) => cue.sceneOrder >= 1 && cue.sceneOrder <= 10));
  assert.match(subtitlesToSrt(cues), /^1\n00:00:/);
  assert.match(subtitlesToVtt(cues), /^WEBVTT\n\n1\n00:00:/);
  project.production = { sceneDurations: durations, subtitleCues: cues, narrationAssetId: null, musicAssetId: null, soundEffects: [] };
  assert.equal(validateEpisodeProject(project).valid, true);
  const directory = await mkdtemp(path.join(os.tmpdir(), "arbitrary-import-phase3-"));
  const api = await startApi(directory);
  t.after(async () => { await api.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const importedResponse = await fetch(`${api.url}/api/episodes/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(project) });
  assert.equal(importedResponse.status, 201);
  const imported = (await importedResponse.json()).episode;
  assert.equal(imported.scenes.length, 10);
  assert.equal(imported.production.sceneDurations.length, 10);
  assert.equal(imported.production.narrationVoice, "en-US-AndrewNeural");
  const voiceAsset = { id: "83a1d69c-12f0-4c56-a833-6723ea8b3101", fileName: "narration.wav", mediaType: "audio/wav", sizeBytes: 1024, kind: "narration" };
  project.assets = [voiceAsset];
  project.production = { sceneDurations: durations, subtitleCues: cues, narrationAssetId: voiceAsset.id, musicAssetId: null, soundEffects: [] };
  assert.equal(validateEpisodeProject(project).valid, true, "server schema accepts locally referenced user narration metadata");
  const badReference = structuredClone(project);
  badReference.production.narrationAssetId = "93a1d69c-12f0-4c56-a833-6723ea8b3101";
  assert.equal(validateEpisodeProject(badReference).valid, false);
});

test("Azure narration API stays disabled without credentials and never returns synthetic placeholder audio", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "azure-disabled-"));
  let synthesisCalls = 0;
  const api = await startApi(directory, { speechEnv: {}, speechSynthesize: async () => { synthesisCalls++; throw new Error("must not run"); } });
  t.after(async () => { await api.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const imported = await fetch(`${api.url}/api/episodes/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(maryCeleste) });
  assert.equal(imported.status, 201);
  const episode = (await imported.json()).episode;
  const status = await fetch(`${api.url}/api/speech/status`);
  assert.equal((await status.json()).configured, false);
  const response = await fetch(`${api.url}/api/episodes/${episode.id}/narration`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voiceName: "en-US-AndrewNeural" }) });
  assert.equal(response.status, 503);
  const failure = await response.json();
  assert.equal(failure.code, "AZURE_SPEECH_NOT_CONFIGURED");
  assert.equal("audioBase64" in failure, false);
  assert.equal(synthesisCalls, 0);
});

test("Mary Celeste narration route returns an explicitly mocked WAV and cue payload", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "azure-mocked-mary-"));
  const expectedVoice = "en-US-AndrewNeural";
  const speechEnv = { AZURE_SPEECH_ENABLED: "true", AZURE_SPEECH_KEY: "test-not-a-real-secret", AZURE_SPEECH_REGION: "test-region" };
  const api = await startApi(directory, {
    speechEnv,
    speechVoices: async () => ({ voices: [expectedVoice], defaultVoice: expectedVoice, verified: true }),
    speechSynthesize: async ({ text, voiceName, scenes }) => {
      assert.equal(text, maryCeleste.script.text);
      assert.equal(voiceName, expectedVoice);
      assert.equal(scenes.length, 12);
      return { audio: Buffer.from("RIFF\u0000\u0000\u0000\u0000WAVEfmt "), audioDuration: 58, voiceName: expectedVoice, cues: [{ start: 0.12, end: 0.54, text: "A phrase from the actual synthesized audio.", sceneOrder: 1 }] };
    },
  });
  t.after(async () => { await api.close().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const imported = await fetch(`${api.url}/api/episodes/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(maryCeleste) });
  const episode = (await imported.json()).episode;
  const response = await fetch(`${api.url}/api/episodes/${episode.id}/narration`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voiceName: expectedVoice }) });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(Buffer.from(result.audioBase64, "base64").subarray(0, 4).toString(), "RIFF");
  assert.equal(result.voiceName, expectedVoice);
  assert.deepEqual(result.cues[0], { start: 0.12, end: 0.54, text: "A phrase from the actual synthesized audio.", sceneOrder: 1 });
  assert.equal(result.sourceText, maryCeleste.script.text);
});

test("scene duration and subtitle edits are rejected when they break timeline order or bounds", () => {
  const durations = computeSceneDurations(maryCeleste.scenes, 58);
  const cues = makeSubtitleCues(maryCeleste.scenes, durations);
  assert.equal(validateProductionTimeline(maryCeleste.scenes, durations, cues).valid, true);
  const badDurations = [...durations]; badDurations[0] = 31;
  assert.equal(validateProductionTimeline(maryCeleste.scenes, badDurations, cues).valid, false);
  const badCues = [...cues, { start: 0, end: 2, text: "Out of sequence", sceneOrder: 1 }];
  assert.equal(validateProductionTimeline(maryCeleste.scenes, durations, badCues).valid, false);
});

test("downloadable user-audio mix is encoded as a valid PCM WAV container", async () => {
  const channels = [new Float32Array([-1, 0, 1]), new Float32Array([0.5, -0.5, 0])];
  const fakeBuffer = { numberOfChannels: 2, length: 3, sampleRate: 48_000, getChannelData: (channel) => channels[channel] };
  const wav = audioBufferToWav(fakeBuffer);
  assert.equal(wav.type, "audio/wav");
  const bytes = new Uint8Array(await wav.arrayBuffer());
  assert.equal(bytes.length, 44 + 3 * 2 * 2);
  assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), "RIFF");
  assert.equal(new TextDecoder().decode(bytes.slice(8, 12)), "WAVE");
  assert.equal(new TextDecoder().decode(bytes.slice(36, 40)), "data");
});

test("SVG scene art selects distinct archetypes from scene descriptions and emits layered vector assets", () => {
  const shipScene = maryCeleste.scenes[0];
  const archiveScene = maryCeleste.scenes[8];
  const shipLayers = createEpisodeSceneSvgLayers(shipScene, maryCeleste.styleProfile, 1);
  const archiveLayers = createEpisodeSceneSvgLayers(archiveScene, maryCeleste.styleProfile, 9);
  assert.equal(classifyEpisodeScene(shipScene), "maritime");
  assert.equal(classifyEpisodeScene(archiveScene), "archive");
  assert.notEqual(shipLayers.kind, archiveLayers.kind);
  for (const layers of [shipLayers, archiveLayers]) {
    for (const svg of [layers.background, layers.subject, layers.foreground]) {
      assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(svg, /<\/svg>$/);
      assert.match(svg, /<path|<rect|<circle/);
    }
  }
  assert.notEqual(shipLayers.subject, archiveLayers.subject);
});
