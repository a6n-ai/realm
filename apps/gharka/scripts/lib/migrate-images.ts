import { nanoid } from "nanoid";

// Pure parts of scripts/migrate-images.ts: which columns hold links, how an image is recognised, where it is stored.
export const MAX_BYTES = 5 * 1024 * 1024;

export const TARGETS = [
  { table: "dishes", column: "image", area: "dishes" },
  { table: "plans", column: "image", area: "plans" },
  { table: "promotions", column: "image_url", area: "promotions" },
] as const;

export type ImageType = { mime: string; ext: string };

// Magic bytes only; the same four formats the upload route accepts.
export function sniff(b: Uint8Array): ImageType | null {
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 12 && b.slice(0, 4).join() === "82,73,70,70" && b.slice(8, 12).join() === "87,69,66,80") return { mime: "image/webp", ext: "webp" };
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return { mime: "image/gif", ext: "gif" };
  return null;
}

// Copy of src/lib/files/store.ts: node cannot load that file (it imports TypeScript from node_modules). The test keeps them equal.
export const sanitizeFilename = (name: string): string => {
  const cleaned = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
  return !cleaned || cleaned === "." || cleaned === ".." ? "file" : cleaned;
};

/** Same layout the upload route writes and the serve route accepts. */
export const keyFor = (area: string, name: string, id = nanoid()) => `public/${area}/${id}/${sanitizeFilename(name)}`;

const q = (s: string) => `'${s.replaceAll("'", "''")}'`;

/** Guarded by the old value, so a link someone edited since the read is left alone. */
export const updateSql = (t: { table: string; column: string }, rowId: string, oldUrl: string, newPath: string) =>
  `UPDATE ${t.table} SET ${t.column} = ${q(newPath)} WHERE id = ${q(rowId)} AND ${t.column} = ${q(oldUrl)}`;
