import type { EpisodeScene, EpisodeStyleProfile } from "./types";
export type EpisodeArtKind = "maritime" | "mountain" | "archive" | "city" | "portrait" | "landscape" | "artifact";
export function classifyEpisodeScene(scene: Partial<EpisodeScene>): EpisodeArtKind;
export function createEpisodeSceneSvgLayers(scene: EpisodeScene, styleProfile: EpisodeStyleProfile, seed?: number): { kind: EpisodeArtKind; background: string; subject: string; foreground: string };
export function sceneSvgDataUrl(svg: string): string;
