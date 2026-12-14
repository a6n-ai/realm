import { sniffUploadImage, type UploadImageType } from "@foundry/commons/util/image-sniff";
import { newId } from "@foundry/database";
import { sql } from "drizzle-orm";
import type { CrmDb } from "../../db/client";
import type { Who } from "../realtime/access";
import type { StoredAttachment } from "./types";

export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
// The composer's thumbnails are at most 320px a side: 400 KB even as a raw PNG, which Safari makes instead of WebP.
export const MAX_THUMB_BYTES = 512 * 1024;

export type CheckedUpload = { bytes: ArrayBuffer; thumb: ArrayBuffer; name: string; type: UploadImageType };
export type UploadCode = "too_many_files" | "too_big" | "bad_type";

const no = <C extends string>(code: C) => ({ ok: false as const, code });
// From the bytes only: a browser's File.type just repeats the file name.
const sniff = (b: ArrayBuffer) => sniffUploadImage(new Uint8Array(b));

// Shown to people only, never part of a key. The extension follows the bytes, not what the client called it.
const displayName = (raw: string, type: UploadImageType, n: number) => {
  const stem = Array.from(raw.replace(/\.[^.]*$/, "").replace(/[\p{Cc}\p{Cf}/\\]/gu, "").trim()).slice(0, 100).join("");
  return `${stem || `image-${n}`}.${type.slice("image/".length)}`;
};

/** Every file passes or none does. `attachment` and `attachment_thumb` pair up in the order the composer appends them. */
export async function checkUploads(form: FormData): Promise<{ ok: true; files: CheckedUpload[] } | { ok: false; code: UploadCode }> {
  const originals = form.getAll("attachment") as (File | string)[];
  const thumbs = form.getAll("attachment_thumb") as (File | string)[];
  if (originals.length > MAX_FILES) return no("too_many_files");
  const all = [...originals, ...thumbs];
  if (thumbs.length !== originals.length || !all.every((f) => f instanceof File)) return no("bad_type");
  if (originals.some((f) => (f as File).size > MAX_FILE_BYTES) || thumbs.some((f) => (f as File).size > MAX_THUMB_BYTES)) return no("too_big");
  const files: CheckedUpload[] = [];
  for (const [i, original] of (originals as File[]).entries()) {
    const bytes = await original.arrayBuffer();
    const thumb = await (thumbs[i] as File).arrayBuffer();
    const type = sniff(bytes);
    if (!type || !sniff(thumb)) return no("bad_type");
    files.push({ bytes, thumb, type, name: displayName(original.name, type, i + 1) });
  }
  return { ok: true, files };
}

export async function dropUploads(bucket: R2Bucket, stored: StoredAttachment[]): Promise<void> {
  if (stored.length) await bucket.delete(stored.flatMap((a) => [a.key, a.thumbKey]));
}

export async function storeUploads(bucket: R2Bucket, ticketId: string, messageId: string, files: CheckedUpload[]): Promise<StoredAttachment[]> {
  const stored = files.map((f, n): StoredAttachment => {
    const key = `tickets/${ticketId}/${messageId}/${n}`;
    return { key, thumbKey: `${key}.thumb`, name: f.name, type: f.type, size: f.bytes.byteLength };
  });
  const put = (key: string, bytes: ArrayBuffer, contentType: string) => bucket.put(key, bytes, { httpMetadata: { contentType } });
  // All settled before any delete, so a slow put cannot land after the cleanup.
  const done = await Promise.allSettled(files.flatMap((f, n) => [put(stored[n]!.key, f.bytes, f.type), put(stored[n]!.thumbKey, f.thumb, sniff(f.thumb)!)]));
  const failed = done.find((r) => r.status === "rejected");
  if (failed) {
    await dropUploads(bucket, stored);
    throw failed.reason;
  }
  return stored;
}

/** Check, store, then write. A write that is refused or throws takes its objects back out. */
export async function writeWithUploads<R extends { ok: boolean }>(
  bucket: R2Bucket,
  ticketId: string,
  form: FormData,
  body: string,
  write: (extra: { messageId: string; attachments: StoredAttachment[] }) => Promise<R>,
): Promise<R | { ok: false; code: UploadCode | "invalid" }> {
  const checked = await checkUploads(form);
  if (!checked.ok) return checked;
  if (!body && !checked.files.length) return no("invalid");
  const messageId = newId("tms");
  const attachments = await storeUploads(bucket, ticketId, messageId, checked.files);
  let res: R;
  try {
    res = await write({ messageId, attachments });
  } catch (e) {
    await dropUploads(bucket, attachments);
    throw e;
  }
  if (!res.ok) await dropUploads(bucket, attachments);
  return res;
}

export const readAttachments = (column: unknown): StoredAttachment[] => (typeof column === "string" ? (JSON.parse(column) as StoredAttachment[]) : []);

/** Authorised through the message row, so a key is never built from the request. Null hides whether the file exists. */
export async function fileAccess(db: CrmDb, who: Who, messageId: string, index: number): Promise<StoredAttachment | null> {
  const own = who.kind === "customer" ? sql` AND t.customer_id = ${who.customerId} AND m.internal = 0 AND m.author_type IN ('customer', 'staff')` : sql``;
  const [row] = await db.all<{ attachments: string | null }>(sql`SELECT m.attachments FROM ticket_messages m JOIN tickets t ON t.id = m.ticket_id
    WHERE m.id = ${messageId} AND m.organization_id = ${who.organizationId} AND t.organization_id = ${who.organizationId}${own}`);
  return readAttachments(row?.attachments)[index] ?? null;
}
