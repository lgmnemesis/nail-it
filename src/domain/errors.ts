export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }
}

/**
 * Next can bundle this class more than once, so instanceof is not enough.
 * The name and code are set in the constructor and survive that split.
 */
export function asDomainError(error: unknown): DomainError | null {
  if (error instanceof DomainError) {
    return error;
  }
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown };
  if (candidate.name !== "DomainError") {
    return null;
  }
  if (typeof candidate.code !== "string" || typeof candidate.message !== "string") {
    return null;
  }
  return error as DomainError;
}
