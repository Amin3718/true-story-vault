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
  if (!Array.isArray(value.assets) || value.assets.length > 24) errors.push("Episode assets must be a list of at most 24 local audio metadata entries.");
  const assetIds = new Set();
  if (Array.isArray(value.assets)) value.assets.forEach((asset, index) => {
    if (!asset || !EPISODE_ID_PATTERN.test(asset.id ?? "") || assetIds.has(asset.id)) errors.push(`assets[${index}].id must be a unique UUID.`);
    else assetIds.add(asset.id);
    if (!boundedString(asset.fileName, 1, 240) || !/^audio\/[a-z0-9.+-]+$/i.test(asset.mediaType ?? "")) errors.push(`assets[${index}] must describe an audio file.`);
    if (!Number.isInteger(asset.sizeBytes) || asset.sizeBytes < 1 || asset.sizeBytes > 50 * 1024 * 1024) errors.push(`assets[${index}].sizeBytes exceeds the 50 MB local-upload limit.`);
    if (!["narration", "music", "sfx"].includes(asset.kind)) errors.push(`assets[${index}].kind is unsupported.`);
  });
  if (value.narration !== null || value.subtitles !== null || value.music !== null) errors.push("Legacy media track references must remain null; Phase 3 tracks are described in production.");
  if (!value.timeline || value.timeline.duration !== 0 || !Array.isArray(value.timeline.sceneIds)) errors.push("Episode master timeline IDs must remain stable; production timing belongs in production.sceneDurations.");
  if (!Object.hasOwn(value, "production")) errors.push("Episode schema v3 requires the production field.");
  const production = value.production;
  if (production !== null && production !== undefined) {
    if (!production || !Array.isArray(production.sceneDurations) || !Array.isArray(production.subtitleCues) || !Array.isArray(production.soundEffects)) {
      errors.push("production must contain sceneDurations, subtitleCues, and soundEffects arrays.");
    } else {
      if (!Array.isArray(value.scenes) || production.sceneDurations.length !== value.scenes.length) errors.push("production.sceneDurations must match scene count.");
      let totalSeconds = 0;
      production.sceneDurations.forEach((duration, index) => {
        if (!Number.isFinite(duration) || duration < 1 || duration > 30) errors.push(`production.sceneDurations[${index}] must be 1–30 seconds.`);
        totalSeconds += Number(duration) || 0;
      });
      if (totalSeconds < 10 || totalSeconds > 180) errors.push("Production duration must be 10–180 seconds.");
      let previousStart = -1;
      let previousEnd = -1;
      let previousSceneOrder = 0;
      production.subtitleCues.forEach((cue, index) => {
        if (!cue || typeof cue.text !== "string" || cue.text.trim().length < 1 || cue.text.length > 200) errors.push(`production.subtitleCues[${index}] needs short text.`);
        if (!Number.isFinite(cue?.start) || !Number.isFinite(cue?.end) || cue.start < 0 || cue.end <= cue.start || cue.end > totalSeconds + 0.05 || cue.start < previousStart || cue.start < previousEnd - 0.03) errors.push(`production.subtitleCues[${index}] has invalid, overlapping, or out-of-order timing.`);
        if (!Number.isInteger(cue?.sceneOrder) || cue.sceneOrder < 1 || cue.sceneOrder > (value.scenes?.length ?? 0) || cue.sceneOrder < previousSceneOrder) errors.push(`production.subtitleCues[${index}].sceneOrder is invalid or out of order.`);
        if (Number.isInteger(cue?.sceneOrder) && cue.sceneOrder >= 1 && cue.sceneOrder <= production.sceneDurations.length) {
          const sceneStart = production.sceneDurations.slice(0, cue.sceneOrder - 1).reduce((sum, value) => sum + (Number(value) || 0), 0);
          const sceneEnd = sceneStart + (Number(production.sceneDurations[cue.sceneOrder - 1]) || 0);
          if (Number.isFinite(cue.start) && Number.isFinite(cue.end) && (cue.start < sceneStart - 0.05 || cue.end > sceneEnd + 0.05)) errors.push(`production.subtitleCues[${index}] must fit within its scene's timing window.`);
        }
        if (cue?.words !== undefined) {
          if (!Array.isArray(cue.words) || cue.words.length < 1 || cue.words.length > 20) errors.push(`production.subtitleCues[${index}].words must contain 1–20 timed words.`);
          let wordEnd = cue?.start ?? 0;
          for (const [wordIndex, word] of (Array.isArray(cue.words) ? cue.words : []).entries()) {
            if (!word || typeof word.text !== "string" || !word.text.trim() || !Number.isFinite(word.start) || !Number.isFinite(word.end) || word.start < cue.start - 0.03 || word.end <= word.start || word.end > cue.end + 0.03 || word.start < wordEnd - 0.03) errors.push(`production.subtitleCues[${index}].words[${wordIndex}] has invalid audio timing.`);
            wordEnd = word?.end ?? wordEnd;
          }
        }
        previousStart = cue?.start ?? previousStart;
        previousEnd = cue?.end ?? previousEnd;
        previousSceneOrder = cue?.sceneOrder ?? previousSceneOrder;
      });
      if (production.narrationVoice !== undefined && !["am_michael", "en-US-AndrewNeural", "en-US-AndrewMultilingualNeural"].includes(production.narrationVoice)) errors.push("production.narrationVoice must be a supported narration voice id.");
      if (production.narrationScript !== undefined && production.narrationScript !== null && (typeof production.narrationScript !== "string" || production.narrationScript.length > 1600)) errors.push("production.narrationScript is invalid.");
      if (production.narrationVolume !== undefined && (!Number.isFinite(production.narrationVolume) || production.narrationVolume < 0 || production.narrationVolume > 2)) errors.push("production.narrationVolume must be 0–2.");
      if (production.musicVolume !== undefined && (!Number.isFinite(production.musicVolume) || production.musicVolume < 0 || production.musicVolume > 2)) errors.push("production.musicVolume must be 0–2.");
      if (production.narrationOffset !== undefined && (!Number.isFinite(production.narrationOffset) || production.narrationOffset < 0 || production.narrationOffset > 5)) errors.push("production.narrationOffset must be 0–5 seconds.");
      const expectedKinds = [
        [production.narrationAssetId, "narration"],
        [production.musicAssetId, "music"],
        ...production.soundEffects.map((effect) => [effect?.assetId, "sfx"]),
      ];
      expectedKinds.forEach(([assetId, kind]) => {
        if (!assetId) return;
        const asset = Array.isArray(value.assets) ? value.assets.find((item) => item.id === assetId) : null;
        if (!assetIds.has(assetId)) errors.push(`production references missing local audio asset ${assetId}.`);
        else if (asset?.kind !== kind) errors.push(`production audio reference ${assetId} must use kind ${kind}.`);
      });
      production.soundEffects.forEach((effect, index) => {
        if (!Number.isFinite(effect?.at) || effect.at < 0 || effect.at >= totalSeconds || !Number.isFinite(effect?.gain) || effect.gain < 0 || effect.gain > 2) errors.push(`production.soundEffects[${index}] has invalid placement or gain.`);
      });
    }
  }
  if (errors.length) return { valid: false, errors };

  if (Array.isArray(value.scenes) && value.scenes.length === 0) {
    if (!value.script || value.script.language !== "en" || value.script.text !== "" || value.script.targetDurationSeconds !== null) errors.push("An empty draft must have an empty English script and no duration target.");
    if (value.styleProfile !== null) errors.push("An empty draft cannot have a visual style profile.");
    if (value.timeline.sceneIds.length !== 0) errors.push("An empty draft cannot reference scenes.");
    if (value.production !== null && value.production !== undefined) errors.push("An empty draft cannot contain production settings.");
  } else {
    const story = validateEpisodeStory(value);
    errors.push(...story.errors);
    if (!Array.isArray(value.scenes) || !Array.isArray(value.timeline.sceneIds) || value.timeline.sceneIds.join("|") !== value.scenes.map((scene) => scene.id).join("|")) {
      errors.push("Timeline scene IDs must match the episode scenes in order.");
    }
  }
  return { valid: errors.length === 0, errors };
}
