import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DomainError } from "@/domain/errors";
import type { UploadBucket, UploadStore } from "@/domain/ports";

const MAX_BYTES = 8 * 1024 * 1024;

export function createUploadStore(mode: "local" | "disabled", dataDir: string): UploadStore {
  if (mode === "disabled") {
    return {
      mode,
      async save(): Promise<string> {
        throw new DomainError(
          "invalid",
          "File uploads are off on this deployment. Send a link instead.",
        );
      },
      resolve(): string | null {
        return null;
      },
    };
  }
  return {
    mode,
    async save(bucket: UploadBucket, file: { name: string; bytes: Uint8Array }): Promise<string> {
      if (file.bytes.byteLength > MAX_BYTES) {
        throw new DomainError("invalid", "Keep the file under 8 MB");
      }
      const dir = path.join(dataDir, bucket);
      await mkdir(dir, { recursive: true });
      const name = `${randomUUID()}-${safeBase(file.name)}`;
      await writeFile(path.join(dir, name), file.bytes);
      return `${bucket}/${name}`;
    },
    resolve(relative: string): string | null {
      return resolveUnder(dataDir, relative);
    },
  };
}

export function resolveUnder(rootDir: string, relative: string): string | null {
  if (!relative || relative.includes("\0") || relative.includes("..")) {
    return null;
  }
  const root = path.resolve(rootDir);
  const full = path.resolve(root, relative);
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  if (full !== root && !full.startsWith(prefix)) {
    return null;
  }
  return full;
}

export function mediaType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".wav":
      return "audio/wav";
    case ".webm":
      return "audio/webm";
    case ".mp3":
      return "audio/mpeg";
    case ".ogg":
      return "audio/ogg";
    case ".m4a":
      return "audio/mp4";
    case ".mp4":
      return "video/mp4";
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    default:
      return "application/octet-stream";
  }
}

function safeBase(name: string): string {
  const base = path.basename(name).replace(/[^A-Za-z0-9._-]+/g, "-");
  const trimmed = base.replace(/^-+/, "").slice(0, 60);
  return trimmed || "upload.bin";
}
