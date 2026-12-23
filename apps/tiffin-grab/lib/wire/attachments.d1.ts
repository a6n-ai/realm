// Ticket and payment attachments as the app calls them (D1 twin of lib/support/ticket-attachments.ts): uploads go to the secured store, and
// every link is an access key minted here. A viewer gets links only for files under the entity folders the caller already access-checked.
import { AuthError, ValidationError } from "@foundry/commons";
import { db } from "@/db/d1/client";
import type { Attachment } from "@/db/d1/schema/tickets";
import { can, requirePermission } from "@/lib/auth/guards.d1";
import { mintAccessKeyD1, securedFilesD1, storeImageUploadD1 } from "@/lib/files/files.d1";
import { validatedImageUpload } from "@/lib/files/validate-image";

const MAX_FILES = 4;
const HREF_TTL_SECONDS = 3600;
const files = (entries: FormDataEntryValue[]): File[] => entries.filter((e): e is File => e instanceof File && e.size > 0);

/** Each reply image as a secured original and thumbnail, paired by index. The caller checks ticket access first. */
export async function uploadAttachments(ticketId: string, origEntries: FormDataEntryValue[], thumbEntries: FormDataEntryValue[]): Promise<Attachment[]> {
  const origs = files(origEntries);
  const thumbs = files(thumbEntries);
  if (origs.length === 0) return [];
  if (origs.length > MAX_FILES) throw new ValidationError(`Attach up to ${MAX_FILES} images`);
  if (thumbs.length !== origs.length) throw new ValidationError("Attachment thumbnails missing");
  // Check every file before storing any, so one bad photo leaves no orphans.
  const checked = [];
  for (let i = 0; i < origs.length; i++) checked.push(await validatedImageUpload(origs[i]!, thumbs[i]!, "Each image must be 5 MB or smaller"));
  const store = securedFilesD1(db);
  const out: Attachment[] = [];
  for (const c of checked) out.push(await storeImageUploadD1(store, `tickets/${ticketId}`, c));
  return out;
}

type Stored = { path: string; thumbPath?: string; thumbUrl?: string; name: string };
export type AttachmentView = { name: string; href: string; thumbUrl: string | null };
type Linker = (path: string) => string;

/** Shown where the shared chat UI needs an image src but the row has no thumbnail. */
export const NO_THUMB = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80'%3E%3Crect width='80' height='80' fill='%23ccc'/%3E%3C/svg%3E";

// An entity folder is exactly `tickets/<id>` or `payments/<id>`, never a bare prefix; an attachment folder adds the upload's nanoid.
const ENTITY_FOLDER = /^(tickets|payments)\/[^/]+$/;
const ATTACHMENT_FOLDER = /^(tickets|payments)\/[^/]+\/[^/]+$/;
const dirname = (p: string): string => p.slice(0, p.lastIndexOf("/"));

async function canBulkAccess(): Promise<boolean> {
  try {
    return await can({ files: ["bulkAccess"] });
  } catch (e) {
    if (e instanceof AuthError) return false;
    throw e;
  }
}

/** A folder token opens every file of the entity, so only roles holding files.bulkAccess get one. Its limit scales with the files shown. */
export async function mintFolderAccess(folder: string, fileCount: number): Promise<Linker> {
  await requirePermission({ files: ["bulkAccess"] });
  if (!ENTITY_FOLDER.test(folder)) throw new Error(`Not an entity folder: ${folder}`);
  const { accessKey } = await mintAccessKeyD1(db, folder, { ttlSeconds: HREF_TTL_SECONDS, limit: 2 * fileCount + 10 });
  return (path) => `/api/files/${path}?ak=${accessKey}`;
}

/**
 * Links for the attachments one viewer sees of ONE entity. `folders` are the entity folders the caller access-checked (an add-on payment
 * proof may live under its order id); a file outside them gets no link.
 */
export async function attachmentLinks(folders: string | string[], list: Stored[]): Promise<(a: Stored) => AttachmentView | null> {
  const allowed = [folders].flat();
  const links = new Map<string, Linker>();
  const folderOf = (f: Stored): string | undefined => allowed.find((d) => f.path.startsWith(`${d}/`));
  const ok = list.filter((f) => {
    const good = folderOf(f) !== undefined && ATTACHMENT_FOLDER.test(dirname(f.path));
    if (!good) console.error("attachmentLinks: refusing to link", f.path);
    return good;
  });
  if (ok.length) {
    if (await canBulkAccess()) {
      for (const d of new Set(ok.map(folderOf) as string[])) {
        const mine = ok.filter((f) => folderOf(f) === d);
        const link = await mintFolderAccess(d, mine.length);
        for (const f of mine) links.set(f.path, link);
      }
    } else {
      await Promise.all(ok.map(async (f) => {
        const { accessKey } = await mintAccessKeyD1(db, dirname(f.path), { ttlSeconds: HREF_TTL_SECONDS, limit: 40 });
        links.set(f.path, (path) => `/api/files/${path}?ak=${accessKey}`);
      }));
    }
  }
  return (a) => {
    const link = links.get(a.path);
    if (!link) return null;
    const thumbUrl = a.thumbPath && dirname(a.thumbPath) === dirname(a.path) ? link(a.thumbPath) : (a.thumbUrl ?? null);
    return { name: a.name, href: link(a.path), thumbUrl };
  };
}
export async function proofView(proof: Stored | null, folders: string | string[]): Promise<AttachmentView | null> {
  if (!proof) return null;
  return (await attachmentLinks(folders, [proof]))(proof);
}
/** One ticket's messages (`ticketFolder` = `tickets/<id>`): attachments linked off a single mint (bulk) or per attachment. Unlinkable ones are dropped. */
export async function withAttachmentViews<M extends { attachments: Stored[] | null }>(
  messages: M[],
  ticketFolder: string,
): Promise<(Omit<M, "attachments"> & { attachments: { name: string; href: string; thumbUrl: string }[] | null })[]> {
  const view = await attachmentLinks(ticketFolder, messages.flatMap((m) => m.attachments ?? []));
  return messages.map((m) => ({
    ...m,
    attachments: m.attachments ? m.attachments.flatMap((a) => {
      const v = view(a);
      return v ? [{ ...v, thumbUrl: v.thumbUrl ?? NO_THUMB }] : [];
    }) : null,
  }));
}
