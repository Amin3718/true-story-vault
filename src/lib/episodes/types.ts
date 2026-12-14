export const EPISODE_SCHEMA_VERSION = 3 as const;
export const DEFAULT_VISUAL_STYLE = "Cinematic painterly documentary illustration with textured brushwork and dramatic natural light";
export const VISUAL_STYLE_SUGGESTIONS = [
  DEFAULT_VISUAL_STYLE,
  "Archival documentary photography with realistic period materials and subtle film grain",
  "Graphic novel ink illustration with controlled crosshatching and a restrained color palette",
  "Watercolor documentary illustration with layered pigment washes and soft atmospheric edges",
  "Paper-cut collage documentary art with tactile layers and cinematic shadows",
] as const;

export interface EpisodeAsset {
  id: string;
  /** User-uploaded audio blob lives in this browser's IndexedDB; JSON stores metadata only. */
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  kind: "narration" | "music" | "sfx";
}

export interface EpisodeSubtitleWord {
  text: string;
  start: number;
  end: number;
}

export interface EpisodeSubtitleCue {
  start: number;
  end: number;
  text: string;
  sceneOrder: number;
  /** Optional word-level timing from the speech provider; phrase timestamps remain the export format. */
  words?: EpisodeSubtitleWord[];
}

export interface EpisodeSoundEffectCue {
  assetId: string;
  at: number;
  gain: number;
}

export interface EpisodeProduction {
  sceneDurations: number[];
  subtitleCues: EpisodeSubtitleCue[];
  narrationAssetId: string | null;
  musicAssetId: string | null;
  soundEffects: EpisodeSoundEffectCue[];
  /** The requested Azure voice, defaulting to verified en-US-AndrewNeural. */
  narrationVoice?: string;
  /** Generated voice track is stale if this snapshot differs from script.text. */
  narrationScript?: string | null;
  narrationVolume?: number;
  musicVolume?: number;
  /** Extra lead-in before narration; subtitles shift with the audio. */
  narrationOffset?: number;
}

export interface EpisodeStyleProfile {
  name: string;
  visualStyle: string;
  palette: string[];
  lighting: string;
  cameraLanguage: string;
  consistencyRules: string[];
  /** Identical prefix prepended to every scene image prompt. */
  promptPrefix: string;
}

export interface EpisodeSceneMetadata {
  setting: string;
  timePeriod: string;
  subjects: string[];
  mood: "reflective" | "tense" | "hopeful" | "somber" | "urgent" | "triumphant" | "quiet" | "curious";
  shotType: "establishing" | "wide" | "medium" | "close-up" | "detail" | "aerial" | "tracking";
}

export interface EpisodeScene {
  id: string;
  order: number;
  narrationText: string;
  visualDescription: string;
  imagePrompt: string;
  imageAssetId: string | null;
  metadata: EpisodeSceneMetadata;
  /** Unset until narration and timing phases. */
  start: number;
  end: number;
  transition: "dissolve" | "zoom" | "flash" | "whip";
}

export interface EpisodeNarration {
  assetId: string;
  voice: string;
  language: "en";
  duration: number;
}

export interface EpisodeSubtitleTrack {
  assetId: string;
  format: "srt";
  language: "en";
}

export interface EpisodeMusicPlan {
  musicAssetId: string | null;
  enabled: boolean;
  effects: Array<{ id: string; assetId: string; at: number }>;
}

export interface EpisodeStoryData {
  script: {
    language: "en";
    text: string;
    targetDurationSeconds: number;
  };
  styleProfile: EpisodeStyleProfile;
  scenes: EpisodeScene[];
  timeline: {
    /** Remains zero until later narration/timing phases. */
    duration: 0;
    sceneIds: string[];
  };
}

/** Versioned episode project. Phase 2 populates the story/style/scene fields. */
export interface EpisodeProject {
  schemaVersion: typeof EPISODE_SCHEMA_VERSION;
  id: string;
  title: string;
  topic: string;
  visualStylePreference: string;
  createdAt: string;
  updatedAt: string;
  status: "draft";
  script: {
    language: "en";
    text: string;
    targetDurationSeconds: number | null;
  };
  styleProfile: EpisodeStyleProfile | null;
  scenes: EpisodeScene[];
  assets: EpisodeAsset[];
  narration: EpisodeNarration | null;
  subtitles: EpisodeSubtitleTrack | null;
  music: EpisodeMusicPlan | null;
  timeline: {
    duration: number;
    sceneIds: string[];
  };
  /** Local production settings and caption cues; uploaded audio bytes stay in browser IndexedDB. */
  production: EpisodeProduction | null;
}

export interface EpisodeSummary {
  id: string;
  title: string;
  topic: string;
  createdAt: string;
  updatedAt: string;
  status: "draft";
}

export interface StoryGenerationProgress {
  stage: "preparing" | "generating" | "validating" | "ready";
  percent: number;
  message: string;
}

export const DOSS_REFERENCE_ID = "d2bb7f76-2f4b-4fc0-98e9-1e229b17c1a4";
export const DOSS_REFERENCE_TITLE = "قهرمان بدون سلاحِ هک‌سا ریج — Desmond Doss";

/** Protected manifest entry; its story/media remain in the original bundled files. */
export interface ProtectedReferenceEpisode {
  schemaVersion: typeof EPISODE_SCHEMA_VERSION;
  id: typeof DOSS_REFERENCE_ID;
  title: typeof DOSS_REFERENCE_TITLE;
  kind: "protected-reference";
  protected: true;
  storage: "bundled";
}

export const DOSS_REFERENCE_EPISODE: ProtectedReferenceEpisode = {
  schemaVersion: EPISODE_SCHEMA_VERSION,
  id: DOSS_REFERENCE_ID,
  title: DOSS_REFERENCE_TITLE,
  kind: "protected-reference",
  protected: true,
  storage: "bundled",
};
