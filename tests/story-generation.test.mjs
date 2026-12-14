import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createEpisodeApiServer } from "../server/app.mjs";
import { createEmptyEpisode, EpisodeFileStore } from "../server/episode-store.mjs";
import { normalizeGeneratedStory, generateDocumentaryStory } from "../server/story-generation.mjs";
import { getOpenAIStoryProviderStatus } from "../server/providers/openai.mjs";
import { EPISODE_SCHEMA_VERSION, DEFAULT_VISUAL_STYLE } from "../server/episode-store-constants.mjs";

function makeRawStory() {
  const fragments = [];
  for (let scene = 0; scene < 12; scene++) {
    fragments.push(Array.from({ length: 10 }, (_, word) => `token${scene * 10 + word}`).join(" "));
  }
  const promptPrefix = "Cinematic painterly documentary, muted amber and slate palette, fine 35mm film grain";
  return {
    script: fragments.join(" "),
    targetDurationSeconds: 51,
    styleProfile: {
      name: "Quiet archival cinema",
      visualStyle: "Painterly cinematic documentary illustration with textured archival surfaces.",
      palette: ["#263746", "#D1A35D", "#E8DDC9", "#752F2B"],
      lighting: "Soft directional window light with restrained atmospheric haze.",
      cameraLanguage: "Slow deliberate push-ins, stable horizon, intimate detail inserts.",
      consistencyRules: ["Keep the same warm archival grain.", "Preserve muted amber and slate colors.", "Avoid modern objects in period scenes."],
      promptPrefix,
    },
    scenes: fragments.map((narrationText, index) => ({
      order: index + 1,
      narrationText,
      visualDescription: `Scene ${index + 1}: an evocative documentary tableau with readable period details and quiet environmental motion.`,
      imagePrompt: `A carefully composed archival-era scene ${index + 1}, readable period details, layered foreground and distant horizon, cinematic framing.`,
      metadata: {
        setting: "A weathered research station",
        timePeriod: "Mid twentieth century",
        subjects: ["A field researcher"],
        mood: index < 4 ? "curious" : "hopeful",
        shotType: index === 0 ? "establishing" : "medium",
      },
      transition: index % 2 ? "dissolve" : "zoom",
    })),
  };
}

async function startApi(dataDirectory, options = {}) {
  const server = createEpisodeApiServer({ dataDirectory, ...options });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      });
    },
  };
}

async function jsonRequest(baseUrl, route, options) {
  const response = await fetch(`${baseUrl}${route}`, options);
  return { response, body: await response.json() };
}

const providerEnv = {
  AI_PROVIDER: "openai",
  OPENAI_API_KEY: "test-only-server-key",
  OPENAI_MODEL: "configured-json-schema-model",
};

function mockFetchFor(rawStory, seen = {}) {
  return async (url, options) => {
    seen.url = url;
    seen.options = options;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(rawStory) } }] }), { status: 200 });
  };
}

test("provider configuration is reported without exposing a key and missing config never calls a provider", async () => {
  const status = getOpenAIStoryProviderStatus({});
  assert.equal(status.configured, false);
  assert.deepEqual(status.missing, ["AI_PROVIDER", "OPENAI_API_KEY", "OPENAI_MODEL"]);
  assert.equal(JSON.stringify(status).includes("test-only"), false);

  let calls = 0;
  await assert.rejects(
    generateDocumentaryStory({ topic: "A topic", visualStylePreference: DEFAULT_VISUAL_STYLE, env: {}, fetchImpl: async () => { calls++; throw new Error("must not run"); } }),
    (error) => error.code === "AI_NOT_CONFIGURED" && error.statusCode === 503,
  );
  assert.equal(calls, 0);
});

test("OpenAI server adapter requests strict JSON and uses the chosen visual style", async () => {
  const raw = makeRawStory();
  const seen = {};
  const progress = [];
  const selectedStyle = "Woodblock print, deep cobalt and warm copper palette, crisp silhouettes";
  const story = await generateDocumentaryStory({
    topic: "The lost expedition to an icebound island",
    visualStylePreference: selectedStyle,
    env: providerEnv,
    fetchImpl: mockFetchFor(raw, seen),
    onProgress: (event) => progress.push(event),
  });

  assert.equal(seen.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(seen.options.headers.authorization, "Bearer test-only-server-key");
  assert.equal(JSON.stringify(seen.options.body).includes("test-only-server-key"), false);
  const request = JSON.parse(seen.options.body);
  assert.equal(request.response_format.type, "json_schema");
  assert.equal(request.response_format.json_schema.strict, true);
  assert.equal(request.messages[0].role, "system");
  assert.ok(request.messages[1].content.includes(selectedStyle));
  assert.equal(story.scenes.length, 12);
  assert.equal(story.timeline.duration, 0);
  assert.deepEqual(story.timeline.sceneIds, story.scenes.map((scene) => scene.id));
  assert.equal(new Set(story.scenes.map((scene) => scene.id)).size, 12);
  assert.ok(story.scenes.every((scene) => scene.imagePrompt.startsWith(story.styleProfile.promptPrefix)));
  assert.equal(story.script.text, raw.script);
  assert.ok(progress.some((event) => event.stage === "generating"));
  assert.ok(progress.some((event) => event.stage === "validating"));
  assert.equal(progress.at(-1).stage, "ready");

  const tempDirectory = await mkdtemp(path.join(os.tmpdir(), "story-schema-"));
  const store = new EpisodeFileStore(tempDirectory);
  const saved = await store.createEpisode({ title: "Test generated story", topic: "The lost expedition to an icebound island", visualStylePreference: selectedStyle });
  await store.updateEpisode(saved.id, { ...saved, ...story });
  const roundTrip = await store.readEpisode(saved.id);
  assert.equal(roundTrip.scenes.length, 12);
  assert.equal(roundTrip.styleProfile.promptPrefix, story.styleProfile.promptPrefix);
  await rm(tempDirectory, { recursive: true, force: true });
});

test("strict validation rejects scene/script mismatch and out-of-range durations", () => {
  const raw = makeRawStory();
  raw.scenes[3].narrationText = "a different scene fragment";
  assert.throws(() => normalizeGeneratedStory(raw), (error) => error.code === "AI_OUTPUT_INVALID");

  const tooLong = makeRawStory();
  tooLong.targetDurationSeconds = 61;
  assert.throws(() => normalizeGeneratedStory(tooLong), (error) => error.code === "AI_OUTPUT_INVALID");
});

test("generation endpoint reports missing config and does not persist a proposal", async (t) => {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "story-unconfigured-"));
  const api = await startApi(dataDirectory, { storyEnv: {}, storyFetch: async () => { throw new Error("should not call external provider"); } });
  t.after(async () => {
    await api.close().catch(() => {});
    await rm(dataDirectory, { recursive: true, force: true });
  });

  const status = await jsonRequest(api.baseUrl, "/api/ai/status");
  assert.equal(status.body.configured, false);
  assert.deepEqual(status.body.missing, ["AI_PROVIDER", "OPENAI_API_KEY", "OPENAI_MODEL"]);
  assert.equal(Object.hasOwn(status.body, "apiKey"), false);

  const created = await jsonRequest(api.baseUrl, "/api/episodes", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Unconfigured draft", topic: "A test topic" }),
  });
  const attempted = await jsonRequest(api.baseUrl, `/api/episodes/${created.body.episode.id}/generate-story`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: "A test topic", visualStylePreference: DEFAULT_VISUAL_STYLE }),
  });
  assert.equal(attempted.response.status, 503);
  assert.equal(attempted.body.code, "AI_NOT_CONFIGURED");
  assert.match(attempted.body.error, /AI_PROVIDER, OPENAI_API_KEY, OPENAI_MODEL/);
  const unchanged = await jsonRequest(api.baseUrl, `/api/episodes/${created.body.episode.id}`);
  assert.equal(unchanged.body.episode.script.text, "");
});

test("mocked generation returns an unsaved proposal; only accepting it updates that episode", async (t) => {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "story-acceptance-"));
  const api = await startApi(dataDirectory, { storyEnv: providerEnv, storyFetch: mockFetchFor(makeRawStory()) });
  t.after(async () => {
    await api.close().catch(() => {});
    await rm(dataDirectory, { recursive: true, force: true });
  });
  const selectedStyle = "Noir ink illustration in dusty blue with red accents";
  const first = await jsonRequest(api.baseUrl, "/api/episodes", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Generated episode", topic: "A test topic", visualStylePreference: selectedStyle }),
  });
  const second = await jsonRequest(api.baseUrl, "/api/episodes", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Untouched episode", topic: "Another topic" }),
  });

  const response = await fetch(`${api.baseUrl}/api/episodes/${first.body.episode.id}/generate-story`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic: "The lost expedition to an icebound island", visualStylePreference: selectedStyle }),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const stream = await response.text();
  const events = [...stream.matchAll(/event: ([^\n]+)\ndata: ([^\n]+)\n\n/g)].map(([, name, data]) => [name, JSON.parse(data)]);
  assert.ok(events.some(([name, data]) => name === "progress" && data.stage === "generating"));
  const result = events.find(([name]) => name === "result");
  assert.ok(result);
  assert.equal(result[1].story.scenes.length, 12);

  const beforeAccept = await jsonRequest(api.baseUrl, `/api/episodes/${first.body.episode.id}`);
  assert.equal(beforeAccept.body.episode.script.text, "");
  const proposal = result[1].story;
  const accepted = await jsonRequest(api.baseUrl, `/api/episodes/${first.body.episode.id}`, {
    method: "PUT", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...beforeAccept.body.episode, ...proposal }),
  });
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.body.episode.scenes.length, 12);
  assert.equal(accepted.body.episode.styleProfile.promptPrefix, proposal.styleProfile.promptPrefix);
  const other = await jsonRequest(api.baseUrl, `/api/episodes/${second.body.episode.id}`);
  assert.equal(other.body.episode.script.text, "");
  assert.equal(other.body.episode.scenes.length, 0);
  assert.equal(accepted.body.episode.visualStylePreference, selectedStyle);
});

test("existing schema version one projects migrate without losing independent draft content", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "story-migration-"));
  const id = "1049c50a-4dee-49e0-93d1-7f1554db825e";
  const old = {
    schemaVersion: 1, id, title: "Legacy episode", topic: "Legacy topic",
    createdAt: "2026-12-10T12:00:00.000Z", updatedAt: "2026-12-10T12:00:00.000Z", status: "draft",
    script: { language: "en", text: "", targetDurationSeconds: null }, styleProfile: null, scenes: [], assets: [],
    narration: null, subtitles: null, music: null, timeline: { duration: 0, sceneIds: [] },
  };
  await writeFile(path.join(directory, `${id}.json`), JSON.stringify(old));
  const store = new EpisodeFileStore(directory);
  const migrated = await store.readEpisode(id);
  assert.equal(migrated.schemaVersion, EPISODE_SCHEMA_VERSION);
  assert.equal(migrated.visualStylePreference, DEFAULT_VISUAL_STYLE);
  assert.equal(migrated.topic, "Legacy topic");
  await store.updateEpisode(id, migrated);
  const persisted = JSON.parse(await (await import("node:fs/promises")).readFile(path.join(directory, `${id}.json`), "utf8"));
  assert.equal(persisted.schemaVersion, EPISODE_SCHEMA_VERSION);
  assert.equal(persisted.visualStylePreference, DEFAULT_VISUAL_STYLE);
  await rm(directory, { recursive: true, force: true });
});
