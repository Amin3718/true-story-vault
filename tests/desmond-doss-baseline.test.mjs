import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => readFile(path.join(root, relativePath), "utf8");
const timeline = JSON.parse(await read("src/assets/timeline.json"));
const storySource = await read("src/lib/story.ts");
const shotsSource = await read("src/lib/shots.ts");

const expectedShots = [
  ["hook", 0, "img01", "shotHook"],
  ["vow", 1, "img02", "shotVow"],
  ["climb", 2, "img03", "shotClimb"],
  ["retreat", 3, "img04", "shotRetreat"],
  ["prayer", 4, "img05", "shotPrayer"],
  ["rope", 5, "img06", "shotRope"],
  ["dawn", 6, "img07", "shotDawn"],
  ["sacrifice", 7, "img08", "shotSacrifice"],
  ["medal", 8, "img09", "shotMedal"],
  ["finale", 9, "img10", "shotFinale"],
];

function parseSrtTime(value) {
  const match = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})$/.exec(value);
  assert.ok(match, `Invalid SRT timestamp: ${value}`);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000;
}

function toSrtTime(seconds) {
  const ms = Math.round(seconds * 1000);
  const hours = String(Math.floor(ms / 3_600_000)).padStart(2, "0");
  const minutes = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0");
  const wholeSeconds = String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0");
  const remainder = String(ms % 1000).padStart(3, "0");
  return `${hours}:${minutes}:${wholeSeconds},${remainder}`;
}

test("Doss production retains the 10 expected scene-to-sentence mappings", async () => {
  const match = /const SPECS: ShotSpec\[\] = \[([\s\S]*?)\n\];/.exec(storySource);
  assert.ok(match, "Could not find the Doss storyboard specs");
  const specRows = [...match[1].matchAll(/\{ id: "([^"]+)", phase: "([^"]+)", sentence: (\d+), imageUrl: (img\d+), transition: "([^"]+)", cues: \[\[.*?\]\], draw: (shot\w+) \}/g)];
  assert.equal(specRows.length, 10, "Expected exactly 10 existing scene specs");

  const actual = specRows.map(([, id, , sentence, image, transition, draw]) => [id, Number(sentence), image, draw, transition]);
  const expected = expectedShots.map(([id, sentence, image, draw]) => [id, sentence, image, draw]);
  assert.deepEqual(actual.map((row) => row.slice(0, 4)), expected);
  assert.ok(actual.every((row) => ["dissolve", "zoom", "flash", "whip"].includes(row[4])));
  const sceneStarts = actual.map((row, index) => index === 0 ? 0 : timeline.sentences[row[1]].start - 0.16);
  const roundedSceneStarts = sceneStarts.map((start) => Number(start.toFixed(3)));
  const sceneEnds = actual.map((_, index) => index < actual.length - 1 ? sceneStarts[index + 1] : Number((timeline.duration + 1.6).toFixed(2)));
  assert.deepEqual(roundedSceneStarts, [0, 5.26, 10.88, 16.676, 22.362, 28.9, 35.139, 41.223, 47.019, 52.827]);
  assert.equal(sceneEnds.at(-1), 59.84);
  assert.ok(sceneStarts.every((start, index) => sceneEnds[index] > start));

  const imageImports = new Map(
    [...storySource.matchAll(/import (img\d+) from "\.\.\/assets\/(frames\/[^\"]+)";/g)].map(([, name, relative]) => [name, relative]),
  );
  for (const [, , imageName] of expectedShots) {
    const relative = imageImports.get(imageName);
    assert.ok(relative, `Missing image import for ${imageName}`);
    assert.ok(existsSync(path.join(root, "src/assets", relative)), `Missing scene asset ${relative}`);
  }

  for (const [, , , , , , draw] of specRows) {
    assert.match(shotsSource, new RegExp(`export function ${draw}\\b`), `Missing scene renderer ${draw}`);
  }
});

test("Doss timeline boundaries, narration sentences, and full duration remain stable", async () => {
  assert.equal(timeline.duration, 58.237);
  assert.equal(timeline.wordCount, 154);
  assert.equal(timeline.sentences.length, 10);
  assert.equal(timeline.sentences[0].start, 0);
  assert.equal(timeline.sentences.at(-1).end, 57.887);

  const expectedBounds = [
    [0, 5.077], [5.42, 10.686], [11.04, 16.438], [16.836, 22.168], [22.522, 28.717],
    [29.06, 34.9], [35.299, 41.029], [41.383, 46.803], [47.179, 52.644], [52.987, 57.887],
  ];
  assert.deepEqual(timeline.sentences.map(({ start, end }) => [start, end]), expectedBounds);
  assert.ok(timeline.sentences.every((sentence, index) => sentence.index === index && sentence.start <= sentence.end));

  const scriptSource = await read("scripts/make-narration.mjs");
  const sourceSentences = /const SENTENCES = \[([\s\S]*?)\n\];/.exec(scriptSource);
  assert.ok(sourceSentences, "Could not find canonical Doss narration text");
  const sentenceText = [...sourceSentences[1].matchAll(/^\s*"((?:[^"\\]|\\.)*)",?\s*$/gm)].map((m) => JSON.parse(`"${m[1]}"`));
  assert.deepEqual(timeline.sentences.map((sentence) => sentence.text), sentenceText);
});

test("caption chunks are ordered and SRT exactly follows the Doss word timings", async () => {
  assert.equal(timeline.chunks.length, 62);
  let lastChunkStart = -Infinity;
  let lastWordStart = -Infinity;
  for (const chunk of timeline.chunks) {
    assert.ok(chunk.start <= chunk.end, `Invalid chunk interval: ${chunk.text}`);
    assert.ok(chunk.start >= lastChunkStart, `Chunks are out of order at: ${chunk.text}`);
    lastChunkStart = chunk.start;
    assert.ok(chunk.words.length > 0);
    for (const word of chunk.words) {
      assert.ok(word.start >= lastWordStart, `Word timing moves backwards at: ${word.text}`);
      assert.ok(word.start <= word.end);
      lastWordStart = word.start;
    }
    assert.equal(chunk.text, chunk.words.map((word) => word.text).join(" "));
  }

  const srt = (await read("src/assets/captions.srt")).trim();
  const expectedSrt = timeline.chunks.map((chunk, index) =>
    `${index + 1}\n${toSrtTime(chunk.start)} --> ${toSrtTime(chunk.end)}\n${chunk.text}\n`,
  ).join("\n").trim();
  assert.equal(srt, expectedSrt);

  const blocks = srt.split(/\n\s*\n/);
  assert.equal(blocks.length, timeline.chunks.length);
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split("\n");
    assert.equal(Number(lines[0]), i + 1);
    const [start, end] = lines[1].split(" --> ").map(parseSrtTime);
    assert.equal(start, timeline.chunks[i].start);
    assert.equal(end, timeline.chunks[i].end);
    if (i > 0) assert.ok(start >= parseSrtTime(blocks[i - 1].split("\n")[1].split(" --> ")[0]));
  }
});

test("all six archival references and every original Doss asset still exist", async () => {
  for (const file of [
    "src/assets/real/doss_portrait.jpg",
    "src/assets/real/ridge_rock.jpg",
    "src/assets/real/doss_okinawa.jpg",
    "src/assets/real/doss_maeda.jpg",
    "src/assets/real/truman_award.jpg",
    "src/assets/real/moh_cert.jpg",
  ]) {
    assert.ok(storySource.includes(file.split("/").at(-1)), `Missing Doss archive mapping for ${file}`);
    assert.ok(existsSync(path.join(root, file)), `Missing Doss archive asset ${file}`);
  }

  const manifest = (await read("tests/fixtures/desmond-doss-assets.sha256")).trim().split("\n");
  assert.ok(manifest.length >= 18, "Baseline hash manifest should cover all original production assets");
  for (const line of manifest) {
    const [expectedHash, relativePath] = line.trim().split(/\s+/, 2);
    const bytes = await readFile(path.join(root, relativePath));
    const actualHash = createHash("sha256").update(bytes).digest("hex");
    assert.equal(actualHash, expectedHash, `Original Doss asset changed: ${relativePath}`);
  }
});
