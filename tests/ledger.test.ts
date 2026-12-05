import { describe, expect, it } from "vitest";
import { burnAccount, causeAccount, escrowAccount, walletAccount } from "@/domain/accounts";
import { CHARITY_ACCOUNT_ID, MINT_ACCOUNT_ID } from "@/domain/constants";
import { DomainError } from "@/domain/errors";
import {
  assertNoProtectedCredit,
  balanceOf,
  buildMint,
  buildSettlement,
  buildWalletDebit,
  readWouldHave,
  sumEntries,
} from "@/domain/ledger";
import type { LedgerEntry } from "@/domain/types";

function ids() {
  let n = 0;
  return () => `id-${n++}`;
}

function apply(entries: readonly LedgerEntry[]): Map<string, number> {
  const balances = new Map<string, number>();
  for (const entry of entries) {
    balances.set(entry.accountId, (balances.get(entry.accountId) ?? 0) + entry.amount);
  }
  return balances;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("points ledger", () => {
  it("moves stake and pledges out of wallets and conserves points", () => {
    const newId = ids();
    const now = "2026-06-01T00:00:00.000Z";
    const owner = walletAccount("owner");
    const backer = walletAccount("backer");
    const escrow = escrowAccount("ch");
    const entries = [
      ...buildMint({ userId: "owner", amount: 500, now, newId }),
      ...buildMint({ userId: "backer", amount: 500, now, newId }),
      ...buildWalletDebit({
        fromWallet: owner,
        toAccount: escrow,
        amount: 200,
        memo: "stake 200 points",
        now,
        challengeId: "ch",
        newId,
        protectedAccountIds: [owner],
      }),
      ...buildWalletDebit({
        fromWallet: backer,
        toAccount: escrow,
        amount: 80,
        memo: "pledge 80 points",
        now,
        challengeId: "ch",
        newId,
        protectedAccountIds: [backer],
      }),
    ];
    expect(sumEntries(entries)).toBe(0);
    const balances = apply(entries);
    expect(balances.get(owner)).toBe(300);
    expect(balances.get(backer)).toBe(420);
    expect(balances.get(escrow)).toBe(280);
  });

  it("sends a pass to the cause, then burns it, with a would-have record", () => {
    const entries = buildSettlement({
      challengeId: "ch",
      outcome: "pass",
      amount: 280,
      causeName: "Neighborhood Guitar Library",
      charityName: "Neutral Charity (placeholder)",
      protectedAccountIds: [walletAccount("owner"), walletAccount("backer")],
      now: "2026-06-20T00:00:00.000Z",
      newId: ids(),
    });
    expect(sumEntries(entries)).toBe(0);
    expect(balanceOf(entries, escrowAccount("ch"))).toBe(-280);
    expect(balanceOf(entries, causeAccount("ch"))).toBe(0);
    expect(balanceOf(entries, burnAccount("ch"))).toBe(280);
    expect(readWouldHave(entries)).toEqual([
      { beneficiary: "Neighborhood Guitar Library", amount: 280 },
    ]);
    expect(entries.some((entry) => entry.accountId.startsWith("wallet:"))).toBe(false);
  });

  it("sends a fail to the neutral charity, then burns it", () => {
    const entries = buildSettlement({
      challengeId: "ch",
      outcome: "fail",
      amount: 150,
      causeName: "Neighborhood Guitar Library",
      charityName: "Neutral Charity (placeholder)",
      protectedAccountIds: [walletAccount("voter")],
      now: "2026-06-20T00:00:00.000Z",
      newId: ids(),
    });
    expect(balanceOf(entries, CHARITY_ACCOUNT_ID)).toBe(0);
    expect(balanceOf(entries, burnAccount("ch"))).toBe(150);
    expect(readWouldHave(entries)).toEqual([
      { beneficiary: "Neutral Charity (placeholder)", amount: 150 },
    ]);
  });

  it("throws if a hypothetical entry would credit a voter", () => {
    const voter = walletAccount("voter-x");
    const settled = buildSettlement({
      challengeId: "ch",
      outcome: "pass",
      amount: 40,
      causeName: "Cause",
      charityName: "Charity",
      protectedAccountIds: [],
      now: "2026-06-20T00:00:00.000Z",
      newId: ids(),
    });
    const hypothetical = settled.map((entry) => {
      if (entry.accountId === causeAccount("ch") && entry.amount > 0) {
        return { ...entry, accountId: voter };
      }
      return entry;
    });
    expect(sumEntries(hypothetical)).toBe(0);
    expect(() => assertNoProtectedCredit(hypothetical, [voter])).toThrow(DomainError);
    try {
      assertNoProtectedCredit(hypothetical, [voter]);
    } catch (error) {
      expect((error as DomainError).code).toBe("protected_credit");
    }
  });

  it("runs the settlement guard on the entries it is about to post", () => {
    expect(() =>
      buildSettlement({
        challengeId: "ch",
        outcome: "pass",
        amount: 25,
        causeName: "Cause",
        charityName: "Charity",
        protectedAccountIds: [causeAccount("ch")],
        now: "2026-06-20T00:00:00.000Z",
        newId: ids(),
      }),
    ).toThrow(/never gain/);
  });

  it("keeps the invariant across randomized pass and fail settlements", () => {
    for (let scenario = 0; scenario < 100; scenario += 1) {
      const rand = mulberry32(10_000 + scenario);
      const newId = ids();
      const now = "2026-07-01T00:00:00.000Z";
      const ownerId = `owner-${scenario}`;
      const stake = 1 + Math.floor(rand() * 400);
      const backerCount = 1 + Math.floor(rand() * 4);
      const backers = Array.from({ length: backerCount }, (_, index) => ({
        id: `backer-${scenario}-${index}`,
        pledge: 1 + Math.floor(rand() * 180),
      }));
      const extraVoters = Array.from({ length: Math.floor(rand() * 3) }, (_, index) => {
        return `voter-${scenario}-${index}`;
      });
      const voterIds = new Set(extraVoters);
      for (const backer of backers) {
        if (rand() < 0.75) {
          voterIds.add(backer.id);
        }
      }
      const outcome = rand() < 0.5 ? "pass" : "fail";
      const challengeId = `ch-${scenario}`;
      const opening = 5_000;
      const entries: LedgerEntry[] = [];
      const fund = (userId: string) => {
        entries.push(...buildMint({ userId, amount: opening, now, newId }));
      };
      fund(ownerId);
      for (const backer of backers) {
        fund(backer.id);
      }
      for (const voterId of extraVoters) {
        fund(voterId);
      }
      entries.push(
        ...buildWalletDebit({
          fromWallet: walletAccount(ownerId),
          toAccount: escrowAccount(challengeId),
          amount: stake,
          memo: "stake",
          now,
          challengeId,
          newId,
          protectedAccountIds: [walletAccount(ownerId)],
        }),
      );
      for (const backer of backers) {
        entries.push(
          ...buildWalletDebit({
            fromWallet: walletAccount(backer.id),
            toAccount: escrowAccount(challengeId),
            amount: backer.pledge,
            memo: "pledge",
            now,
            challengeId,
            newId,
            protectedAccountIds: [walletAccount(backer.id)],
          }),
        );
      }

      const beforeSettle = apply(entries);
      const total = stake + backers.reduce((sum, backer) => sum + backer.pledge, 0);
      const protectedIds = [
        walletAccount(ownerId),
        ...backers.map((backer) => walletAccount(backer.id)),
        ...[...voterIds].map((voterId) => walletAccount(voterId)),
      ];
      const causeName = `Cause ${scenario}`;
      const charityName = "Neutral Charity (placeholder)";
      const settlement = buildSettlement({
        challengeId,
        outcome,
        amount: total,
        causeName,
        charityName,
        protectedAccountIds: protectedIds,
        now,
        newId,
      });
      entries.push(...settlement);
      const after = apply(entries);

      expect(sumEntries(entries), `scenario ${scenario} conserves`).toBe(0);
      expect(after.get(escrowAccount(challengeId))).toBe(0);
      expect(after.get(burnAccount(challengeId))).toBe(total);
      expect(after.get(causeAccount(challengeId)) ?? 0).toBe(0);
      expect(after.get(CHARITY_ACCOUNT_ID) ?? 0).toBe(0);
      expect(after.get(walletAccount(ownerId))).toBe(opening - stake);

      for (const backer of backers) {
        const wallet = walletAccount(backer.id);
        expect(after.get(wallet), `${wallet} pledge stays gone`).toBe(opening - backer.pledge);
        expect(after.get(wallet)).toBe(beforeSettle.get(wallet));
        expect(after.get(wallet) ?? 0).toBeLessThan(opening);
      }
      for (const voterId of voterIds) {
        const wallet = walletAccount(voterId);
        const pledged = backers.find((backer) => backer.id === voterId)?.pledge ?? 0;
        expect(after.get(wallet), `${wallet} voter does not gain`).toBe(opening - pledged);
        expect(after.get(wallet)).toBeLessThanOrEqual(beforeSettle.get(wallet) ?? 0);
      }
      const wouldHave = readWouldHave(settlement);
      expect(wouldHave).toEqual([
        {
          beneficiary: outcome === "pass" ? causeName : charityName,
          amount: total,
        },
      ]);
      expect(after.get(MINT_ACCOUNT_ID)).toBeLessThan(0);
    }
  });
});
