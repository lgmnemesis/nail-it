import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { walletAccount } from "@/domain/accounts";
import { ManualClock, systemClock } from "@/domain/clock";
import { OPENING_BALANCE } from "@/domain/constants";
import { sumEntries } from "@/domain/ledger";
import type { NailItService } from "@/domain/service";
import { describeAdapters, type Harness, type Opened } from "./harness";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const START = Date.parse("2026-06-01T12:00:00.000Z");

let sequence = 0;

function ids(): string {
  sequence += 1;
  return `id-${sequence}`;
}

async function open(harness: Harness, start = START): Promise<Opened & { clock: ManualClock }> {
  const clock = new ManualClock(start);
  const opened = await harness.open(clock, ids);
  return { ...opened, clock };
}

async function user(app: NailItService, id: string, name: string): Promise<void> {
  await app.createUser({ id, name, passwordHash: "hash", passwordSalt: "salt" });
}

async function startedChallenge(
  ctx: Opened & { clock: ManualClock },
  ownerId: string,
  backerIds: string[],
  voterId?: string,
): Promise<string> {
  const id = await ctx.app.createChallenge({
    ownerId,
    title: "Test Chart",
    artist: "Studio",
    causeName: "Lesson Fund",
    stakePoints: 100,
    proofLine: "Play it clean, no stops.",
    passCriteria: "One take, full form.",
    deadline: new Date(ctx.clock.now().getTime() + 14 * DAY).toISOString(),
    youtube: { videoId: "M2Ufi3C1cy8", startSec: 0, endSec: 90 },
    freeText: "A short test chart.",
  });
  await ctx.app.addSection(id, ownerId, { name: "Intro", startSec: 0, endSec: 10 });
  await ctx.app.setBaseline(id, ownerId, {
    link: "https://example.com/base",
    note: "day 1",
  });
  for (const backerId of backerIds) {
    await ctx.app.inviteBacker(id, ownerId, backerId);
  }
  if (voterId) {
    await ctx.app.inviteVoter(id, ownerId, voterId);
  }
  await ctx.app.lockChallenge(id, ownerId);
  await ctx.app.activateChallenge(id, ownerId);
  return id;
}

describeAdapters("storage contract", (harness) => {
  it("runs an uncontested pass and keeps pledges out of wallets", async () => {
    const ctx = await open(harness);
    await user(ctx.app, "casey", "Casey Cole");
    await user(ctx.app, "riley", "Riley Brooks");
    const id = await startedChallenge(ctx, "casey", ["riley"]);
    expect(await ctx.app.ledgerBalance(walletAccount("casey"))).toBe(OPENING_BALANCE - 100);
    await ctx.app.pledge(id, "riley", 40);
    expect(await ctx.app.ledgerBalance(walletAccount("riley"))).toBe(OPENING_BALANCE - 40);

    const sectionId = (await ctx.app.getChallenge(id)).sections[0]?.id;
    expect(sectionId).toBeTruthy();
    if (!sectionId) {
      return;
    }
    await ctx.app.logRun(id, "casey", { sectionId, forecast: 0.9, outcome: "clean" });
    await ctx.app.logRun(id, "casey", { sectionId, forecast: 0.9, outcome: "miss" });
    await expect(ctx.app.getPractice(id, "riley")).rejects.toThrow(/shed/);
    const backerView = await ctx.app.getBackerView(id, "riley");
    expect(JSON.stringify(backerView)).not.toContain("forecast");
    expect(backerView.summaries.length).toBeGreaterThan(0);

    await expect(
      ctx.app.updateChallenge(id, "casey", { passCriteria: "easier now" }),
    ).rejects.toThrow(/locked/);

    ctx.clock.advance(10 * DAY);
    await ctx.app.submitProof(id, "casey", { link: "https://example.com/proof", note: "take" });
    ctx.clock.advance(48 * HOUR - 1);
    expect((await ctx.app.getChallenge(id)).state).toBe("proof_submitted");
    ctx.clock.advance(1);
    const passed = await ctx.app.getChallenge(id);
    expect(passed.state).toBe("passed");
    expect(passed.resolution).toBe("uncontested_pass");
    expect(await ctx.app.ledgerBalance(`escrow:${id}`)).toBe(0);
    expect(await ctx.app.ledgerBalance(`burn:${id}`)).toBe(140);
    expect(await ctx.app.ledgerBalance(`cause:${id}`)).toBe(0);
    expect(await ctx.app.ledgerBalance(walletAccount("riley"))).toBe(OPENING_BALANCE - 40);
    expect(await ctx.app.ledgerBalance(walletAccount("casey"))).toBe(OPENING_BALANCE - 100);
    const ledger = await ctx.app.getLedger(id, "riley");
    expect(ledger.wouldHave).toEqual([{ beneficiary: "Lesson Fund", amount: 140 }]);
    const burnBefore = await ctx.app.ledgerBalance(`burn:${id}`);
    await ctx.app.getChallenge(id);
    expect(await ctx.app.ledgerBalance(`burn:${id}`)).toBe(burnBefore);
    expect(sumEntries(await ctx.app.allLedgerEntries())).toBe(0);

    const reloaded = ctx.reload(ctx.clock);
    expect((await reloaded.getChallenge(id)).state).toBe("passed");
    expect((await reloaded.getChallenge(id)).sections[0]?.bpm).toBe(68);
  });

  it("fails a challenge when the 48 hour answer window closes", async () => {
    const ctx = await open(harness);
    await user(ctx.app, "morgan", "Morgan Ellis");
    await user(ctx.app, "riley", "Riley Brooks");
    await user(ctx.app, "jordan", "Jordan Hale");
    const id = await startedChallenge(ctx, "morgan", ["riley"], "jordan");
    await ctx.app.pledge(id, "riley", 30);
    ctx.clock.advance(2 * DAY);
    await ctx.app.submitProof(id, "morgan", { link: "https://example.com/proof", note: "take" });
    await ctx.app.raiseChallenge(id, "riley", "The bridge rushes past the proof line.");
    await expect(ctx.app.raiseChallenge(id, "riley", "Again.")).rejects.toThrow(/already/);
    await expect(ctx.app.raiseChallenge(id, "jordan", "I doubt it.")).rejects.toThrow(/backer/);
    await expect(ctx.app.raiseChallenge(id, "riley", "   ")).rejects.toThrow(/doubt/);

    const challenged = await ctx.app.getChallenge(id);
    expect(challenged.state).toBe("challenged");
    ctx.clock.setMs(Date.parse(challenged.responseDeadline ?? ""));
    const failed = await ctx.app.getChallenge(id);
    expect(failed.state).toBe("failed");
    expect(failed.resolution).toBe("response_timeout");
    expect(await ctx.app.ledgerBalance(walletAccount("riley"))).toBe(OPENING_BALANCE - 30);
    expect(await ctx.app.ledgerBalance(walletAccount("jordan"))).toBe(OPENING_BALANCE);
    const ledger = await ctx.app.getLedger(id, "jordan");
    expect(ledger.wouldHave[0]?.beneficiary).toBe("Neutral Charity (placeholder)");
    expect(ledger.wouldHave[0]?.amount).toBe(130);
    await expect(ctx.app.castVote(id, "jordan", "pass")).rejects.toThrow(/not open/);
  });

  it("hides votes until the room is in, then settles without paying voters", async () => {
    const ctx = await open(harness);
    await user(ctx.app, "morgan", "Morgan Ellis");
    await user(ctx.app, "riley", "Riley Brooks");
    await user(ctx.app, "sam", "Sam Okonkwo");
    await user(ctx.app, "jordan", "Jordan Hale");
    const id = await startedChallenge(ctx, "morgan", ["riley", "sam"], "jordan");
    await ctx.app.pledge(id, "riley", 20);
    ctx.clock.advance(DAY);
    await ctx.app.submitProof(id, "morgan", { link: "https://example.com/p", note: "take" });
    await ctx.app.raiseChallenge(id, "sam", "The recap is two clicks early.");
    ctx.clock.advance(HOUR);
    await ctx.app.addResponse(id, "morgan", { link: "https://example.com/answer", note: "fixed" });

    const hidden = await ctx.app.getVoteView(id, "jordan");
    expect(hidden.phase).toBe("hidden");
    expect(hidden).not.toHaveProperty("votes");
    expect(hidden).not.toHaveProperty("passCount");

    const still = await ctx.app.castVote(id, "riley", "pass");
    expect(still.phase).toBe("hidden");
    if (still.phase !== "hidden") {
      return;
    }
    expect(still.yourChoice).toBe("pass");
    const { yourChoice: _ownChoice, ...rest } = still;
    expect(JSON.stringify(rest)).not.toMatch(/pass|fail/);
    expect(await ctx.app.getOwnBallot(id, "riley")).toBe("pass");
    expect(await ctx.app.getOwnBallot(id, "sam")).toBeNull();
    const samView = await ctx.app.getVoteView(id, "sam");
    expect(JSON.stringify(samView)).not.toMatch(/pass|fail/);
    expect(samView).toMatchObject({ phase: "hidden", yourChoice: null, votedCount: 1 });
    await expect(ctx.app.castVote(id, "riley", "fail")).rejects.toThrow(/One vote/);
    await ctx.app.castVote(id, "sam", "fail");
    const revealed = await ctx.app.castVote(id, "jordan", "pass");
    expect(revealed.phase).toBe("revealed");
    if (revealed.phase !== "revealed") {
      return;
    }
    expect(revealed.outcome).toBe("pass");
    expect(revealed.votes.map((vote) => vote.voterName).sort()).toEqual([
      "Jordan Hale",
      "Riley Brooks",
      "Sam Okonkwo",
    ]);
    expect((await ctx.app.getChallenge(id)).state).toBe("passed");
    expect(await ctx.app.ledgerBalance(walletAccount("riley"))).toBe(OPENING_BALANCE - 20);
    expect(await ctx.app.ledgerBalance(walletAccount("sam"))).toBe(OPENING_BALANCE);
    expect(await ctx.app.ledgerBalance(walletAccount("jordan"))).toBe(OPENING_BALANCE);
    expect(await ctx.app.ledgerBalance(walletAccount("morgan"))).toBe(OPENING_BALANCE - 100);
    await expect(ctx.app.castVote(id, "jordan", "fail")).rejects.toThrow(/not open/);
    expect(sumEntries(await ctx.app.allLedgerEntries())).toBe(0);
  });

  it("fails on a tie and when the deadline passes with no proof", async () => {
    const ctx = await open(harness);
    await user(ctx.app, "casey", "Casey Cole");
    await user(ctx.app, "riley", "Riley Brooks");
    await user(ctx.app, "sam", "Sam Okonkwo");
    const missed = await startedChallenge(ctx, "casey", ["riley"]);
    ctx.clock.advance(14 * DAY);
    expect((await ctx.app.getChallenge(missed)).resolution).toBe("deadline_miss");

    ctx.clock.setMs(START);
    const id = await startedChallenge(ctx, "casey", ["riley", "sam"]);
    ctx.clock.advance(DAY);
    await ctx.app.submitProof(id, "casey", { link: "https://example.com/p", note: "take" });
    await ctx.app.raiseChallenge(id, "riley", "The outro falls apart.");
    ctx.clock.advance(HOUR);
    await ctx.app.addResponse(id, "casey", { link: "https://example.com/a", note: "again" });
    await ctx.app.castVote(id, "riley", "pass");
    await ctx.app.castVote(id, "sam", "fail");
    const tied = await ctx.app.getChallenge(id);
    expect(tied.state).toBe("failed");
    expect(tied.resolution).toBe("vote_tie");
    expect(await ctx.app.ledgerBalance(walletAccount("riley"))).toBe(OPENING_BALANCE);
    expect(await ctx.app.ledgerBalance(walletAccount("sam"))).toBe(OPENING_BALANCE);
  });

  it("seeds Hot Wired and a challenge that is waiting on votes", async () => {
    const ctx = await open(harness);
    const dir = mkdtempSync(path.join(tmpdir(), "nailit-seed-"));
    const nowMs = Date.now();
    expect(await ctx.seed(dir, nowMs)).toBe(true);
    expect(await ctx.seed(dir, nowMs)).toBe(false);
    const app = ctx.reload(systemClock);
    const hot = await app.getChallenge("ch-hot-wired");
    expect(hot.title).toBe("Hot Wired");
    expect(hot.state).toBe("active");
    expect(hot.sections.map((section) => section.name)).toEqual([
      "Intro lick",
      "Verse chicken-pickin'",
      "Solo A",
      "Solo B",
      "Outro",
    ]);
    expect(hot.backers).toHaveLength(2);
    const practice = await app.getPractice("ch-hot-wired", "user-casey");
    expect(practice.queue[0]?.name).toBe("Solo B");
    expect(practice.queue[0]?.queuedFirst).toBe(true);
    expect(practice.queue[1]?.name).toBe("Verse chicken-pickin'");
    const backer = await app.getBackerView("ch-hot-wired", "user-riley");
    expect(backer.summaries.length).toBeGreaterThan(0);
    expect(backer.yourPledge).toBe(80);
    expect(backer.reactions.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(backer)).not.toContain("forecast");

    const cliffs = await app.getChallenge("ch-cliffs");
    expect(cliffs.state).toBe("voting");
    const votes = await app.getVoteView("ch-cliffs", "user-jordan");
    expect(votes.phase).toBe("hidden");
    expect(votes).not.toHaveProperty("passCount");
    expect(await app.ledgerBalance(walletAccount("user-casey"))).toBe(OPENING_BALANCE - 200);
    expect(await app.ledgerBalance(walletAccount("user-riley"))).toBe(OPENING_BALANCE - 130);
    expect(await app.ledgerBalance(walletAccount("user-jordan"))).toBe(OPENING_BALANCE);
    expect(sumEntries(await app.allLedgerEntries())).toBe(0);
  });

  it("lets one challenger run two active challenges at once", async () => {
    const ctx = await open(harness);
    await user(ctx.app, "casey", "Casey Cole");
    await user(ctx.app, "riley", "Riley Brooks");
    const first = await startedChallenge(ctx, "casey", ["riley"]);
    const second = await startedChallenge(ctx, "casey", ["riley"]);
    const third = await startedChallenge(ctx, "casey", []);
    expect(new Set([first, second, third]).size).toBe(3);
    for (const id of [first, second, third]) {
      expect((await ctx.app.getChallenge(id)).state).toBe("active");
    }
    expect(await ctx.app.ledgerBalance(walletAccount("casey"))).toBe(OPENING_BALANCE - 300);
    expect(sumEntries(await ctx.app.allLedgerEntries())).toBe(0);
  });
});
