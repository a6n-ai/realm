// File storage on D1: bytes in the storage provider (R2 binding in production), one row per object and directory in files_file_system.
// The same behaviour as @foundry/storage's FileSystemService, which only speaks Postgres. Nothing here reads the db at load.
import { createStorageFromEnv } from "@foundry/storage/from-env";
import { normalizePath, parseName, type FileDetail } from "@foundry/storage/model";
import type { StorageProvider } from "@foundry/storage";
import { and, eq, isNull, sql } from "drizzle-orm";
import { customAlphabet, nanoid } from "nanoid";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { cfEnv } from "@/lib/runtime/cf-env";
import { filesPublicBaseUrl, isProduction } from "@/lib/runtime/env";
import { sanitizeFilename } from "@/lib/files/upload";
import type { ValidatedImage } from "@/lib/files/validate-image";

type ResourceType = "static" | "secured";

// shortcut: makeStorage never touches the db, so the db option is a placeholder, not a connection. Replace when @foundry/storage splits its provider factory.
const storageEnv = createStorageFromEnv({
  db: null as never,
  filesPublicBaseUrl,
  isProduction,
  signedBaseUrl: "https://files.tiffingrab.ca",
  getR2Binding: () => cfEnv().FILES,
});
export const makeStorage = (): StorageProvider => storageEnv.makeStorage();

const trimSlashes = (v: string) => v.replace(/^\/+|\/+$/g, "");
const toKey = (path: string) => trimSlashes(normalizePath(path) ?? "");

export class FilesD1 {
  constructor(
    private readonly db: Db,
    private readonly storage: StorageProvider,
    private readonly opts: { resourceType: ResourceType; keyPrefix?: string; ttlSeconds?: number; publicBaseUrl?: string } = { resourceType: "secured" },
  ) {}

  async create(path: string, body: Uint8Array | string, o?: { contentType?: string }): Promise<FileDetail> {
    const base = toKey(path);
    const key = this.opts.keyPrefix ? `${this.opts.keyPrefix}/${base}` : base;
    const segments = key.split("/");
    const name = segments.pop()!;
    const parentId = await this.ensureDirectory(segments);
    const size = typeof body === "string" ? new TextEncoder().encode(body).byteLength : body.byteLength;
    await this.storage.put(key, body, o);
    const [row] = await this.db.insert(s.fileSystem).values({ resourceType: this.opts.resourceType, name, fileType: "file", size, parentId, path: key } as never).returning();
    return this.detail(row as never, await this.urlFor(key));
  }

  async head(path: string): Promise<FileDetail | null> {
    const key = toKey(path);
    const row = await this.rowByPath(key);
    return row ? this.detail(row, row.fileType === "file" ? await this.urlFor(key) : undefined) : null;
  }

  get(path: string) {
    return this.storage.get(toKey(path));
  }

  /** Removes one object and its row. A directory's children go with it by the foreign key; their bytes stay in storage. */
  async delete(path: string): Promise<void> {
    const key = toKey(path);
    const row = await this.rowByPath(key);
    await this.storage.delete(key);
    if (row) await this.db.delete(s.fileSystem).where(eq(s.fileSystem.id, row.id));
  }

  private async ensureDirectory(segments: string[]): Promise<string | null> {
    let parentId: string | null = null;
    let acc = "";
    for (const seg of segments) {
      acc = acc === "" ? seg : `${acc}/${seg}`;
      const existing = await this.rowByPath(acc);
      if (existing) {
        parentId = existing.id;
        continue;
      }
      const made: { id: string }[] = await this.db.insert(s.fileSystem).values({ resourceType: this.opts.resourceType, name: seg, fileType: "directory", size: null, parentId, path: acc } as never).returning();
      parentId = made[0]!.id;
    }
    return parentId;
  }

  private async rowByPath(key: string) {
    const [row] = await this.db.select().from(s.fileSystem).where(and(eq(s.fileSystem.resourceType, this.opts.resourceType), eq(s.fileSystem.path, key))).limit(1);
    return row ?? null;
  }

  private async urlFor(key: string): Promise<string | undefined> {
    if (this.opts.resourceType === "secured") return this.storage.presignGet(key, this.opts.ttlSeconds ?? 3600);
    return this.opts.publicBaseUrl ? `${this.opts.publicBaseUrl}/${key}` : undefined;
  }

  private detail(row: { id: string; name: string; fileType: string; size: number | null; path: string; createdAt: number; updatedAt: number }, url?: string): FileDetail {
    const { fileName, type } = parseName(row.name);
    return { id: row.id, name: row.name, fileName, type, isDirectory: row.fileType === "directory", size: row.size ?? 0, filePath: row.path, url, createdDate: row.createdAt, lastModifiedTime: row.updatedAt } as FileDetail;
  }
}

export const securedFilesD1 = (db: Db, storage: StorageProvider = makeStorage()) => new FilesD1(db, storage, { resourceType: "secured", ttlSeconds: 3600 });
export const staticFilesD1 = (db: Db, storage: StorageProvider = makeStorage()) => new FilesD1(db, storage, { resourceType: "static", keyPrefix: "public", publicBaseUrl: filesPublicBaseUrl() });

/** A path is not unique, so look for a secured row specifically: a colliding static row must never bypass the token gate. */
export async function isSecuredD1(db: Db, path: string): Promise<boolean> {
  const [row] = await db.select({ id: s.fileSystem.id }).from(s.fileSystem).where(and(eq(s.fileSystem.path, path), eq(s.fileSystem.resourceType, "secured"))).limit(1);
  return Boolean(row);
}

const newKey = customAlphabet("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", 15);
export type ValidateResult = { ok: true } | { ok: false; reason: "not_found" | "expired" | "exhausted" | "path_mismatch" };

export async function mintAccessKeyD1(db: Db, path: string, o: { ttlSeconds: number; limit?: number }, now = Date.now()): Promise<{ accessKey: string }> {
  const accessKey = newKey();
  await db.insert(s.filesSecuredAccessKey).values({ path, accessKey, accessTill: now + o.ttlSeconds * 1000, accessLimit: o.limit ?? null } as never);
  return { accessKey };
}

/** The count is bumped by one conditional update, so two readers racing for the last use cannot both win. */
export async function validateAccessKeyD1(db: Db, accessKey: string, path: string, now = Date.now()): Promise<ValidateResult> {
  const [row] = await db.select().from(s.filesSecuredAccessKey).where(eq(s.filesSecuredAccessKey.accessKey, accessKey)).limit(1);
  if (!row) return { ok: false, reason: "not_found" };
  if (row.path !== path && !path.startsWith(`${row.path}/`)) return { ok: false, reason: "path_mismatch" };
  if (now > row.accessTill) return { ok: false, reason: "expired" };
  const bumped = await db.update(s.filesSecuredAccessKey).set({ accessedCount: sql`${s.filesSecuredAccessKey.accessedCount} + 1` })
    .where(and(eq(s.filesSecuredAccessKey.accessKey, accessKey), sql`(${s.filesSecuredAccessKey.accessLimit} IS NULL OR ${s.filesSecuredAccessKey.accessedCount} < ${s.filesSecuredAccessKey.accessLimit})`))
    .returning({ id: s.filesSecuredAccessKey.id });
  return bumped.length ? { ok: true } : { ok: false, reason: "exhausted" };
}

/** An original and its protected thumbnail under one random folder. Returns the stored paths. */
export async function storeImageUploadD1(files: FilesD1, folder: string, c: ValidatedImage): Promise<{ path: string; thumbPath: string; name: string }> {
  const base = `${folder}/${nanoid()}`;
  const orig = await files.create(`${base}/orig-${sanitizeFilename(c.name)}`, c.origBytes, { contentType: c.origType });
  const thumb = await files.create(`${base}/thumb-${sanitizeFilename(c.thumbName)}`, c.thumbBytes, { contentType: c.thumbType });
  return { path: orig.filePath, thumbPath: thumb.filePath, name: c.name };
}
