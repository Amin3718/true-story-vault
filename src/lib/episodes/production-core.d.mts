export interface EpisodeSubtitleCueData {
  start: number;
  end: number;
  text: string;
  sceneOrder: number;
  words?: Array<{ text: string; start: number; end: number }>;
}

export function computeSceneDurations(scenes: Array<{ narrationText: string }>, targetSeconds?: number): number[];
export function makeSubtitleCues(scenes: Array<{ narrationText: string }>, sceneDurations: number[], maxWords?: number): EpisodeSubtitleCueData[];
export function validateProductionTimeline(scenes: Array<{ order: number; narrationText: string }>, sceneDurations: number[], subtitleCues: EpisodeSubtitleCueData[]): { valid: boolean; errors: string[]; duration: number };
export function subtitlesToSrt(cues: EpisodeSubtitleCueData[]): string;
export function subtitlesToVtt(cues: EpisodeSubtitleCueData[]): string;
export function cuesToCaptionChunks(cues: EpisodeSubtitleCueData[]): Array<{ text: string; start: number; end: number; words: Array<{ text: string; start: number; end: number }> }>;
