import { MAX_NOTE_LENGTH } from "./constants";
import { DomainError } from "./errors";
import { librarySong } from "./library";
import { emptyToNull } from "./text";
import type { ChallengeTarget, Take, TakeKind, YoutubeTarget } from "./types";

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export function assertYoutube(youtube: YoutubeTarget): void {
  if (!YOUTUBE_ID.test(youtube.videoId)) {
    throw new DomainError("invalid", "YouTube id must be 11 characters");
  }
  if (!Number.isFinite(youtube.startSec) || !Number.isFinite(youtube.endSec)) {
    throw new DomainError("invalid", "YouTube start and end must be numbers");
  }
  if (youtube.startSec < 0 || youtube.endSec <= youtube.startSec) {
    throw new DomainError("invalid", "YouTube end must be after the start");
  }
}

export function assertLibraryPick(id: string): void {
  if (!librarySong(id)) {
    throw new DomainError("invalid", "That library pick is not in the shelf");
  }
}

export function normalizeTarget(input: {
  youtube?: YoutubeTarget | null;
  libraryPick?: string | null;
  freeText?: string | null;
  tab?: string | null;
  proofLine?: string;
}): ChallengeTarget {
  const youtube = input.youtube ?? null;
  if (youtube) {
    assertYoutube(youtube);
  }
  const libraryPick = emptyToNull(input.libraryPick);
  if (libraryPick) {
    assertLibraryPick(libraryPick);
  }
  return {
    youtube,
    libraryPick,
    freeText: emptyToNull(input.freeText),
    tab: emptyToNull(input.tab),
    proofLine: input.proofLine ?? "",
  };
}

export function assertTargetReady(target: ChallengeTarget): void {
  if (target.youtube) {
    assertYoutube(target.youtube);
  }
  if (target.libraryPick) {
    assertLibraryPick(target.libraryPick);
  }
  const hasYoutube = Boolean(target.youtube);
  const hasLibrary = Boolean(target.libraryPick);
  const hasText = Boolean(target.freeText?.trim());
  if (!hasYoutube && !hasLibrary && !hasText) {
    throw new DomainError("invalid", "A target needs a YouTube link, a library pick, or free text");
  }
  if (!target.proofLine.trim()) {
    throw new DomainError("invalid", "The proof line is required before lock");
  }
}

export function cleanTake(
  input: { link?: string | null; filePath?: string | null; note?: string | null },
  kind: TakeKind,
  id: string,
  now: string,
): Take {
  const link = emptyToNull(input.link);
  const filePath = emptyToNull(input.filePath);
  if (!link && !filePath) {
    throw new DomainError("invalid", "Add a link or a file for the take");
  }
  if (link && !isHttpLink(link)) {
    throw new DomainError("invalid", "Link must be an http or https URL");
  }
  if (filePath && filePath.includes("..")) {
    throw new DomainError("invalid", "Take file path is not allowed");
  }
  const note = (input.note ?? "").trim();
  if (note.length > MAX_NOTE_LENGTH) {
    throw new DomainError("invalid", "Keep the note under 500 characters");
  }
  return {
    id,
    kind,
    link,
    filePath,
    note,
    createdAt: now,
  };
}

function isHttpLink(link: string): boolean {
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function describeTarget(target: ChallengeTarget): string {
  const parts: string[] = [];
  if (target.youtube) {
    const clip = `${target.youtube.startSec}s–${target.youtube.endSec}s`;
    parts.push(`YouTube ${target.youtube.videoId} (${clip})`);
  }
  if (target.libraryPick) {
    const song = librarySong(target.libraryPick);
    parts.push(song ? `${song.title} (library)` : target.libraryPick);
  }
  if (target.freeText) {
    parts.push(target.freeText);
  }
  if (parts.length === 0) {
    return "Target not set";
  }
  return parts.join(" · ");
}
