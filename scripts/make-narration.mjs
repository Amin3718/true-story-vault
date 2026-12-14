// Generates the cinematic English narration (neural TTS), exact word timings,
// punchy viral-style caption chunks, and an SRT subtitle file.
// Story: The Unarmed Hero of Hacksaw Ridge — Desmond Doss (May 1945).
// Run: node scripts/make-narration.mjs
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const VOICE = "en-US-AndrewMultilingualNeural";
const RATE = "+13%";
const PITCH = "-2Hz";

// One continuous true story, split into 10 narrative beats (1 beat = 1 cinematic shot).
// Tight, high-retention ~56–58s pacing for YouTube Shorts (under 60s total with tail).
const SENTENCES = [
  "He walked into Okinawa's deadliest battle without a weapon, and saved seventy-five lives alone.",
  "Drafted in 1942, medic Desmond Doss vowed never to touch a gun, mocked by his platoon.",
  "May 1945. His unit scales a sheer four-hundred-foot cliff soldiers called Hacksaw Ridge.",
  "Fierce fire drives the battalion back down, leaving dozens of wounded men stranded in the smoke.",
  "Unarmed and alone that night, Doss crawls into the dark, whispering: 'Lord, help me get one more.'",
  "Tying a double bowline knot around a tree stump, he lowers wounded men down the cliff, one by one.",
  "For twelve hours under fire, he never stopped. By dawn, roughly seventy-five men were alive.",
  "Weeks later, grenade shrapnel tore his legs, yet he still gave up his stretcher for another man.",
  "President Truman awarded him the Medal of Honor, the first conscientious objector ever to receive it.",
  "Zero bullets fired. Seventy-five lives saved. Follow for more true stories.",
];

// Output goes to src/assets so Vite bundles everything into the single HTML file.
const OUT = path.resolve("src/assets");
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "narration-"));

const fullText = SENTENCES.join(" ");
let audioFilePath = "";
let metadataFilePath = null;
for (let attempt = 1; attempt <= 4; attempt++) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 20000, synthesisTimeoutMs: 90000 });
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
      sentenceBoundaryEnabled: true,
      wordBoundaryEnabled: true,
    });
    const res = await tts.toFile(tmp, fullText, { rate: RATE, pitch: PITCH });
    audioFilePath = res.audioFilePath;
    metadataFilePath = res.metadataFilePath;
    tts.close();
    break;
  } catch (err) {
    tts.close();
    console.warn(`Attempt ${attempt} failed: ${err.message}`);
    if (attempt === 4) throw err;
    await new Promise((r) => setTimeout(r, 2500 * attempt));
  }
}

fs.copyFileSync(audioFilePath, path.join(OUT, "narration.mp3"));

const TICK = 1e7; // Edge reports offsets in 100-nanosecond ticks
const raw = JSON.parse(fs.readFileSync(metadataFilePath, "utf8")).Metadata;
const rawWordEvents = raw
  .filter((m) => m.Type === "WordBoundary")
  .map((m) => {
    const start = m.Data.Offset / TICK;
    return { text: m.Data.text.Text, start, end: start + m.Data.Duration / TICK };
  });

// Expand multi-word Edge events (e.g. "August 1988") proportionally by char length
const wordEvents = [];
for (const ev of rawWordEvents) {
  const parts = ev.text.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    wordEvents.push(ev);
    continue;
  }
  const totalLen = parts.reduce((a, p) => a + p.length, 0) || 1;
  let cur = ev.start;
  const dur = ev.end - ev.start;
  for (const p of parts) {
    const step = dur * (p.length / totalLen);
    wordEvents.push({ text: p, start: cur, end: cur + step });
    cur += step;
  }
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const tokens = [];
SENTENCES.forEach((s, si) =>
  s.split(/\s+/).filter(Boolean).forEach((t) => tokens.push({ text: t, sentence: si })),
);

const words = [];
let j = 0;
let lastEnd = 0;
let unmatched = 0;
for (const tok of tokens) {
  const n = norm(tok.text);
  if (!n) {
    words.push({ text: tok.text, start: lastEnd, end: lastEnd, sentence: tok.sentence, matched: true });
    continue;
  }
  let found = -1;
  for (let k = j; k < Math.min(j + 8, wordEvents.length); k++) {
    const en = norm(wordEvents[k].text);
    if (en === n || en.startsWith(n) || n.startsWith(en)) {
      found = k;
      break;
    }
  }
  if (found >= 0) {
    const ev = wordEvents[found];
    words.push({ text: tok.text, start: ev.start, end: ev.end, sentence: tok.sentence, matched: true });
    lastEnd = ev.end;
    j = found + 1;
  } else {
    unmatched++;
    console.warn(`Unmatched token: "${tok.text}" (sentence ${tok.sentence})`);
    words.push({ text: tok.text, start: lastEnd, end: lastEnd, sentence: tok.sentence, matched: false });
  }
}

// Interpolate any unmatched tokens evenly between neighbours
for (let i = 0; i < words.length; i++) {
  if (words[i].matched) continue;
  let e = i;
  while (e < words.length && !words[e].matched) e++;
  const a = i > 0 ? words[i - 1].end : 0;
  const b = e < words.length ? words[e].start : a + 0.25 * (e - i);
  const step = Math.max(0.05, (b - a) / (e - i));
  for (let k = i; k < e; k++) {
    words[k].start = a + step * (k - i);
    words[k].end = a + step * (k - i + 1);
  }
  i = e - 1;
}

const lastWordEnd = Math.max(...words.map((w) => w.end));
const duration = +(lastWordEnd + 0.35).toFixed(3);

const sentences = SENTENCES.map((s, si) => {
  const sw = words.filter((w) => w.sentence === si);
  return {
    index: si,
    text: s,
    start: si === 0 ? 0 : +sw[0].start.toFixed(3),
    end: +sw[sw.length - 1].end.toFixed(3),
  };
});

// Clean viral Shorts caption chunks: 2–3 words, balanced, never leaving a 1-word orphan
const chunks = [];
for (let si = 0; si < SENTENCES.length; si++) {
  const sw = words
    .filter((w) => w.sentence === si)
    .map((w) => ({ text: w.text, start: +w.start.toFixed(3), end: +w.end.toFixed(3) }));

  const clauses = [];
  let buf = [];
  for (let wi = 0; wi < sw.length; wi++) {
    const w = sw[wi];
    const next = sw[wi + 1];
    buf.push(w);
    const beforeYear = /,$/.test(w.text) && next && /^\d{4}\.?$/.test(next.text);
    if (!beforeYear && /[,;:.!?]['"]?$/.test(w.text)) {
      clauses.push(buf);
      buf = [];
    }
  }
  if (buf.length) clauses.push(buf);

  for (const cl of clauses) {
    let i = 0;
    while (i < cl.length) {
      const rem = cl.length - i;
      let take;
      if (rem <= 3) take = rem;
      else if (rem === 4) take = 2;
      else take = 3;
      const slice = cl.slice(i, i + take);
      const charLen = slice.reduce((a, w) => a + w.text.length, 0) + (slice.length - 1);
      if (take === 3 && charLen > 24 && rem >= 5) {
        take = 2;
      }
      const group = cl.slice(i, i + take);
      chunks.push({
        text: group.map((w) => w.text).join(" "),
        start: group[0].start,
        end: group[group.length - 1].end,
        words: group,
      });
      i += take;
    }
  }
}

const timeline = {
  voice: VOICE,
  rate: RATE,
  duration,
  wordCount: words.length,
  sentences,
  chunks,
};
fs.writeFileSync(path.join(OUT, "timeline.json"), JSON.stringify(timeline, null, 2));

const srtTime = (sec) => {
  const ms = Math.round(sec * 1000);
  const h = String(Math.floor(ms / 3600000)).padStart(2, "0");
  const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, "0");
  const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, "0");
  const r = String(ms % 1000).padStart(3, "0");
  return `${h}:${m}:${s},${r}`;
};
const srt = chunks
  .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`)
  .join("\n");
fs.writeFileSync(path.join(OUT, "captions.srt"), srt);

fs.rmSync(tmp, { recursive: true, force: true });

console.log(`Voice: ${VOICE} (${RATE}, ${PITCH})`);
console.log(`Duration: ${duration}s | Words: ${words.length} | Unmatched: ${unmatched} | Chunks: ${chunks.length}`);
for (const s of sentences) {
  console.log(`#${s.index} [${s.start.toFixed(2)}s - ${s.end.toFixed(2)}s] (${(s.end - s.start).toFixed(2)}s) ${s.text.slice(0, 66)}`);
}
