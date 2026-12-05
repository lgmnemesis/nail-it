import { DomainError } from "@/domain/errors";
import type { YoutubeTarget } from "@/domain/types";

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function field(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

export function intField(form: FormData, key: string): number | null {
  const raw = field(form, key);
  if (!raw) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isInteger(value)) {
    return null;
  }
  return value;
}

export function fileField(form: FormData, key: string): File | null {
  const value = form.get(key);
  if (!(value instanceof File) || value.size <= 0) {
    return null;
  }
  return value;
}

/** datetime-local values are read as UTC, matching the label on the form. */
export function parseUtcInput(value: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(value.trim());
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const iso = `${match[1]}T${match[2]}:00.000Z`;
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return new Date(parsed).toISOString();
}

export function extractVideoId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (YOUTUBE_ID.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
      return YOUTUBE_ID.test(id) ? id : null;
    }
    const youtubeHost =
      host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com";
    if (!youtubeHost) {
      return null;
    }
    const fromQuery = url.searchParams.get("v") ?? "";
    if (YOUTUBE_ID.test(fromQuery)) {
      return fromQuery;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    const embedded = parts[0] === "embed" || parts[0] === "shorts" ? (parts[1] ?? "") : "";
    return YOUTUBE_ID.test(embedded) ? embedded : null;
  } catch {
    return null;
  }
}

export function youtubeFromForm(form: FormData): YoutubeTarget | null {
  const raw = field(form, "youtube");
  if (!raw) {
    return null;
  }
  const videoId = extractVideoId(raw);
  if (!videoId) {
    throw new DomainError("invalid", "Use an 11-character YouTube id or a watch URL");
  }
  const startRaw = field(form, "startSec");
  const endRaw = field(form, "endSec");
  const startSec = startRaw ? Number(startRaw) : 0;
  const endSec = endRaw ? Number(endRaw) : Number.NaN;
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    throw new DomainError("invalid", "YouTube end must be a number of seconds");
  }
  return { videoId, startSec, endSec };
}
