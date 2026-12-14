import { EPISODE_ID_PATTERN, DOSS_REFERENCE_ID, EPISODE_SCHEMA_VERSION } from "./episode-store-constants.mjs";

const MOODS = new Set(["reflective", "tense", "hopeful", "somber", "urgent", "triumphant", "quiet", "curious"]);
const SHOT_TYPES = new Set(["establishing", "wide", "medium", "close-up", "detail", "aerial", "tracking"]);
const TRANSITIONS = new Set(["dissolve", "zoom", "flash", "whip"]);

export function textTokens(text) {
  return String(text ?? "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function boundedString(value, min, max) {
  return typeof value === "string" && value.trim().length >= min && value.length <= max;
}

export function validateEpisodeStory(value) {
  const errors = [];
  const script = value?.script;
  const profile = value?.styleProfile;
  const scenes = value?.scenes;

  if (!script || script.language !== "en" || !boundedString(script.text, 1, 1600)) errors.push("script.text must be non-empty English narration.");
  if (!Number.isInteger(script?.targetDurationSeconds) || script.targetDurationSeconds < 45 || script.targetDurationSeconds > 60) {
    errors.push("script.targetDurationSeconds must be an integer from 45 to 60.");
  }
  const scriptTokens = textTokens(script?.text);
  if (scriptTokens.length < 108 || scriptTokens.length > 140) errors.push("Narration must contain 108–140 words for the 45–60 second target.");
  const estimatedSeconds = scriptTokens.length / 2.35;
  if (scriptTokens.length && (estimatedSeconds < 45 || estimatedSeconds > 60)) errors.push("Estimated narration duration must be 45–60 seconds at the studio pacing target.");

  if (!profile || !boundedString(profile.name, 2, 80)) errors.push("styleProfile.name is required.");
  if (!boundedString(profile?.visualStyle, 20, 240)) errors.push("styleProfile.visualStyle must describe the shared visual treatment.");
  if (!Array.isArray(profile?.palette) || profile.palette.length < 3 || profile.palette.length > 6 || !profile.palette.every((color) => /^#[0-9a-f]{6}$/i.test(color))) {
    errors.push("styleProfile.palette must contain 3–6 hex colors.");
  }
  if (!boundedString(profile?.lighting, 10, 240)) errors.push("styleProfile.lighting is required.");
  if (!boundedString(profile?.cameraLanguage, 10, 240)) errors.push("styleProfile.cameraLanguage is required.");
  if (!Array.isArray(profile?.consistencyRules) || profile.consistencyRules.length < 3 || profile.consistencyRules.length > 8 || !profile.consistencyRules.every((rule) => boundedString(rule, 8, 220))) {
    errors.push("styleProfile.consistencyRules must contain 3–8 useful rules.");
  }
  if (!boundedString(profile?.promptPrefix, 30, 260)) errors.push("styleProfile.promptPrefix is required for visual consistency.");

  if (!Array.isArray(scenes) || scenes.length < 10 || scenes.length > 15) {
    errors.push("A generated story must contain 10–15 scenes.");
    return { valid: false, errors };
  }
  const sceneIds = new Set();
  const sceneTokens = [];
  for (let index = 0; index < scenes.length; index++) {
    const scene = scenes[index];
    const prefix = `scenes[${index}]`;
    if (!scene || !EPISODE_ID_PATTERN.test(scene.id ?? "") || sceneIds.has(scene.id)) errors.push(`${prefix}.id must be a unique UUID.`);
    else sceneIds.add(scene.id);
    if (scene?.order !== index + 1) errors.push(`${prefix}.order must be ${index + 1}.`);
    if (!boundedString(scene?.narrationText, 1, 700)) errors.push(`${prefix}.narrationText is required.`);
    if (!boundedString(scene?.visualDescription, 30, 650)) errors.push(`${prefix}.visualDescription must be 30–650 characters.`);
    if (!boundedString(scene?.imagePrompt, 80, 1800)) errors.push(`${prefix}.imagePrompt must be 80–1800 characters.`);
    if (boundedString(scene?.imagePrompt, 1, 1800) && boundedString(profile?.promptPrefix, 1, 260) && !scene.imagePrompt.startsWith(profile.promptPrefix)) {
      errors.push(`${prefix}.imagePrompt must begin with the shared style prompt prefix.`);
    }
    if (scene?.imageAssetId !== null) errors.push(`${prefix}.imageAssetId must remain empty until image generation is implemented.`);
    if (scene?.start !== 0 || scene?.end !== 0) errors.push(`${prefix} timing must remain unset until narration alignment is implemented.`);
    if (!TRANSITIONS.has(scene?.transition)) errors.push(`${prefix}.transition is not supported.`);
    const metadata = scene?.metadata;
    if (!metadata || !boundedString(metadata.setting, 2, 160)) errors.push(`${prefix}.metadata.setting is required.`);
    if (!boundedString(metadata?.timePeriod, 2, 120)) errors.push(`${prefix}.metadata.timePeriod is required.`);
    if (!Array.isArray(metadata?.subjects) || metadata.subjects.length < 1 || metadata.subjects.length > 5 || !metadata.subjects.every((subject) => boundedString(subject, 2, 100))) {
      errors.push(`${prefix}.metadata.subjects must contain 1–5 subjects.`);
    }
    if (!MOODS.has(metadata?.mood)) errors.push(`${prefix}.metadata.mood is not supported.`);
    if (!SHOT_TYPES.has(metadata?.shotType)) errors.push(`${prefix}.metadata.shotType is not supported.`);
    sceneTokens.push(...textTokens(scene?.narrationText));
  }
  if (scriptTokens.join(" ") !== sceneTokens.join(" ")) errors.push("Scene narration must preserve the complete script word-for-word and in order.");
  return { valid: errors.length === 0, errors };
}

export function validateEpisodeProject(value) {
  const errors = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) return { valid: false, errors: ["Episode project must be a JSON object."] };
  if (value.schemaVersion !== EPISODE_SCHEMA_VERSION) errors.push("Unsupported episode schema version.");
  if (!EPISODE_ID_PATTERN.test(value.id ?? "") || value.id === DOSS_REFERENCE_ID) errors.push("Invalid or protected episode ID.");
  if (!boundedString(value.title, 1, 120)) errors.push("Episode title must contain 1–120 characters.");
  if (typeof value.topic !== "string" || value.topic.length > 500) errors.push("Episode topic must be 0–500 characters.");
  if (!boundedString(value.visualStylePreference, 3, 240)) errors.push("visualStylePreference must contain 3–240 characters.");
  if (![value.createdAt, value.updatedAt].every((date) => typeof date === "string" && Number.isFinite(Date.parse(date)))) errors.push("Episode timestamps are invalid.");
  if (value.status !== "draft") errors.push("Episode status must be draft.");
  if (!Array.isArray(value.assets) || value.assets.length !== 0) errors.push("Media assets are not accepted in Phase 2.");
  if (value.narration !== null || value.subtitles !== null || value.music !== null) errors.push("Narration, subtitles, and music are not accepted in Phase 2.");
  if (!value.timeline || value.timeline.duration !== 0 || !Array.isArray(value.timeline.sceneIds)) errors.push("Episode timeline must remain untimed until later phases.");
  if (errors.length) return { valid: false, errors };

  if (Array.isArray(value.scenes) && value.scenes.length === 0) {
    if (!value.script || value.script.language !== "en" || value.script.text !== "" || value.script.targetDurationSeconds !== null) errors.push("An empty draft must have an empty English script and no duration target.");
    if (value.styleProfile !== null) errors.push("An empty draft cannot have a visual style profile.");
    if (value.timeline.sceneIds.length !== 0) errors.push("An empty draft cannot reference scenes.");
  } else {
    const story = validateEpisodeStory(value);
    errors.push(...story.errors);
    if (!Array.isArray(value.scenes) || !Array.isArray(value.timeline.sceneIds) || value.timeline.sceneIds.join("|") !== value.scenes.map((scene) => scene.id).join("|")) {
      errors.push("Timeline scene IDs must match the episode scenes in order.");
    }
  }
  return { valid: errors.length === 0, errors };
}
