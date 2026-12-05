import { expect, it } from "vitest";
import { buildSettlement } from "@/domain/ledger";
import type { LedgerEntry } from "@/domain/types";
import { ManualClock } from "@/domain/clock";
import { describeAdapters, type Harness } from "./harness";

const NOW = "2026-06-20T00:00:00.000Z";

function settlement(newId: () => string) {
  return buildSettlement({
    challengeId: "ch-settle",
    outcome: "fail",
    amount: 40,
    causeName: "Lesson Fund",
    charityName: "Neutral Charity (placeholder)",
    protectedAccountIds: ["wallet:casey", "wallet:riley"],
    now: NOW,
    newId,
  });
}

describeAdapters("ledger transaction", (harness: Harness) => {
  it("rejects an unbalanced append and leaves no rows", async () => {
    let n = 0;
    const ctx = await harness.open(new ManualClock(Date.parse(NOW)), () => `id-${++n}`);
    const bad: LedgerEntry = {
      id: "bad-1",
      txId: "bad-tx",
      accountId: "wallet:casey",
      amount: 5,
      memo: "not conserved",
      createdAt: NOW,
      challengeId: "ch-settle",
    };
    await expect(ctx.ledger.append([bad])).rejects.toMatchObject({ code: "unbalanced" });
    expect(await ctx.ledger.all()).toEqual([]);
  });

  it("rolls back a settlement when a later step throws", async () => {
    let n = 0;
    const ctx = await harness.open(new ManualClock(Date.parse(NOW)), () => `id-${++n}`);
    const entries = settlement(() => `set-${++n}`);
    await expect(
      ctx.uow.transaction(async () => {
        await ctx.ledger.append(entries);
        throw new Error("settlement failed");
      }),
    ).rejects.toThrow(/settlement failed/);
    expect(await ctx.ledger.all()).toEqual([]);
  });

  it("refuses a second settlement for the same challenge", async () => {
    let n = 0;
    const ctx = await harness.open(new ManualClock(Date.parse(NOW)), () => `id-${++n}`);
    const first = settlement(() => `first-${++n}`);
    const second = settlement(() => `second-${++n}`);
    await ctx.ledger.append(first);
    await expect(ctx.ledger.append(second)).rejects.toThrow();
    expect(await ctx.ledger.all()).toHaveLength(first.length);
    expect(await ctx.ledger.balance("burn:ch-settle")).toBe(40);
  });
});
