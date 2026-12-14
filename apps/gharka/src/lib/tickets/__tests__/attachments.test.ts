import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { actorOf, mealSizeStmts, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import type { Who } from "../../realtime/access";
import { checkUploads, fileAccess, MAX_FILE_BYTES, MAX_THUMB_BYTES, storeUploads, writeWithUploads } from "../attachments";
import { myTicket, openTicket, replyToMine, replyToMineWithFiles } from "../customer";
import { openTicketFormSchema, ticketFormSchema } from "../schemas";
import { createTicketService } from "../service";

const NOW = Date.parse("2026-12-08T06:00:00Z");
const owner = actorOf("usr_o", "Olive", "owner");
const db = () => getDb(env);
const tickets = () => createTicketService(db(), TEST_ORG, () => NOW);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const GIF = new TextEncoder().encode("GIF89a......");
const WEBP = new TextEncoder().encode("RIFF....WEBPVP8 ");
const PHP = new TextEncoder().encode("<?php echo 1; ?>");
const file = (bytes: Uint8Array, name = "lunch.png", type = "image/png") => new File([new Uint8Array(bytes)], name, { type });
const formWith = (n: number, original: Uint8Array = PNG, thumb: Uint8Array = WEBP, name?: string) => {
  const f = new FormData();
  for (let i = 0; i < n; i++) {
    f.append("attachment", file(original, name));
    f.append("attachment_thumb", file(thumb, "t.webp", "image/webp"));
  }
  return f;
};
const objects = async (id: string) => (await env.FILES.list({ prefix: `tickets/${id}/` })).objects;
const replyVars = async () =>
  (await db().all<{ payload: string }>(sql`SELECT payload FROM relay_outbox WHERE event = 'ticket_reply'`)).map((r) => JSON.parse(r.payload) as Record<string, string>);

const create = async () => {
  const res = await tickets().create({ customerId: "cus_a", subject: "Late lunch", category: "delivery", subcategory: "late_delivery", priority: "normal", body: "Lunch came at 3pm." }, owner);
  if (!res.ok) throw new Error(res.code);
  return res.id;
};
const send = (id: string, kind: "reply" | "note" | "customer", form: FormData, body = "") =>
  writeWithUploads(env.FILES, id, form, body, (extra) => tickets().addMessage({ id, kind, body }, owner, extra));

beforeAll(applyMigrations);
beforeEach(async () => {
  await env.DB.batch([
    ...mealSizeStmts(NOW),
    ...["relay_outbox", "ticket_messages", "tickets", "customer_addresses", "customers", "members", "users"].map((t) => env.DB.prepare(`delete from ${t}`)),
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', 1, ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into users (id, name, email, status, password_set, created_at, updated_at) values ('usr_a', 'Asha', 'asha@x.io', 'active', 1, ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_o', ?, 'usr_o', 'owner', ?)").bind(TEST_ORG, NOW),
    env.DB.prepare("insert into customers (id, created_at, updated_at, organization_id, name, email) values ('cus_a', ?, ?, ?, 'Asha', 'asha@x.io')").bind(NOW, NOW, TEST_ORG),
  ]);
});

test("five files are refused before anything is stored", async () => {
  expect(await checkUploads(formWith(5))).toEqual({ ok: false, code: "too_many_files" });
  expect(await checkUploads(formWith(4))).toMatchObject({ ok: true });
});

test("a 5 MB + 1 byte original or thumb is too_big", async () => {
  const sized = (n: number) => {
    const b = new Uint8Array(n);
    b.set(PNG);
    return b;
  };
  expect(await checkUploads(formWith(1, sized(MAX_FILE_BYTES + 1)))).toEqual({ ok: false, code: "too_big" });
  expect(await checkUploads(formWith(1, PNG, sized(MAX_FILE_BYTES + 1)))).toEqual({ ok: false, code: "too_big" });
  expect(await checkUploads(formWith(1, sized(MAX_FILE_BYTES)))).toMatchObject({ ok: true });
});

test("a PNG-named file with PHP bytes is bad_type, and so is a bad, missing, extra or non-file thumb", async () => {
  const bad = { ok: false, code: "bad_type" };
  expect(await checkUploads(formWith(1, PHP))).toEqual(bad);
  expect(await checkUploads(formWith(1, PNG, PHP))).toEqual(bad);
  const missing = new FormData();
  missing.append("attachment", file(PNG));
  expect(await checkUploads(missing)).toEqual(bad);
  const extra = formWith(1);
  extra.append("attachment_thumb", file(WEBP));
  expect(await checkUploads(extra)).toEqual(bad);
  const text = new FormData();
  text.append("attachment", "lunch.png");
  text.append("attachment_thumb", file(WEBP));
  expect(await checkUploads(text)).toEqual(bad);
});

test("GIF is accepted, whatever the browser called it", async () => {
  expect(await checkUploads(formWith(1, GIF))).toMatchObject({ ok: true, files: [{ type: "image/gif", name: "lunch.gif" }] });
});

test("a client file name keeps no path, control or direction characters and takes the extension of its bytes", async () => {
  const name = async (raw: string) => {
    const res = await checkUploads(formWith(1, PNG, WEBP, raw));
    return res.ok ? res.files[0]!.name : res.code;
  };
  expect(await name("../../etc/pass‮wd\n.exe")).toBe("....etcpasswd.png");
  expect(await name(".png")).toBe("image-1.png");
  expect(await name(`${"a".repeat(300)}.png`)).toBe(`${"a".repeat(100)}.png`);
});

test("originals and thumbs are stored under the message, each with its own sniffed type", async () => {
  const res = await checkUploads(formWith(2));
  if (!res.ok) throw new Error(res.code);
  const stored = await storeUploads(env.FILES, "tkt_store", "tms_1", res.files);
  expect(stored[1]).toEqual({ key: "tickets/tkt_store/tms_1/1", thumbKey: "tickets/tkt_store/tms_1/1.thumb", name: "lunch.png", type: "image/png", size: PNG.length });
  expect((await env.FILES.head(stored[0]!.key))?.httpMetadata?.contentType).toBe("image/png");
  expect((await env.FILES.head(stored[0]!.thumbKey))?.httpMetadata?.contentType).toBe("image/webp");
  expect(await objects("tkt_store")).toHaveLength(4);
});

test("reply on a ticket closed meanwhile leaves no objects behind, and neither does a failed write", async () => {
  const id = await create();
  await tickets().update({ id, status: "resolved" }, owner);
  expect(await send(id, "reply", formWith(2))).toEqual({ ok: false, code: "ticket_closed" });
  expect(await objects(id)).toHaveLength(0);
  await expect(writeWithUploads(env.FILES, id, formWith(1), "", () => Promise.reject(new Error("D1 down")))).rejects.toThrow("D1 down");
  expect(await objects(id)).toHaveLength(0);
});

test("a refused upload or an empty message never reaches the write", async () => {
  const id = await create();
  expect(await send(id, "reply", formWith(1, PHP), "Hello")).toEqual({ ok: false, code: "bad_type" });
  expect(await send(id, "reply", new FormData())).toEqual({ ok: false, code: "invalid" });
  expect((await tickets().get(id, owner.permissions))!.messages).toHaveLength(1);
  expect(await objects(id)).toHaveLength(0);
});

test("attachment-only staff reply emails 'Sent an attachment' and staff see the file", async () => {
  const id = await create();
  const res = await send(id, "reply", formWith(1));
  if (!res.ok) throw new Error(res.code);
  expect(await replyVars()).toMatchObject([{ reply: "Sent an attachment" }]);
  const [first, reply] = (await tickets().get(id, owner.permissions))!.messages;
  expect(first!.attachments).toEqual([]);
  expect(reply).toMatchObject({ body: "", attachments: [{ key: `tickets/${id}/${res.id}/0`, name: "lunch.png", type: "image/png" }] });
  expect(await objects(id)).toHaveLength(2);
});

test("customer view never returns an internal note's attachments", async () => {
  const id = await create();
  const note = await send(id, "note", formWith(1), "Photo from the driver");
  const reply = await send(id, "reply", formWith(1), "Here it is");
  if (!note.ok || !reply.ok) throw new Error("not written");
  const seen = (await myTicket(db(), TEST_ORG, "cus_a", id))!.messages;
  expect(seen.map((m) => m.id)).not.toContain(note.id);
  expect(seen.find((m) => m.id === reply.id)?.attachments).toHaveLength(1);
  expect(JSON.stringify(seen)).not.toContain(note.id);
});

test("a customer sends photos when opening a request and when replying", async () => {
  const id = "tkt_open";
  const res = await writeWithUploads(env.FILES, id, formWith(1), "", (extra) =>
    openTicket(db(), TEST_ORG, "cus_a", "usr_a", { subject: "Leak", category: "packaging", body: "" }, () => NOW, { id, ...extra }),
  );
  expect(res).toEqual({ ok: true, id });
  const answered = await writeWithUploads(env.FILES, id, formWith(2), "", (extra) =>
    replyToMine(db(), TEST_ORG, "cus_a", { id: "usr_a", name: "Asha" }, { id, body: "" }, () => NOW, extra),
  );
  expect(answered).toMatchObject({ ok: true });
  expect((await myTicket(db(), TEST_ORG, "cus_a", id))!.messages.map((m) => m.attachments.length)).toEqual([1, 2]);
  expect(await objects(id)).toHaveLength(6);
});

test("the posted form: line breaks come back as LF, photos may stand in for text, and a ticket id cannot leave its folder", () => {
  const form = (entries: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(entries)) f.set(k, v);
    return f;
  };
  expect(ticketFormSchema.parse(form({ id: "tkt_1", kind: "note", body: " a\r\nb " }))).toEqual({ id: "tkt_1", kind: "note", body: "a\nb" });
  expect(ticketFormSchema.parse(form({}))).toEqual({ body: "" });
  expect(ticketFormSchema.safeParse(form({ id: "../x" })).success).toBe(false);
  expect(ticketFormSchema.safeParse(form({ body: "a".repeat(4001) })).success).toBe(false);
  expect(ticketFormSchema.safeParse({ id: "tkt_1", body: "hi" }).success).toBe(false);
  expect(openTicketFormSchema.parse(form({ subject: "Leak", category: "packaging", subcategory: "", orderId: "" }))).toEqual({ subject: "Leak", category: "packaging", body: "" });
  expect(openTicketFormSchema.safeParse(form({ subject: "Leak", category: "packaging", subcategory: "pause" })).success).toBe(false);
});

// Counts writes: a put followed by the cleanup delete would leave the bucket empty too.
const counting = () => {
  const puts: string[] = [];
  const bucket = {
    put: (...args: Parameters<R2Bucket["put"]>) => {
      puts.push(args[0]);
      return env.FILES.put(...args);
    },
    delete: (keys: string | string[]) => env.FILES.delete(keys),
  } as unknown as R2Bucket;
  return { bucket, puts };
};
const asCustomer = (bucket: R2Bucket, customerId: string, id: string) =>
  replyToMineWithFiles(bucket, db(), TEST_ORG, customerId, { id: "usr_a", name: "Asha" }, { id, body: "" }, formWith(1), () => NOW);
const asStaff = (bucket: R2Bucket, org: string, id: string, kind: "reply" | "note" = "reply") =>
  createTicketService(db(), org, () => NOW).addMessageWithFiles(bucket, { id, kind, body: "" }, owner, formWith(1));

test("a stranger's reply with a file stores nothing", async () => {
  const id = await create();
  const { bucket, puts } = counting();
  expect(await asCustomer(bucket, "cus_stranger", id)).toEqual({ ok: false, code: "not_found" });
  expect(puts).toEqual([]);
  expect(await asCustomer(bucket, "cus_a", id)).toMatchObject({ ok: true });
  expect(puts).toHaveLength(2);
});

test("staff of another organization store nothing", async () => {
  const id = await create();
  const { bucket, puts } = counting();
  expect(await asStaff(bucket, "org_other", id)).toEqual({ ok: false, code: "not_found" });
  expect(puts).toEqual([]);
  expect(await asStaff(bucket, TEST_ORG, id)).toMatchObject({ ok: true });
  expect(puts).toHaveLength(2);
});

test("a reply on a resolved ticket stores nothing, a staff note still does", async () => {
  const id = await create();
  await tickets().update({ id, status: "resolved" }, owner);
  const { bucket, puts } = counting();
  expect(await asCustomer(bucket, "cus_a", id)).toEqual({ ok: false, code: "ticket_closed" });
  expect(await asStaff(bucket, TEST_ORG, id)).toEqual({ ok: false, code: "ticket_closed" });
  expect(puts).toEqual([]);
  expect(await asStaff(bucket, TEST_ORG, id, "note")).toMatchObject({ ok: true });
});

test("a thumbnail over 512 KB is too_big", async () => {
  const thumb = (n: number) => {
    const b = new Uint8Array(n);
    b.set(WEBP);
    return b;
  };
  expect(MAX_THUMB_BYTES).toBe(512 * 1024);
  expect(await checkUploads(formWith(1, PNG, thumb(MAX_THUMB_BYTES + 1)))).toEqual({ ok: false, code: "too_big" });
  expect(await checkUploads(formWith(1, PNG, thumb(MAX_THUMB_BYTES)))).toMatchObject({ ok: true });
});

test("a file is read only through a message row the caller may see", async () => {
  const id = await create();
  const note = await send(id, "note", formWith(1), "Photo from the driver");
  const reply = await send(id, "reply", formWith(2), "Here it is");
  if (!note.ok || !reply.ok) throw new Error("not written");
  const asha: Who = { kind: "customer", userId: "usr_a", organizationId: TEST_ORG, customerId: "cus_a" };
  const staff: Who = { kind: "staff", userId: "usr_o", organizationId: TEST_ORG };
  const at = (who: Who, messageId: string, n = 0) => fileAccess(db(), who, messageId, n);

  expect(await at({ ...asha, customerId: "cus_b" }, reply.id)).toBeNull();
  expect(await at({ ...asha, organizationId: "org_other" }, reply.id)).toBeNull();
  expect(await at({ ...staff, organizationId: "org_other" }, reply.id)).toBeNull();
  expect(await at(asha, note.id)).toBeNull();
  expect(await at(asha, "tms_missing")).toBeNull();
  for (const n of [-1, 2, 0.5, Number.NaN]) expect(await at(staff, reply.id, n)).toBeNull();
  expect(await at(asha, reply.id, 1)).toMatchObject({ key: `tickets/${id}/${reply.id}/1` });
  expect(await at(staff, note.id)).toMatchObject({ key: `tickets/${id}/${note.id}/0` });
  await db().run(sql`UPDATE ticket_messages SET author_type = 'system' WHERE id = ${reply.id}`);
  expect(await at(asha, reply.id)).toBeNull();
});
