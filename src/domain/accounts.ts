export function walletAccount(userId: string): string {
  return `wallet:${userId}`;
}

export function escrowAccount(challengeId: string): string {
  return `escrow:${challengeId}`;
}

export function causeAccount(challengeId: string): string {
  return `cause:${challengeId}`;
}

export function burnAccount(challengeId: string): string {
  return `burn:${challengeId}`;
}

export function userIdFromWallet(accountId: string): string | null {
  const prefix = "wallet:";
  if (!accountId.startsWith(prefix)) {
    return null;
  }
  return accountId.slice(prefix.length);
}
