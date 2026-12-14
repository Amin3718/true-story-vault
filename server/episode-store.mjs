import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_VISUAL_STYLE, DOSS_REFERENCE_ID, EPISODE_ID_PATTERN, EPISODE_SCHEMA_VERSION } from "./episode-store-constants.mjs";
import { validateEpisodeProject } from "./episode-validation.mjs";
import { computeSceneDurations, makeSubtitleCues } from "../src/lib/episodes/production-core.mjs";

export { DOSS_REFERENCE_ID, EPISODE_ID_PATTERN, EPISODE_SCHEMA_VERSION };

export class EpisodeStoreError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "EpisodeStoreError";
    this.statusCode = statusCode;
  }
}

export function migrateEpisodeProject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  if (value.schemaVersion !== 1 && value.schemaVersion !== 2) return value;
  return {
    ...value,
    schemaVersion: EPISODE_SCHEMA_VERSION,
    visualStylePreference: value.visualStylePreference || DEFAULT_VISUAL_STYLE,
    script: { ...value.script, targetDurationSeconds: value.script?.targetDurationSeconds ?? null },
    styleProfile: value.styleProfile ?? null,
    production: value.production ?? null,
  };
}

function withDefaultNarrationVoice(value) {
  if (!Array.isArray(value?.scenes) || value.scenes.length < 10 || value.scenes.length > 15) return value;
  const sceneDurations = value.production?.sceneDurations ?? computeSceneDurations(value.scenes, value.script?.targetDurationSeconds ?? 58);
  return {
    ...value,
    production: {
      sceneDurations,
      subtitleCues: value.production?.subtitleCues ?? makeSubtitleCues(value.scenes, sceneDurations),
      narrationAssetId: value.production?.narrationAssetId ?? null,
      musicAssetId: value.production?.musicAssetId ?? null,
      soundEffects: value.production?.soundEffects ?? [],
      narrationVoice: value.production?.narrationVoice ?? "en-US-AndrewNeural",
      narrationScript: value.production?.narrationScript ?? null,
      narrationVolume: value.production?.narrationVolume ?? 0.96,
      musicVolume: value.production?.musicVolume ?? 0.22,
      narrationOffset: value.production?.narrationOffset ?? 0,
    },
  };
}

export function isValidEpisodeProject(value) {
  return validateEpisodeProject(value).valid;
}

function validateDraft(value) {
  const result = validateEpisodeProject(value);
  if (!result.valid) {
    throw new EpisodeStoreError(`Invalid or unsupported episode project: ${result.errors.slice(0, 4).join(" ")}`);
  }
}

function makeSummary(episode) {
  return {
    id: episode.id,
    title: episode.title,
    topic: episode.topic,
    createdAt: episode.createdAt,
    updatedAt: episode.updatedAt,
    status: episode.status,
  };
}

export function createEmptyEpisode({ id = randomUUID(), title = "Untitled documentary episode", topic = "", visualStylePreference = DEFAULT_VISUAL_STYLE, now = new Date().toISOString() } = {}) {
  const episode = {
    schemaVersion: EPISODE_SCHEMA_VERSION,
    id,
    title: String(title).trim().slice(0, 120) || "Untitled documentary episode",
    topic: String(topic).slice(0, 500),
    visualStylePreference: String(visualStylePreference).trim().slice(0, 240) || DEFAULT_VISUAL_STYLE,
    createdAt: now,
    updatedAt: now,
    status: "draft",
    script: { language: "en", text: "", targetDurationSeconds: null },
    styleProfile: null,
    scenes: [],
    assets: [],
    narration: null,
    subtitles: null,
    music: null,
    timeline: { duration: 0, sceneIds: [] },
    production: null,
  };
  validateDraft(episode);
  return episode;
}

export class EpisodeFileStore {
  constructor(directory = path.resolve("data/episodes")) {
    this.directory = path.resolve(directory);
  }

  fileFor(id) {
    if (!EPISODE_ID_PATTERN.test(id ?? "") || id === DOSS_REFERENCE_ID) {
      throw new EpisodeStoreError("Invalid episode ID.", 400);
    }
    return path.join(this.directory, `${id}.json`);
  }

  async ensureDirectory() {
    await mkdir(this.directory, { recursive: true });
  }

  async readEpisode(id) {
    const filePath = this.fileFor(id);
    try {
      const episode = migrateEpisodeProject(JSON.parse(await readFile(filePath, "utf8")));
      validateDraft(episode);
      if (episode.id !== id) throw new EpisodeStoreError("Episode file ID does not match its contents.", 500);
      return episode;
    } catch (error) {
      if (error?.code === "ENOENT") throw new EpisodeStoreError("Episode not found.", 404);
      if (error instanceof SyntaxError) throw new EpisodeStoreError("Episode file is invalid JSON.", 500);
      throw error;
    }
  }

  async listEpisodes() {
    await this.ensureDirectory();
    const entries = await readdir(this.directory, { withFileTypes: true });
    const ids = entries
      .filter((entry) => entry.isFile() && EPISODE_ID_PATTERN.test(entry.name.replace(/\.json$/, "")) && entry.name.endsWith(".json"))
      .map((entry) => entry.name.slice(0, -5));
    const episodes = await Promise.all(ids.map((id) => this.readEpisode(id)));
    return episodes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(makeSummary);
  }

  async createEpisode({ title, topic, visualStylePreference } = {}) {
    await this.ensureDirectory();
    const episode = createEmptyEpisode({ title, topic, visualStylePreference });
    const finalPath = this.fileFor(episode.id);
    const tempPath = path.join(this.directory, `.${episode.id}.${randomUUID()}.tmp`);
    const json = `${JSON.stringify(episode, null, 2)}\n`;
    try {
      await writeFile(tempPath, json, { encoding: "utf8", flag: "wx" });
      // A hard-link create is atomic and refuses an existing UUID filename.
      await link(tempPath, finalPath);
      return episode;
    } catch (error) {
      if (error?.code === "EEXIST") throw new EpisodeStoreError("Episode ID already exists; nothing was overwritten.", 409);
      throw error;
    } finally {
      await rm(tempPath, { force: true });
    }
  }

  async updateEpisode(id, input) {
    const normalized = migrateEpisodeProject(input);
    if (normalized?.id !== id) throw new EpisodeStoreError("Episode ID cannot be changed.");
    validateDraft(normalized);
    const previous = await this.readEpisode(id);
    const episode = {
      ...normalized,
      createdAt: previous.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const target = this.fileFor(id);
    const tempPath = path.join(this.directory, `.${id}.${randomUUID()}.tmp`);
    try {
      await writeFile(tempPath, `${JSON.stringify(episode, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      await rename(tempPath, target);
      return episode;
    } finally {
      await rm(tempPath, { force: true });
    }
  }

  async importEpisode(input) {
    const normalized = withDefaultNarrationVoice(migrateEpisodeProject(input));
    validateDraft(normalized);
    await this.ensureDirectory();
    const filePath = this.fileFor(normalized.id);
    try {
      await readFile(filePath);
      throw new EpisodeStoreError("An episode with this ID already exists; import did not overwrite it.", 409);
    } catch (error) {
      if (error instanceof EpisodeStoreError) throw error;
      if (error?.code !== "ENOENT") throw error;
    }

    const episode = {
      ...normalized,
      title: normalized.title.trim(),
      updatedAt: new Date().toISOString(),
    };
    const tempPath = path.join(this.directory, `.${episode.id}.${randomUUID()}.tmp`);
    try {
      await writeFile(tempPath, `${JSON.stringify(episode, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
      await link(tempPath, filePath);
      return episode;
    } catch (error) {
      if (error?.code === "EEXIST") throw new EpisodeStoreError("An episode with this ID already exists; import did not overwrite it.", 409);
      throw error;
    } finally {
      await rm(tempPath, { force: true });
    }
  }

  async deleteEpisode(id) {
    const episode = await this.readEpisode(id);
    await rm(this.fileFor(id));
    return makeSummary(episode);
  }
}
