import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, ensureTestOrg, insertOrg, memberStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { enquiryInput, stageSchema } from "../schemas";
import { createEnquiryService } from "../service";

const staff = actorOf("usr_s", "Sana", "member");
const svc = (org = TEST_ORG) => createEnquiryService(getDb(env), org);
const form = { name: "Asha", contact: "+91 98765 43210", occasion: "Wedding hampers for 40 guests" };

beforeAll(applyMigrations);

beforeEach(async () => {
  await ensureTestOrg();
  await env.DB.batch([
    env.DB.prepare("delete from enquiry_activity"),
    env.DB.prepare("delete from enquiries"),
    env.DB.prepare("delete from lead_sources"),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_s', 'Sana', 's@x.io', 'active', 1, 1)"),
    env.DB.prepare("insert or ignore into users (id, name, email, status, created_at, updated_at) values ('usr_gone', 'Gone', 'g@x.io', 'removed', 1, 1)"),
    memberStmt("usr_s"),
    memberStmt("usr_gone"),
  ]);
});

test("the public form lands as a new website enquiry with no author", async () => {
  const { id } = await svc().submit(form);
  const row = await svc().get(id);
  expect(row).toMatchObject({ name: "Asha", stage: "new", source: "website", ownerId: null });
  expect(row?.activity.map((a) => a.type)).toEqual(["created"]);
  const raw = await env.DB.prepare("select created_by from enquiries where id = ?").bind(id).first<{ created_by: string | null }>();
  expect(raw?.created_by).toBeNull();
});

test("the form rejects blanks, oversize text and a filled honeypot", () => {
  expect(enquiryInput.safeParse(form).success).toBe(true);
  expect(enquiryInput.safeParse({ ...form, name: "  " }).success).toBe(false);
  expect(enquiryInput.safeParse({ ...form, occasion: "x".repeat(2001) }).success).toBe(false);
  expect(enquiryInput.safeParse({ ...form, website: "http://spam" }).success).toBe(false);
});

test("staff log, work and close an enquiry", async () => {
  const made = await svc().create({ ...form, source: "instagram" }, staff);
  if (!made.ok) throw new Error("create failed");
  expect(await svc().addNote({ id: made.id, type: "call", note: "Called, wants samples" }, staff)).toEqual({ ok: true, id: made.id });
  // Reaching out moves it along.
  expect((await svc().get(made.id))?.stage).toBe("contacted");
  expect(await svc().setStage({ id: made.id, stage: "quoted", followUpOn: "2026-12-30" }, staff)).toEqual({ ok: true, id: made.id });
  const quoted = await svc().get(made.id);
  expect(quoted?.stage).toBe("quoted");
  expect(quoted?.nextFollowUpAt).toBe(Date.parse("2026-12-30T04:30:00Z"));
  // Losing needs a reason, and closing clears the follow-up.
  expect(await svc().setStage({ id: made.id, stage: "lost" }, staff)).toEqual({ ok: false, code: "invalid" });
  await svc().setStage({ id: made.id, stage: "lost", lostReason: "price" }, staff);
  expect((await svc().get(made.id))?.nextFollowUpAt).toBeNull();
  expect((await svc().get(made.id))?.activity.map((a) => a.type)).toEqual(["stage", "stage", "call", "created"]);
});

test("a source that is switched off is refused", async () => {
  expect(await svc().create({ ...form, source: "nope" }, staff)).toEqual({ ok: false, code: "invalid" });
});

test("tabs, counts and search follow the stage and the text", async () => {
  const a = await svc().submit(form);
  const b = await svc().submit({ ...form, name: "Bina", contact: "bina@x.io" });
  await svc().setStage({ id: b.id, stage: "won" }, staff);
  expect((await svc().list({ tab: "open", page: 1 })).rows.map((r) => r.id)).toEqual([a.id]);
  expect((await svc().list({ tab: "won", page: 1 })).rows.map((r) => r.id)).toEqual([b.id]);
  expect(await svc().counts()).toEqual({ open: 1, due: 0, won: 1, lost: 0, all: 2 });
  expect((await svc().list({ tab: "all", q: "bina", page: 1 })).rows.map((r) => r.id)).toEqual([b.id]);
  // A percent sign in the search is a character, not a wildcard.
  expect((await svc().list({ tab: "all", q: "%", page: 1 })).rows).toEqual([]);
  await svc().setStage({ id: a.id, stage: "contacted", followUpOn: "2020-01-01" }, staff);
  expect((await svc().list({ tab: "due", page: 1 })).rows.map((r) => r.id)).toEqual([a.id]);
});

test("only an active member of the organisation can own an enquiry", async () => {
  const { id } = await svc().submit(form);
  expect(await svc().assign({ id, ownerId: "usr_s" }, staff)).toEqual({ ok: true, id });
  expect((await svc().get(id))?.ownerName).toBe("Sana");
  expect(await svc().assign({ id, ownerId: "usr_gone" }, staff)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().assign({ id, ownerId: "usr_nobody" }, staff)).toEqual({ ok: false, code: "invalid" });
  expect(await svc().assign({ id, ownerId: null }, staff)).toEqual({ ok: true, id });
  expect((await svc().get(id))?.ownerId).toBeNull();
});

test("another organisation cannot see or change an enquiry", async () => {
  const { id } = await svc().submit(form);
  const other = await insertOrg();
  expect(await svc(other).get(id)).toBeNull();
  expect(await svc(other).setStage({ id, stage: "won" }, staff)).toEqual({ ok: false, code: "not_found" });
  expect(await svc(other).addNote({ id, type: "note", note: "x" }, staff)).toEqual({ ok: false, code: "not_found" });
  expect((await svc(other).list({ tab: "all", page: 1 })).rows).toEqual([]);
});

test("stage input rejects a stage that does not exist", () => {
  expect(stageSchema.safeParse({ id: "e", stage: "converted" }).success).toBe(false);
});
