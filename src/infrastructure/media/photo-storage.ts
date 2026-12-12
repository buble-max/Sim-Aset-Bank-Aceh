import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { getEnv } from "@/infrastructure/config/env";

const PHOTO_STORAGE_KEY_REGEX = /^[a-f0-9]{32}\.webp$/;

export function isValidPhotoStorageKey(key: string): boolean {
  return typeof key === "string" && PHOTO_STORAGE_KEY_REGEX.test(key);
}

function getBaseUploadDir(baseDir?: string): string {
  const dir = baseDir ?? getEnv().UPLOAD_DIR;
  return path.resolve(dir);
}

/**
 * Resolves a validated server-generated random photo key strictly inside UPLOAD_DIR.
 * Throws if the key fails regex validation or attempts path traversal.
 */
export function resolvePhotoPath(storageKey: string, baseDir?: string): string {
  if (!isValidPhotoStorageKey(storageKey)) {
    throw new Error("Invalid photo storage key");
  }

  const resolvedBase = getBaseUploadDir(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, storageKey);
  const prefix = resolvedBase.endsWith(path.sep) ? resolvedBase : `${resolvedBase}${path.sep}`;

  if (!resolvedTarget.startsWith(prefix)) {
    throw new Error("Path traversal blocked");
  }

  return resolvedTarget;
}

export async function saveAssetPhoto(
  data: Buffer,
  baseDir?: string
): Promise<string> {
  const resolvedBase = getBaseUploadDir(baseDir);
  await mkdir(resolvedBase, { recursive: true });

  const storageKey = `${randomBytes(16).toString("hex")}.webp`;
  const targetPath = resolvePhotoPath(storageKey, resolvedBase);
  await writeFile(targetPath, data, { flag: "wx" });
  return storageKey;
}

export async function readAssetPhoto(
  storageKey: string,
  baseDir?: string
): Promise<Buffer | null> {
  if (!isValidPhotoStorageKey(storageKey)) {
    return null;
  }

  try {
    const targetPath = resolvePhotoPath(storageKey, baseDir);
    return await readFile(targetPath);
  } catch {
    return null;
  }
}

export async function deleteAssetPhoto(
  storageKey: string | null | undefined,
  baseDir?: string
): Promise<void> {
  if (!storageKey || !isValidPhotoStorageKey(storageKey)) {
    return;
  }

  try {
    const targetPath = resolvePhotoPath(storageKey, baseDir);
    await unlink(targetPath);
  } catch {
    // Ignore missing file on cleanup
  }
}
