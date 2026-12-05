import { burnAccount, causeAccount, escrowAccount, walletAccount } from "./accounts";
import { CHARITY_ACCOUNT_ID, MAX_POINTS, MINT_ACCOUNT_ID } from "./constants";
import { DomainError } from "./errors";
import type { LedgerEntry } from "./types";

export interface WouldHave {
  beneficiary: string;
  amount: number;
}

export function assertPoints(amount: number, label: string): void {
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_POINTS) {
    throw new DomainError("invalid", `${label} must be a whole number of points from 1 up`);
  }
}

export function sumEntries(entries: readonly LedgerEntry[]): number {
  let sum = 0;
  for (const entry of entries) {
    sum += entry.amount;
  }
  return sum;
}

export function balanceOf(entries: readonly LedgerEntry[], accountId: string): number {
  let sum = 0;
  for (const entry of entries) {
    if (entry.accountId === accountId) {
      sum += entry.amount;
    }
  }
  return sum;
}

export function assertConserved(entries: readonly LedgerEntry[]): void {
  if (sumEntries(entries) !== 0) {
    throw new DomainError("unbalanced", "Ledger entries must sum to zero");
  }
}

/**
 * Settlement guard. A protected wallet (voter, backer, or challenger)
 * must never be credited by the entries under test.
 */
export function assertNoProtectedCredit(
  entries: readonly LedgerEntry[],
  protectedAccountIds: readonly string[],
): void {
  const protectedIds = new Set(protectedAccountIds);
  for (const entry of entries) {
    if (entry.amount > 0 && protectedIds.has(entry.accountId)) {
      throw new DomainError(
        "protected_credit",
        "Voters and backers must never gain points from a challenge",
      );
    }
  }
}

export function transfer(input: {
  txId: string;
  debitId: string;
  creditId: string;
  fromAccount: string;
  toAccount: string;
  amount: number;
  memo: string;
  createdAt: string;
  challengeId: string | null;
}): LedgerEntry[] {
  assertPoints(input.amount, "Transfer");
  return [
    {
      id: input.debitId,
      txId: input.txId,
      accountId: input.fromAccount,
      amount: -input.amount,
      memo: input.memo,
      createdAt: input.createdAt,
      challengeId: input.challengeId,
    },
    {
      id: input.creditId,
      txId: input.txId,
      accountId: input.toAccount,
      amount: input.amount,
      memo: input.memo,
      createdAt: input.createdAt,
      challengeId: input.challengeId,
    },
  ];
}

/** The only wallet credit in v1: a play-money opening balance from the mint. */
export function buildMint(input: {
  userId: string;
  amount: number;
  now: string;
  newId: () => string;
}): LedgerEntry[] {
  assertPoints(input.amount, "Opening balance");
  const entries = transfer({
    txId: input.newId(),
    debitId: input.newId(),
    creditId: input.newId(),
    fromAccount: MINT_ACCOUNT_ID,
    toAccount: walletAccount(input.userId),
    amount: input.amount,
    memo: "opening balance (non-cashable points)",
    createdAt: input.now,
    challengeId: null,
  });
  assertConserved(entries);
  for (const entry of entries) {
    const creditOk = entry.amount <= 0 || entry.accountId.startsWith("wallet:");
    const debitOk = entry.amount >= 0 || entry.accountId === MINT_ACCOUNT_ID;
    if (!creditOk || !debitOk) {
      throw new DomainError("invalid", "Mint may only fund a wallet from the system mint");
    }
  }
  return entries;
}

/** Wallet debit used for stakes and pledges. Refuses to credit a protected wallet. */
export function buildWalletDebit(input: {
  fromWallet: string;
  toAccount: string;
  amount: number;
  memo: string;
  now: string;
  challengeId: string;
  newId: () => string;
  protectedAccountIds: readonly string[];
}): LedgerEntry[] {
  const entries = transfer({
    txId: input.newId(),
    debitId: input.newId(),
    creditId: input.newId(),
    fromAccount: input.fromWallet,
    toAccount: input.toAccount,
    amount: input.amount,
    memo: input.memo,
    createdAt: input.now,
    challengeId: input.challengeId,
  });
  assertConserved(entries);
  assertNoProtectedCredit(entries, input.protectedAccountIds);
  return entries;
}

/**
 * Pass: escrow -> cause, then burn. Fail: escrow -> neutral charity, then burn.
 * The positive line on the cause or charity is the "would have received" record.
 * Both beneficiary accounts net to zero. Points are not cash and are not returned.
 */
export function buildSettlement(input: {
  challengeId: string;
  outcome: "pass" | "fail";
  amount: number;
  causeName: string;
  charityName: string;
  protectedAccountIds: readonly string[];
  now: string;
  newId: () => string;
}): LedgerEntry[] {
  if (!Number.isInteger(input.amount) || input.amount < 0) {
    throw new DomainError("invalid", "Settlement amount must be a non-negative integer");
  }
  if (input.amount === 0) {
    assertNoProtectedCredit([], input.protectedAccountIds);
    return [];
  }

  const txId = input.newId();
  const creditAccount =
    input.outcome === "pass" ? causeAccount(input.challengeId) : CHARITY_ACCOUNT_ID;
  const creditName = input.outcome === "pass" ? input.causeName : input.charityName;
  const entries: LedgerEntry[] = [
    {
      id: input.newId(),
      txId,
      accountId: escrowAccount(input.challengeId),
      amount: -input.amount,
      memo: `settle ${input.amount} points`,
      createdAt: input.now,
      challengeId: input.challengeId,
    },
    {
      id: input.newId(),
      txId,
      accountId: creditAccount,
      amount: input.amount,
      memo: `would have received ${input.amount} points (${creditName})`,
      createdAt: input.now,
      challengeId: input.challengeId,
    },
    {
      id: input.newId(),
      txId,
      accountId: creditAccount,
      amount: -input.amount,
      memo: `burn ${input.amount} points that ${creditName} would have received`,
      createdAt: input.now,
      challengeId: input.challengeId,
    },
    {
      id: input.newId(),
      txId,
      accountId: burnAccount(input.challengeId),
      amount: input.amount,
      memo: `burned; ${creditName} would have received ${input.amount}`,
      createdAt: input.now,
      challengeId: input.challengeId,
    },
  ];

  assertConserved(entries);
  assertNoProtectedCredit(entries, input.protectedAccountIds);
  return entries;
}

export function readWouldHave(entries: readonly LedgerEntry[]): WouldHave[] {
  const found: WouldHave[] = [];
  for (const entry of entries) {
    if (entry.amount <= 0) {
      continue;
    }
    const match = /^would have received (\d+) points \((.+)\)$/.exec(entry.memo);
    const amountText = match?.[1];
    const name = match?.[2];
    if (!amountText || !name) {
      continue;
    }
    found.push({ beneficiary: name, amount: Number(amountText) });
  }
  return found;
}
