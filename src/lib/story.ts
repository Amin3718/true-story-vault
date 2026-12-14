// Storyboard for ONE continuous true story:
// "The Unarmed Hero of Hacksaw Ridge" — PFC Desmond T. Doss (May 1945).
// Maps each of the 10 narration beats to its animated shot, transition and
// exact spoken-word cues, plus 6 REAL public-domain archival photos & documents.

import img01 from "../assets/frames/01_hook_cliff.jpg";
import img02 from "../assets/frames/02_vow_bible.jpg";
import img03 from "../assets/frames/03_cargo_net.jpg";
import img04 from "../assets/frames/04_ridge_retreat.jpg";
import img05 from "../assets/frames/05_one_more_prayer.jpg";
import img06 from "../assets/frames/06_rope_descent.jpg";
import img07 from "../assets/frames/07_seventy_five_dawn.jpg";
import img08 from "../assets/frames/08_wounded_sacrifice.jpg";
import img09 from "../assets/frames/09_medal_of_honor.jpg";
import img10 from "../assets/frames/10_peace_finale.jpg";

// Real public-domain archival material (U.S. Army Signal Corps / NARA / White House / CC0)
import realPortrait from "../assets/real/doss_portrait.jpg";
import realRidge from "../assets/real/ridge_rock.jpg";
import realOkinawa from "../assets/real/doss_okinawa.jpg";
import realMaeda from "../assets/real/doss_maeda.jpg";
import realTruman from "../assets/real/truman_award.jpg";
import realCert from "../assets/real/moh_cert.jpg";

import {
  shotClimb,
  shotDawn,
  shotFinale,
  shotHook,
  shotMedal,
  shotPrayer,
  shotRetreat,
  shotRope,
  shotSacrifice,
  shotVow,
} from "./shots";
import type { Shot, ShotFrame, Story, Timeline, Transition } from "./types";

/** brief cinematic hold after the final spoken word (keeps total right under 60s) */
export const TAIL = 1.6;

const EXTRAS = [
  { id: "real:portrait", url: realPortrait },
  { id: "real:ridge", url: realRidge },
  { id: "real:okinawa", url: realOkinawa },
  { id: "real:maeda", url: realMaeda },
  { id: "real:truman", url: realTruman },
  { id: "real:cert", url: realCert },
];

interface ShotSpec {
  id: string;
  phase: string;
  sentence: number;
  imageUrl: string;
  transition: Transition;
  cues?: [string, string][];
  draw: (f: ShotFrame) => void;
}

const SPECS: ShotSpec[] = [
  { id: "hook", phase: "شروع", sentence: 0, imageUrl: img01, transition: "dissolve", cues: [["weapon", "weapon"], ["seventy", "seventy"]], draw: shotHook },
  { id: "vow", phase: "پیمان", sentence: 1, imageUrl: img02, transition: "dissolve", cues: [["doss", "doss"], ["gun", "gun"]], draw: shotVow },
  { id: "climb", phase: "صعود", sentence: 2, imageUrl: img03, transition: "whip", cues: [["four", "four"], ["hacksaw", "hacksaw"]], draw: shotClimb },
  { id: "retreat", phase: "عقب‌نشینی", sentence: 3, imageUrl: img04, transition: "flash", cues: [["fire", "fire"], ["stranded", "stranded"]], draw: shotRetreat },
  { id: "prayer", phase: "دعا", sentence: 4, imageUrl: img05, transition: "dissolve", cues: [["lord", "lord"], ["more", "more"]], draw: shotPrayer },
  { id: "rope", phase: "طناب نجات", sentence: 5, imageUrl: img06, transition: "zoom", cues: [["knot", "knot"], ["lowers", "lowers"]], draw: shotRope },
  { id: "dawn", phase: "۷۵ نجات", sentence: 6, imageUrl: img07, transition: "dissolve", cues: [["dawn", "dawn"], ["seventy", "seventy"]], draw: shotDawn },
  { id: "sacrifice", phase: "فداکاری", sentence: 7, imageUrl: img08, transition: "flash", cues: [["grenade", "grenade"], ["stretcher", "stretcher"]], draw: shotSacrifice },
  { id: "medal", phase: "مدال افتخار", sentence: 8, imageUrl: img09, transition: "zoom", cues: [["medal", "medal"], ["first", "first"]], draw: shotMedal },
  { id: "finale", phase: "جاودانه", sentence: 9, imageUrl: img10, transition: "dissolve", cues: [["seventy", "seventy"], ["follow", "follow"]], draw: shotFinale },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function findWordTime(tl: Timeline, sentence: number, word: string): number | undefined {
  const s = tl.sentences[sentence];
  if (!s) return undefined;
  const key = norm(word);
  for (const ch of tl.chunks) {
    for (const w of ch.words) {
      if (w.start >= s.start - 0.02 && w.start <= s.end + 0.02 && norm(w.text).startsWith(key)) {
        return w.start;
      }
    }
  }
  return undefined;
}

export function buildStory(tl: Timeline): Story {
  const total = +(tl.duration + TAIL).toFixed(2);
  const starts = SPECS.map((sp) => (sp.sentence === 0 ? 0 : tl.sentences[sp.sentence].start - 0.16));
  const sfxCues: Record<string, number> = {};

  const shots: Shot[] = SPECS.map((sp, i) => {
    const start = Math.max(0, starts[i]);
    const end = i < SPECS.length - 1 ? Math.max(start + 0.5, starts[i + 1]) : total;
    const cues: Record<string, number> = {};
    for (const [name, word] of sp.cues ?? []) {
      const at = findWordTime(tl, sp.sentence, word);
      if (at !== undefined) {
        cues[name] = Math.max(0, at - start);
        sfxCues[`${sp.id}.${name}`] = at;
      }
    }
    sfxCues[`shot.${sp.id}`] = start;
    return {
      id: sp.id,
      phase: sp.phase,
      imageUrl: sp.imageUrl,
      start,
      end,
      dur: end - start,
      transition: sp.transition,
      cues,
      draw: sp.draw,
    };
  });

  return { shots, chunks: tl.chunks, total, duration: tl.duration, sfxCues, extras: EXTRAS };
}
