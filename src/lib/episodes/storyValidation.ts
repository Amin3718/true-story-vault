import type { EpisodeStoryData } from "./types";

export function episodeStoryErrors(story: EpisodeStoryData): string[] {
  const errors: string[] = [];
  const tokens = (text: string) => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const scriptWords = tokens(story.script.text);
  const sceneWords = story.scenes.flatMap((scene) => tokens(scene.narrationText));

  if (scriptWords.length < 108 || scriptWords.length > 140) errors.push("Script length must stay within 108–140 spoken words (about 45–60 seconds).");
  if (story.script.targetDurationSeconds < 45 || story.script.targetDurationSeconds > 60) errors.push("Target duration must be between 45 and 60 seconds.");
  if (story.scenes.length < 10 || story.scenes.length > 15) errors.push("The story must have 10–15 scenes.");
  if (scriptWords.join(" ") !== sceneWords.join(" ")) errors.push("Scene narration must reproduce the full script word-for-word and in order.");
  if (!story.styleProfile.promptPrefix.trim()) errors.push("The shared visual style prompt is missing.");

  const ids = new Set<string>();
  story.scenes.forEach((scene, index) => {
    if (!scene.id || ids.has(scene.id)) errors.push(`Scene ${index + 1} has a missing or duplicate ID.`);
    ids.add(scene.id);
    if (scene.order !== index + 1) errors.push(`Scene ${index + 1} is out of order.`);
    if (!scene.visualDescription.trim()) errors.push(`Scene ${index + 1} needs a visual description.`);
    if (!scene.imagePrompt.startsWith(story.styleProfile.promptPrefix)) errors.push(`Scene ${index + 1} lost the shared visual-style prefix.`);
  });
  if (story.timeline.sceneIds.join("|") !== story.scenes.map((scene) => scene.id).join("|")) errors.push("Timeline scene order no longer matches the scene list.");
  return errors;
}
