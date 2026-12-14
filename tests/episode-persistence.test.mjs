import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createEpisodeApiServer } from "../server/app.mjs";

async function startApi(dataDirectory) {
  const server = createEpisodeApiServer({ dataDirectory });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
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
  const body = await response.json();
  return { response, body };
}

test("two draft episodes persist independently across API restart and imports cannot overwrite", async (t) => {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "true-stories-episodes-"));
  let api = await startApi(dataDirectory);
  t.after(async () => {
    if (api) await api.close().catch(() => {});
    await rm(dataDirectory, { recursive: true, force: true });
  });

  const createFirst = await jsonRequest(api.baseUrl, "/api/episodes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Episode Alpha", topic: "A first test topic" }),
  });
  const createSecond = await jsonRequest(api.baseUrl, "/api/episodes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Episode Beta", topic: "A second test topic" }),
  });

  assert.equal(createFirst.response.status, 201);
  assert.equal(createSecond.response.status, 201);
  const first = createFirst.body.episode;
  const second = createSecond.body.episode;
  assert.match(first.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.match(second.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(first.scenes, []);
  assert.deepEqual(first.assets, []);
  assert.deepEqual(first.script, { language: "en", text: "", targetDurationSeconds: null });
  assert.equal(first.styleProfile, null);
  assert.equal(first.schemaVersion, 2);
  assert.ok(first.visualStylePreference);
  assert.equal(first.narration, null);
  assert.equal(first.subtitles, null);
  assert.equal(first.music, null);
  assert.deepEqual(first.timeline, { duration: 0, sceneIds: [] });

  const firstUpdate = await jsonRequest(api.baseUrl, `/api/episodes/${first.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...first, title: "Episode Alpha — edited", topic: "Alpha only" }),
  });
  const secondUpdate = await jsonRequest(api.baseUrl, `/api/episodes/${second.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...second, title: "Episode Beta — edited", topic: "Beta only" }),
  });
  assert.equal(firstUpdate.response.status, 200);
  assert.equal(secondUpdate.response.status, 200);
  assert.notEqual(firstUpdate.body.episode.id, secondUpdate.body.episode.id);

  const filenames = (await readdir(dataDirectory)).sort();
  assert.deepEqual(filenames, [`${first.id}.json`, `${second.id}.json`].sort());

  await api.close();
  api = await startApi(dataDirectory);
  const list = await jsonRequest(api.baseUrl, "/api/episodes");
  assert.equal(list.response.status, 200);
  assert.equal(list.body.episodes.length, 2);
  assert.deepEqual(new Set(list.body.episodes.map((episode) => episode.id)), new Set([first.id, second.id]));

  const [reloadedFirst, reloadedSecond] = await Promise.all([
    jsonRequest(api.baseUrl, `/api/episodes/${first.id}`),
    jsonRequest(api.baseUrl, `/api/episodes/${second.id}`),
  ]);
  assert.equal(reloadedFirst.body.episode.title, "Episode Alpha — edited");
  assert.equal(reloadedFirst.body.episode.topic, "Alpha only");
  assert.equal(reloadedSecond.body.episode.title, "Episode Beta — edited");
  assert.equal(reloadedSecond.body.episode.topic, "Beta only");
  assert.notEqual(reloadedFirst.body.episode.id, reloadedSecond.body.episode.id);

  const exported = await jsonRequest(api.baseUrl, `/api/episodes/${first.id}/export`);
  assert.equal(exported.response.status, 200);
  assert.match(exported.response.headers.get("content-disposition"), new RegExp(`true-stories-vault-${first.id}\\.json`));
  assert.equal(exported.body.id, first.id);

  const duplicateImport = await jsonRequest(api.baseUrl, "/api/episodes/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(exported.body),
  });
  assert.equal(duplicateImport.response.status, 409);
  assert.match(duplicateImport.body.error, /did not overwrite/i);
  const stillFirst = await jsonRequest(api.baseUrl, `/api/episodes/${first.id}`);
  assert.equal(stillFirst.body.episode.title, "Episode Alpha — edited");

  const backupDirectory = await mkdtemp(path.join(os.tmpdir(), "true-stories-backup-"));
  const backupApi = await startApi(backupDirectory);
  t.after(async () => {
    await backupApi.close().catch(() => {});
    await rm(backupDirectory, { recursive: true, force: true });
  });
  const imported = await jsonRequest(backupApi.baseUrl, "/api/episodes/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(exported.body),
  });
  assert.equal(imported.response.status, 201);
  assert.equal(imported.body.episode.id, first.id);
  assert.equal(imported.body.episode.title, "Episode Alpha — edited");
});

test("episode schema rejects the protected Doss reference and malformed imports", async (t) => {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), "true-stories-protected-"));
  const api = await startApi(dataDirectory);
  t.after(async () => {
    await api.close().catch(() => {});
    await rm(dataDirectory, { recursive: true, force: true });
  });

  const protectedReference = await jsonRequest(api.baseUrl, "/api/episodes/d2bb7f76-2f4b-4fc0-98e9-1e229b17c1a4");
  assert.equal(protectedReference.response.status, 400);

  const malformed = await jsonRequest(api.baseUrl, "/api/episodes/import", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schemaVersion: 99, id: "not-an-id" }),
  });
  assert.equal(malformed.response.status, 400);
});
