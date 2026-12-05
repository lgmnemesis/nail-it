import { MAX_TITLE_LENGTH } from "./constants";
import { DomainError } from "./errors";

export function emptyToNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = value.trim();
  return text ? text : null;
}

export function requireChunk(value: string, label: string, max = MAX_TITLE_LENGTH): string {
  const text = value.trim();
  if (!text) {
    throw new DomainError("invalid", `${label} is required`);
  }
  if (text.length > max) {
    throw new DomainError("invalid", `${label} is too long`);
  }
  return text;
}
