import type { EpisodeProject, EpisodeStoryData, EpisodeSummary, StoryGenerationProgress } from "./types";

interface EpisodeListResponse {
  episodes: EpisodeSummary[];
}

interface EpisodeResponse {
  episode: EpisodeProject;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : `Episode API failed (${response.status}).`);
  return body as T;
}

export async function listEpisodes(): Promise<EpisodeSummary[]> {
  const response = await request<EpisodeListResponse>("/api/episodes");
  return response.episodes;
}

export async function createEpisode(input: { title: string; topic: string; visualStylePreference?: string }): Promise<EpisodeProject> {
  const response = await request<EpisodeResponse>("/api/episodes", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return response.episode;
}

export async function getEpisode(id: string): Promise<EpisodeProject> {
  const response = await request<EpisodeResponse>(`/api/episodes/${encodeURIComponent(id)}`);
  return response.episode;
}

export async function saveEpisode(episode: EpisodeProject): Promise<EpisodeProject> {
  const response = await request<EpisodeResponse>(`/api/episodes/${encodeURIComponent(episode.id)}`, {
    method: "PUT",
    body: JSON.stringify(episode),
  });
  return response.episode;
}

export async function importEpisodeProject(episode: unknown): Promise<EpisodeProject> {
  const response = await request<EpisodeResponse>("/api/episodes/import", {
    method: "POST",
    body: JSON.stringify(episode),
  });
  return response.episode;
}

export interface StoryProviderStatus {
  configured: boolean;
  provider: string | null;
  model: string | null;
  missing: string[];
  supported: boolean;
}

export async function getStoryProviderStatus(): Promise<StoryProviderStatus> {
  return request<StoryProviderStatus>("/api/ai/status");
}

export async function generateEpisodeStory(
  episodeId: string,
  topic: string,
  visualStylePreference: string,
  onProgress: (progress: StoryGenerationProgress) => void,
): Promise<EpisodeStoryData> {
  const response = await fetch(`/api/episodes/${encodeURIComponent(episodeId)}/generate-story`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ topic, visualStylePreference }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(typeof body.error === "string" ? body.error : `Story generation failed (${response.status}).`);
    Object.assign(error, { code: body.code, details: body.details });
    throw error;
  }
  if (!response.body) throw new Error("Story generation stream is unavailable in this browser.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: EpisodeStoryData | null = null;
  const consumeBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) return;
    const payload = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    if (eventName === "progress") onProgress(payload as unknown as StoryGenerationProgress);
    else if (eventName === "result") result = (payload as { story: EpisodeStoryData }).story;
    else if (eventName === "error") {
      const error = new Error(typeof payload.error === "string" ? payload.error : "Story generation failed.");
      Object.assign(error, { code: payload.code, details: payload.details });
      throw error;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? "";
    for (const block of blocks) consumeBlock(block);
    if (done) break;
  }
  if (buffer.trim()) consumeBlock(buffer);
  if (!result) throw new Error("The AI provider finished without returning a story.");
  return result;
}

export async function downloadEpisodeProject(id: string): Promise<void> {
  const response = await fetch(`/api/episodes/${encodeURIComponent(id)}/export`);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.error === "string" ? body.error : `Episode export failed (${response.status}).`);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = `true-stories-vault-${id}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
