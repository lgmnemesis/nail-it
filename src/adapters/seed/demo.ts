import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { hashPassword } from "@/adapters/auth/password";
import { readMeta, writeMeta } from "@/adapters/sql/migrate";
import type { SqlDriver } from "@/adapters/sql/driver";
import { wireService } from "@/adapters/sql/wire";
import { ManualClock } from "@/domain/clock";
import type { NailItService } from "@/domain/service";
import type { Forecast, Outcome } from "@/domain/types";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const PEOPLE = [
  { id: "user-casey", name: "Casey Cole", password: "casey" },
  { id: "user-riley", name: "Riley Brooks", password: "riley" },
  { id: "user-sam", name: "Sam Okonkwo", password: "sam" },
  { id: "user-jordan", name: "Jordan Hale", password: "jordan" },
  { id: "user-morgan", name: "Morgan Ellis", password: "morgan" },
] as const;

interface RunPlan {
  day: number;
  minute: number;
  section: string;
  forecast: Forecast;
  outcome: Outcome;
}

export async function seedDemo(
  driver: SqlDriver,
  options?: { nowMs?: number; dataDir?: string },
): Promise<boolean> {
  if ((await readMeta(driver, "seed")) === "1") {
    return false;
  }
  const nowMs = options?.nowMs ?? Date.now();
  const dataDir = options?.dataDir ?? path.join(process.cwd(), "data");
  const clock = new ManualClock(nowMs - 20 * DAY);
  const { app } = wireService(driver, clock);
  await driver.transaction(async () => {
    await writeDemo(app, clock, nowMs, dataDir);
    await writeMeta(driver, "seed", "1");
  });
  return true;
}

async function writeDemo(
  app: NailItService,
  clock: ManualClock,
  nowMs: number,
  dataDir: string,
): Promise<void> {
  for (const person of PEOPLE) {
    const hashed = hashPassword(person.password);
    await app.createUser({
      id: person.id,
      name: person.name,
      passwordHash: hashed.hash,
      passwordSalt: hashed.salt,
    });
  }
  await seedHotWired(app, clock, nowMs, dataDir);
  await seedCliffs(app, clock, nowMs);
}

async function seedHotWired(
  app: NailItService,
  clock: ManualClock,
  nowMs: number,
  dataDir: string,
): Promise<void> {
  clock.setMs(utcTime(nowMs, -4, 15, 0));
  const id = "ch-hot-wired";
  await app.createChallenge({
    id,
    ownerId: "user-casey",
    title: "Hot Wired",
    artist: "Brent Mason",
    causeName: "Neighborhood Guitar Library",
    stakePoints: 200,
    proofLine:
      "Play Hot Wired from the intro lick through the outro, continuous, in time, no restarts.",
    passCriteria:
      "One unedited take of the full form. Tempo holds with the recording. No dropped sections.",
    deadline: new Date(utcTime(nowMs, 10, 15, 0)).toISOString(),
    youtube: { videoId: "M2Ufi3C1cy8", startSec: 0, endSec: 271 },
    libraryPick: "hot-wired",
    tab: [
      "e|-----------------",
      "B|-----5--8--5-----",
      "G|--5-----------5--",
      "D|-----------------",
      "A|-----------------",
      "E|-----------------",
    ].join("\n"),
  });
  const sections = [
    { name: "Intro lick", startSec: 5, endSec: 18 },
    { name: "Verse chicken-pickin'", startSec: 18, endSec: 42 },
    { name: "Solo A", startSec: 65, endSec: 92 },
    { name: "Solo B", startSec: 100, endSec: 135 },
    { name: "Outro", startSec: 220, endSec: 260 },
  ];
  for (const section of sections) {
    await app.addSection(id, "user-casey", section);
  }
  await app.setBaseline(id, "user-casey", {
    link: "https://example.com/takes/hot-wired-baseline",
    note: "Day 1 baseline. Slow enough to hear the form.",
  });
  await app.inviteBacker(id, "user-casey", "user-riley");
  await app.inviteBacker(id, "user-casey", "user-sam");
  await app.lockChallenge(id, "user-casey");
  await app.activateChallenge(id, "user-casey");
  await app.pledge(id, "user-riley", 80);
  await app.pledge(id, "user-sam", 40);

  const plans: RunPlan[] = [
    { day: -4, minute: 0, section: "Intro lick", forecast: 0.5, outcome: "clean" },
    { day: -4, minute: 1, section: "Intro lick", forecast: 0.7, outcome: "clean" },
    { day: -4, minute: 2, section: "Intro lick", forecast: 0.9, outcome: "clean" },
    { day: -4, minute: 3, section: "Verse chicken-pickin'", forecast: 0.5, outcome: "clean" },
    { day: -4, minute: 4, section: "Verse chicken-pickin'", forecast: 0.5, outcome: "miss" },
    { day: -4, minute: 5, section: "Solo B", forecast: 0.9, outcome: "miss" },
    { day: -3, minute: 0, section: "Intro lick", forecast: 0.7, outcome: "clean" },
    { day: -3, minute: 1, section: "Intro lick", forecast: 0.7, outcome: "clean" },
    { day: -3, minute: 2, section: "Intro lick", forecast: 0.5, outcome: "clean" },
    { day: -3, minute: 3, section: "Solo A", forecast: 0.5, outcome: "clean" },
    { day: -3, minute: 4, section: "Solo A", forecast: 0.5, outcome: "clean" },
    { day: -3, minute: 5, section: "Solo A", forecast: 0.5, outcome: "clean" },
    { day: -3, minute: 6, section: "Solo B", forecast: 0.7, outcome: "miss" },
    { day: -2, minute: 0, section: "Verse chicken-pickin'", forecast: 0.7, outcome: "clean" },
    { day: -2, minute: 1, section: "Verse chicken-pickin'", forecast: 0.7, outcome: "clean" },
    { day: -2, minute: 2, section: "Verse chicken-pickin'", forecast: 0.9, outcome: "miss" },
    { day: -2, minute: 3, section: "Solo B", forecast: 0.5, outcome: "clean" },
    { day: -2, minute: 4, section: "Solo B", forecast: 0.9, outcome: "miss" },
    { day: -1, minute: 0, section: "Solo A", forecast: 0.5, outcome: "miss" },
    { day: -1, minute: 1, section: "Solo B", forecast: 0.7, outcome: "miss" },
    { day: -1, minute: 2, section: "Outro", forecast: 0.9, outcome: "clean" },
    { day: -1, minute: 3, section: "Outro", forecast: 0.9, outcome: "clean" },
    { day: 0, minute: 0, section: "Outro", forecast: 0.5, outcome: "clean" },
  ];
  const ids = await sectionIds(app, id);
  for (const plan of plans) {
    clock.setMs(slot(nowMs, plan.day, plan.minute));
    const sectionId = ids.get(plan.section);
    if (!sectionId) {
      throw new Error(`Missing section ${plan.section}`);
    }
    await app.logRun(id, "user-casey", {
      sectionId,
      forecast: plan.forecast,
      outcome: plan.outcome,
    });
  }

  clock.setMs(slot(nowMs, -2, 20));
  await app.addReaction(id, "user-sam", { emoji: "👏" });
  clock.setMs(slot(nowMs, -1, 20));
  await app.addReaction(id, "user-riley", { emoji: "🔥" });
  const voiceName = writeBeep(dataDir);
  clock.setMs(slot(nowMs, -1, 22));
  await app.addReaction(id, "user-sam", { voiceNotePath: path.join("voice", voiceName) });
  clock.setMs(slot(nowMs, 0, 4));
  await app.addReaction(id, "user-riley", { emoji: "🎸" });
}

async function seedCliffs(app: NailItService, clock: ManualClock, nowMs: number): Promise<void> {
  clock.setMs(utcTime(nowMs, -16, 15, 0));
  const id = "ch-cliffs";
  await app.createChallenge({
    id,
    ownerId: "user-morgan",
    title: "Cliffs of Dover",
    artist: "Eric Johnson",
    causeName: "Friday Night Jam Fund",
    stakePoints: 150,
    proofLine:
      "Play Cliffs of Dover from the opening phrase through the final cadence, clean, no stops.",
    passCriteria:
      "Single continuous take. Pitch and time hold through the theme and the recap. No edits.",
    deadline: new Date(utcTime(nowMs, 5, 15, 0)).toISOString(),
    youtube: { videoId: "5Nd7EZ3k39s", startSec: 15, endSec: 360 },
    libraryPick: "cliffs-of-dover",
    freeText: "The Austin City Limits arrangement.",
  });
  const sections = [
    { name: "Opening phrase", startSec: 15, endSec: 45 },
    { name: "Theme", startSec: 45, endSec: 90 },
    { name: "Bridge", startSec: 120, endSec: 170 },
    { name: "Recap", startSec: 250, endSec: 330 },
  ];
  for (const section of sections) {
    await app.addSection(id, "user-morgan", section);
  }
  await app.setBaseline(id, "user-morgan", {
    link: "https://example.com/takes/cliffs-baseline",
    note: "Day 1, theme only, under tempo.",
  });
  await app.inviteBacker(id, "user-morgan", "user-riley");
  await app.inviteBacker(id, "user-morgan", "user-sam");
  await app.inviteVoter(id, "user-morgan", "user-jordan");
  await app.lockChallenge(id, "user-morgan");
  await app.activateChallenge(id, "user-morgan");
  await app.pledge(id, "user-riley", 50);
  await app.pledge(id, "user-sam", 25);

  const ids = await sectionIds(app, id);
  const theme = ids.get("Theme");
  const bridge = ids.get("Bridge");
  if (!theme || !bridge) {
    throw new Error("Cliffs sections missing");
  }
  clock.setMs(utcTime(nowMs, -15, 16, 0));
  await app.logRun(id, "user-morgan", { sectionId: theme, forecast: 0.7, outcome: "clean" });
  clock.setMs(utcTime(nowMs, -15, 16, 2));
  await app.logRun(id, "user-morgan", { sectionId: theme, forecast: 0.7, outcome: "clean" });
  clock.setMs(utcTime(nowMs, -15, 16, 4));
  await app.logRun(id, "user-morgan", { sectionId: theme, forecast: 0.5, outcome: "clean" });
  clock.setMs(utcTime(nowMs, -15, 16, 6));
  await app.logRun(id, "user-morgan", { sectionId: bridge, forecast: 0.9, outcome: "miss" });

  clock.setMs(nowMs - 3 * DAY);
  await app.submitProof(id, "user-morgan", {
    link: "https://example.com/takes/cliffs-proof",
    note: "Full take from the theme through the recap.",
  });
  clock.setMs(nowMs - 2 * DAY);
  await app.raiseChallenge(
    id,
    "user-riley",
    "The bridge rushes and the doubled stop-time lick is smeared. That misses the proof line.",
  );
  clock.setMs(nowMs - 12 * HOUR);
  await app.addResponse(id, "user-morgan", {
    link: "https://example.com/takes/cliffs-answer",
    note: "Second take. Bridge counted in, stop-time cleaned up.",
  });
  clock.setMs(nowMs - 14 * DAY);
  await app.addReaction(id, "user-riley", { emoji: "😬" });
}

async function sectionIds(app: NailItService, challengeId: string): Promise<Map<string, string>> {
  const challenge = await app.getChallenge(challengeId);
  return new Map(challenge.sections.map((section) => [section.name, section.id]));
}

function utcTime(nowMs: number, dayOffset: number, hour: number, minute: number): number {
  const now = new Date(nowMs);
  return Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + dayOffset,
    hour,
    minute,
    0,
    0,
  );
}

function slot(nowMs: number, dayOffset: number, minute: number): number {
  if (dayOffset >= 0) {
    return nowMs - (30 - minute) * 60 * 1000;
  }
  return utcTime(nowMs, dayOffset, 16, minute);
}

function writeBeep(dataDir: string): string {
  const dir = path.join(dataDir, "voice");
  mkdirSync(dir, { recursive: true });
  const name = "sam-hot-wired-beep.wav";
  writeFileSync(path.join(dir, name), tinyWav());
  return name;
}

/** Half a second of a quiet tone, so the seeded voice note is a real file. */
function tinyWav(): Buffer {
  const sampleRate = 8000;
  const samples = 4000;
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i += 1) {
    const value = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 2800);
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}
