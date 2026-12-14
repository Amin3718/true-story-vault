import { createServer } from "node:http";
import { EpisodeFileStore, EpisodeStoreError } from "./episode-store.mjs";
import { getOpenAIStoryProviderStatus } from "./providers/openai.mjs";
import { generateDocumentaryStory } from "./story-generation.mjs";

const MAX_BODY_BYTES = 1_000_000;

function sendJson(response, statusCode, value, headers = {}) {
  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function sendEvent(response, name, value) {
  response.write(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`);
}

async function readJson(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > MAX_BODY_BYTES) throw new EpisodeStoreError("Episode project exceeds the 1 MB Phase 1 limit.", 413);
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw new EpisodeStoreError("Request body must be valid JSON.");
  }
}

export function createEpisodeApiServer({ dataDirectory, storyEnv = process.env, storyFetch = fetch } = {}) {
  const store = new EpisodeFileStore(dataDirectory);
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      const pathname = url.pathname.replace(/\/$/, "") || "/";
      if (pathname === "/api/health" && request.method === "GET") {
        sendJson(response, 200, { ok: true, phase: 3 });
        return;
      }
      if (pathname === "/api/ai/status" && request.method === "GET") {
        sendJson(response, 200, getOpenAIStoryProviderStatus(storyEnv));
        return;
      }
      if (pathname === "/api/episodes" && request.method === "GET") {
        sendJson(response, 200, { episodes: await store.listEpisodes() });
        return;
      }
      if (pathname === "/api/episodes" && request.method === "POST") {
        const body = await readJson(request);
        const episode = await store.createEpisode({ title: body.title, topic: body.topic, visualStylePreference: body.visualStylePreference });
        sendJson(response, 201, { episode });
        return;
      }
      if (pathname === "/api/episodes/import" && request.method === "POST") {
        const body = await readJson(request);
        const episode = await store.importEpisode(body);
        sendJson(response, 201, { episode });
        return;
      }

      const route = /^\/api\/episodes\/([0-9a-f-]{36})(?:\/(export|generate-story))?$/i.exec(pathname);
      if (!route) {
        sendJson(response, 404, { error: "Not found." });
        return;
      }
      const [, id, action] = route;
      if (action === "generate-story") {
        if (request.method !== "POST") {
          sendJson(response, 405, { error: "Method not allowed." }, { allow: "POST" });
          return;
        }
        await store.readEpisode(id);
        const body = await readJson(request);
        const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
        const visualStylePreference = typeof body?.visualStylePreference === "string" ? body.visualStylePreference.trim() : "";
        if (topic.length < 3 || topic.length > 500) {
          sendJson(response, 400, { code: "TOPIC_INVALID", error: "Enter a documentary topic between 3 and 500 characters." });
          return;
        }
        if (visualStylePreference.length < 3 || visualStylePreference.length > 240) {
          sendJson(response, 400, { code: "STYLE_INVALID", error: "Enter a visual style between 3 and 240 characters." });
          return;
        }
        const providerStatus = getOpenAIStoryProviderStatus(storyEnv);
        if (!providerStatus.configured) {
          const error = !providerStatus.supported
            ? `AI_PROVIDER "${providerStatus.provider}" is not supported. Configure AI_PROVIDER=openai.`
            : `AI story generation is not configured. Set ${providerStatus.missing.join(", ")}. No provider request was made.`;
          sendJson(response, 503, {
            code: providerStatus.supported ? "AI_NOT_CONFIGURED" : "AI_PROVIDER_UNSUPPORTED",
            error,
            details: { missing: providerStatus.missing },
          });
          return;
        }

        response.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-store",
          connection: "keep-alive",
          "x-content-type-options": "nosniff",
        });
        response.flushHeaders();
        try {
          const story = await generateDocumentaryStory({
            topic,
            visualStylePreference,
            env: storyEnv,
            fetchImpl: storyFetch,
            onProgress: (progress) => sendEvent(response, "progress", progress),
          });
          sendEvent(response, "result", { story });
        } catch (error) {
          const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 502;
          sendEvent(response, "error", {
            code: error?.code ?? "AI_GENERATION_FAILED",
            error: error?.message ?? "Story generation failed.",
            details: error?.details,
            status: statusCode,
          });
        }
        response.end();
        return;
      }
      if (action && action !== "export") {
        sendJson(response, 404, { error: "Not found." });
        return;
      }
      if (action && request.method === "GET") {
        const episode = await store.readEpisode(id);
        sendJson(response, 200, episode, {
          "content-disposition": `attachment; filename="true-stories-vault-${episode.id}.json"`,
        });
        return;
      }
      if (action) {
        sendJson(response, 405, { error: "Method not allowed." }, { allow: "GET" });
        return;
      }
      if (request.method === "GET") {
        sendJson(response, 200, { episode: await store.readEpisode(id) });
        return;
      }
      if (request.method === "PUT") {
        const episode = await store.updateEpisode(id, await readJson(request));
        sendJson(response, 200, { episode });
        return;
      }
      if (request.method === "DELETE") {
        sendJson(response, 200, { deleted: await store.deleteEpisode(id) });
        return;
      }
      sendJson(response, 405, { error: "Method not allowed." }, { allow: "GET, PUT, DELETE" });
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error);
        return;
      }
      const statusCode = error instanceof EpisodeStoreError ? error.statusCode : 500;
      const message = statusCode === 500 && !(error instanceof EpisodeStoreError)
        ? "Episode storage error."
        : error.message;
      if (statusCode === 500) console.error("Episode API error:", error);
      sendJson(response, statusCode, { error: message });
    }
  });
}
