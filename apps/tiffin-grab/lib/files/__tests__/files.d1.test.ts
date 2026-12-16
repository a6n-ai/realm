import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryStorageProvider } from "@foundry/storage";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { isSecuredD1, mintAccessKeyD1, securedFilesD1, staticFilesD1, validateAccessKeyD1 } from "../files.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("files on D1", () => {
  it("stores an object with its directories, reads it back and deletes it", async () => {
    const mem = new MemoryStorageProvider();
    const files = securedFilesD1(h.db, mem);
    const d = await files.create("payments/pay_1/abc/orig-a.png", new Uint8Array([1, 2, 3]), { contentType: "image/png" });
    expect(d.filePath).toBe("payments/pay_1/abc/orig-a.png");
    expect(d.size).toBe(3);
    expect((await files.get(d.filePath)).body).toEqual(new Uint8Array([1, 2, 3]));
    const dirs = await h.db.select().from(s.fileSystem).where(eq(s.fileSystem.fileType, "directory"));
    expect(dirs.map((r) => r.path).sort()).toEqual(["payments", "payments/pay_1", "payments/pay_1/abc"]);
    await files.create("payments/pay_1/abc/thumb-a.png", new Uint8Array([9]));
    expect(await h.db.select().from(s.fileSystem).where(eq(s.fileSystem.path, "payments/pay_1"))).toHaveLength(1);
    await files.delete(d.filePath);
    expect(await files.head(d.filePath)).toBeNull();
  });

  it("keeps static files under public/ and tells a secured path from a static one", async () => {
    const mem = new MemoryStorageProvider();
    const pub = await staticFilesD1(h.db, mem).create("logo.png", new Uint8Array([1]));
    expect(pub.filePath).toBe("public/logo.png");
    await securedFilesD1(h.db, mem).create("proofs/p.png", new Uint8Array([1]));
    expect(await isSecuredD1(h.db, "proofs/p.png")).toBe(true);
    expect(await isSecuredD1(h.db, "public/logo.png")).toBe(false);
  });

  it("access keys: right path ok, wrong path refused, expiry and use limit enforced", async () => {
    const now = 1_000_000;
    const { accessKey } = await mintAccessKeyD1(h.db, "proofs/p.png", { ttlSeconds: 60, limit: 2 }, now);
    expect(await validateAccessKeyD1(h.db, accessKey, "other/p.png", now)).toEqual({ ok: false, reason: "path_mismatch" });
    expect(await validateAccessKeyD1(h.db, accessKey, "proofs/p.png", now)).toEqual({ ok: true });
    expect(await validateAccessKeyD1(h.db, accessKey, "proofs/p.png", now)).toEqual({ ok: true });
    expect(await validateAccessKeyD1(h.db, accessKey, "proofs/p.png", now)).toEqual({ ok: false, reason: "exhausted" });
    const late = await mintAccessKeyD1(h.db, "proofs/q.png", { ttlSeconds: 1 }, now);
    expect(await validateAccessKeyD1(h.db, late.accessKey, "proofs/q.png", now + 5000)).toEqual({ ok: false, reason: "expired" });
    expect(await validateAccessKeyD1(h.db, "nope", "x", now)).toEqual({ ok: false, reason: "not_found" });
  });
});
