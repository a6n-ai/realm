import { sniffUploadImage, type UploadImageType } from "@foundry/commons/util/image-sniff";
import { nanoid } from "nanoid";
import type { Permission } from "../auth/permissions";

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const FILES_PATH = "/api/files/";

/** Where an upload may go (its key prefix), and the permission that goes with it. */
export const PREFIXES = { dishes: "kitchen:update", plans: "kitchen:update", promotions: "settings:update" } as const satisfies Record<string, Permission>;
export type Prefix = keyof typeof PREFIXES;
export const isPrefix = (v: unknown): v is Prefix => typeof v === "string" && Object.hasOwn(PREFIXES, v);

/** Lowercase, keep only [a-z0-9._-], collapse repeats. Never returns empty. */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned || cleaned === "." || cleaned === "..") return "file";
  return cleaned;
}

/** `<prefix>/<nanoid>/<name>`: the one object-key layout for uploads. */
export const uploadKey = (prefix: string, name: string): string => `${prefix}/${nanoid()}/${sanitizeFilename(name)}`;

/** Static (public) files live under public/; secured ones sit outside it, as in TiffinGrab. */
export const PUBLIC_KEY_PREFIX = "public/";

/** The one key shape the bucket holds; the serve route refuses anything else. */
export const KEY = /^(public\/)?(dishes|plans|promotions)\/[A-Za-z0-9_-]{21}\/[a-z0-9._-]+$/;

/** The stored value for a public image: a same-origin path that renders on both hosts. */
export const PUBLIC_IMAGE_PATH = /^\/api\/files\/public\/(dishes|plans|promotions)\/[A-Za-z0-9_-]{21}\/[a-z0-9._-]+$/;

export const urlFor = (key: string) => `${FILES_PATH}${key}`;

/** Size and sniff the bytes (File.type only reflects the file name, so a renamed PDF would pass it). */
export async function readImageUpload(file: File): Promise<{ bytes: Uint8Array; type: UploadImageType } | { error: string }> {
  if (file.size > MAX_IMAGE_BYTES) return { error: "Image must be 5 MB or smaller" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffUploadImage(bytes);
  return type ? { bytes, type } : { error: "Only PNG, JPEG, WebP or GIF images are allowed" };
}

export async function storeImage(bucket: R2Bucket, file: File, prefix: Prefix, isPublic: boolean): Promise<{ key: string; url: string } | { error: string }> {
  const image = await readImageUpload(file);
  if ("error" in image) return image;
  const key = `${isPublic ? PUBLIC_KEY_PREFIX : ""}${uploadKey(prefix, file.name)}`;
  await bucket.put(key, image.bytes, { httpMetadata: { contentType: image.type } });
  return { key, url: urlFor(key) };
}
