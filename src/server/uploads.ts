import "server-only";
import { DomainError } from "@/domain/errors";
import type { UploadBucket } from "@/domain/ports";
import { mediaType, resolveUnder } from "@/adapters/uploads/store";
import { getRuntime } from "./runtime";

export { mediaType };

const MAX_BYTES = 8 * 1024 * 1024;

export async function storeUpload(bucket: UploadBucket, file: File): Promise<string> {
  if (file.size > MAX_BYTES) {
    throw new DomainError("invalid", "Keep the file under 8 MB");
  }
  const runtime = await getRuntime();
  if (runtime.uploads.mode === "disabled") {
    throw new DomainError("invalid", uploadDisabledMessage(bucket));
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return runtime.uploads.save(bucket, { name: file.name, bytes });
}

/** Relative paths only. Rejects anything that would leave the data directory. */
export async function resolveStored(relative: string): Promise<string | null> {
  const runtime = await getRuntime();
  if (runtime.uploads.mode === "disabled") {
    return resolveUnder(runtime.dataDir, relative);
  }
  return runtime.uploads.resolve(relative);
}

export function uploadDisabledMessage(bucket: UploadBucket): string {
  if (bucket === "voice") {
    return "Voice notes are not available on this deployment.";
  }
  return "File uploads are off on this deployment. Send a link instead.";
}
