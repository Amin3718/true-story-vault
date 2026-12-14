const TOKEN = /[A-Za-z0-9]+(?:['’][A-Za-z0-9]+)*/g;

function words(text) {
  return String(text ?? "").match(TOKEN) ?? [];
}

function roundTime(value) {
  return Math.round(value * 100) / 100;
}

export function computeSceneDurations(scenes, targetSeconds = 58) {
  if (!Array.isArray(scenes) || scenes.length === 0) return [];
  const target = Math.max(scenes.length, Math.min(180, Number(targetSeconds) || 58));
  const weights = scenes.map((scene) => Math.max(1, words(scene.narrationText).length));
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const durations = weights.map((weight) => Math.max(1, roundTime((target * weight) / weightTotal)));
  const drift = roundTime(target - durations.reduce((sum, value) => sum + value, 0));
  durations[durations.length - 1] = roundTime(durations.at(-1) + drift);
  return durations;
}

export function makeSubtitleCues(scenes, sceneDurations, maxWords = 6) {
  if (!Array.isArray(scenes) || scenes.length === 0 || scenes.length !== sceneDurations.length) return [];
  const cues = [];
  let sceneStart = 0;
  scenes.forEach((scene, sceneIndex) => {
    const duration = Number(sceneDurations[sceneIndex]);
    const tokens = words(scene.narrationText);
    if (!Number.isFinite(duration) || duration <= 0 || tokens.length === 0) {
      sceneStart += Number.isFinite(duration) && duration > 0 ? duration : 0;
      return;
    }
    const totalWeight = tokens.reduce((sum, token) => sum + Math.max(1, token.replace(/[.,!?;:]+$/, "").length), 0);
    const tokenTimes = [];
    let cursor = sceneStart;
    tokens.forEach((token) => {
      const weight = Math.max(1, token.replace(/[.,!?;:]+$/, "").length);
      const tokenDuration = (duration * weight) / totalWeight;
      const pause = /[.!?]$/.test(token) ? Math.min(0.12, tokenDuration * 0.15) : 0;
      tokenTimes.push({ text: token, start: cursor, end: cursor + Math.max(0.08, tokenDuration - pause) });
      cursor += tokenDuration;
    });
    for (let i = 0; i < tokenTimes.length;) {
      let count = Math.min(maxWords, tokenTimes.length - i);
      while (count > 1 && tokenTimes.slice(i, i + count).map((token) => token.text).join(" ").length > 46) count--;
      const group = tokenTimes.slice(i, i + count);
      cues.push({
        start: roundTime(group[0].start),
        end: roundTime(Math.max(group[0].start + 0.08, group.at(-1).end)),
        text: group.map((token) => token.text).join(" "),
        sceneOrder: sceneIndex + 1,
      });
      i += count;
    }
    sceneStart += duration;
  });
  return cues;
}

export function validateProductionTimeline(scenes, sceneDurations, subtitleCues) {
  const errors = [];
  if (!Array.isArray(scenes) || scenes.length < 1 || scenes.length > 15) errors.push("Production requires 1–15 ordered scenes.");
  if (!Array.isArray(sceneDurations) || !Array.isArray(scenes) || sceneDurations.length !== scenes.length) errors.push("Every scene needs a duration.");
  if (Array.isArray(scenes)) {
    scenes.forEach((scene, index) => {
      if (scene.order !== index + 1) errors.push(`Scene ${index + 1} is out of order.`);
      if (!words(scene.narrationText).length) errors.push(`Scene ${index + 1} needs narration text.`);
      const duration = sceneDurations?.[index];
      if (!Number.isFinite(duration) || duration < 1 || duration > 30) errors.push(`Scene ${index + 1} duration must be 1–30 seconds.`);
    });
  }
  const total = Array.isArray(sceneDurations) ? sceneDurations.reduce((sum, value) => sum + (Number(value) || 0), 0) : 0;
  if (total < 10 || total > 180) errors.push("Total episode duration must be 10–180 seconds.");
  if (!Array.isArray(subtitleCues)) errors.push("Subtitle track is invalid.");
  else {
    let previousStart = -1;
    let previousEnd = -1;
    let previousSceneOrder = 0;
    subtitleCues.forEach((cue, index) => {
      if (!cue || typeof cue.text !== "string" || !cue.text.trim()) errors.push(`Subtitle ${index + 1} needs text.`);
      if (!Number.isFinite(cue?.start) || !Number.isFinite(cue?.end) || cue.start < 0 || cue.end <= cue.start || cue.end > total + 0.05) errors.push(`Subtitle ${index + 1} has invalid timing.`);
      if (Number.isFinite(cue?.start) && cue.start < previousStart) errors.push(`Subtitle ${index + 1} is out of order.`);
      if (Number.isFinite(cue?.start) && cue.start < previousEnd - 0.03) errors.push(`Subtitle ${index + 1} overlaps the previous caption.`);
      if (Number.isInteger(cue?.sceneOrder) && cue.sceneOrder < previousSceneOrder) errors.push(`Subtitle ${index + 1} moves backwards to an earlier scene.`);
      if (Number.isInteger(cue?.sceneOrder) && cue.sceneOrder >= 1 && cue.sceneOrder <= sceneDurations.length) {
        const sceneStart = sceneDurations.slice(0, cue.sceneOrder - 1).reduce((sum, duration) => sum + duration, 0);
        const sceneEnd = sceneStart + sceneDurations[cue.sceneOrder - 1];
        if (Number.isFinite(cue?.start) && Number.isFinite(cue?.end) && (cue.start < sceneStart - 0.05 || cue.end > sceneEnd + 0.05)) errors.push(`Subtitle ${index + 1} must fit within its scene timing window.`);
      }
      previousStart = cue?.start ?? previousStart;
      previousEnd = cue?.end ?? previousEnd;
      previousSceneOrder = cue?.sceneOrder ?? previousSceneOrder;
    });
  }
  return { valid: errors.length === 0, errors, duration: roundTime(total) };
}

export function subtitlesToSrt(cues) {
  const stamp = (seconds) => {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const hh = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
    const mm = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
    const ss = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
    const mmm = String(ms % 1000).padStart(3, "0");
    return `${hh}:${mm}:${ss},${mmm}`;
  };
  return cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}`).join("\n\n") + "\n";
}

export function subtitlesToVtt(cues) {
  const stamp = (seconds) => {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const hh = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
    const mm = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
    const ss = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
    const mmm = String(ms % 1000).padStart(3, "0");
    return `${hh}:${mm}:${ss}.${mmm}`;
  };
  return `WEBVTT\n\n${cues.map((cue, index) => `${index + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}`).join("\n\n")}\n`;
}

export function cuesToCaptionChunks(cues) {
  return cues.map((cue) => {
    const tokens = words(cue.text);
    const suppliedWords = Array.isArray(cue.words) ? cue.words : [];
    const exactWordTiming = suppliedWords.length === tokens.length && suppliedWords.every((word, index) => words(word.text)[0] === tokens[index]);
    if (exactWordTiming) return { text: cue.text, start: cue.start, end: cue.end, words: suppliedWords.map((word) => ({ text: word.text, start: word.start, end: word.end })) };
    const span = cue.end - cue.start;
    const weightTotal = tokens.reduce((sum, token) => sum + token.length, 0) || 1;
    let offset = cue.start;
    const captionWords = tokens.map((token) => {
      const duration = (span * token.length) / weightTotal;
      const word = { text: token, start: offset, end: offset + duration };
      offset += duration;
      return word;
    });
    return { text: cue.text, start: cue.start, end: cue.end, words: captionWords };
  });
}
