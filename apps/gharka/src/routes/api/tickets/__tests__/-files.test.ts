import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { freshId, insertCustomer, signIn } from "../../../../../test/helpers";
import { applyMigrations } from "../../../../../test/migrate";
import { getDb } from "../../../../db/client";
import { writeWithUploads } from "../../../../lib/tickets/attachments";
import { openTicket } from "../../../../lib/tickets/customer";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = new TextEncoder().encode("RIFF....WEBPVP8 ");
const emails: Record<string, string> = {};
let messageId: string;
// signIn polls with expect, so it cannot run in a hook; a second sign-in for the same email is refused.
const cookies: Record<string, string> = {};
const as = async (name: string) => (cookies[name] ||= await signIn(emails[name]!));

async function customer(name: string) {
  const email = `${name}-${freshId()}@gharka.test`;
  const userId = await insertCustomer(email);
  const customerId = `cus_${freshId()}`;
  await env.DB.prepare("insert into customers (id, organization_id, user_id, name, email, created_at, updated_at) values (?, 'org_site', ?, ?, ?, ?, ?)")
    .bind(customerId, userId, name, email, Date.now(), Date.now())
    .run();
  emails[name] = email;
  return { userId, customerId };
}

beforeAll(async () => {
  await applyMigrations();
  await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_site', 'Gharka', 'gharka', ?)").bind(Date.now()).run();
  const a = await customer("asha");
  await customer("bela");
  const form = new FormData();
  form.append("attachment", new File([PNG], "dal (1)'s*.png"));
  form.append("attachment_thumb", new File([WEBP], "t.webp"));
  const id = `tkt_${freshId()}`;
  const res = await writeWithUploads(env.FILES, id, form, "", (extra) => {
    messageId = extra.messageId;
    return openTicket(getDb(env), "org_site", a.customerId, a.userId, { subject: "Leak", category: "packaging", body: "" }, undefined, { id, ...extra });
  });
  if (!res.ok) throw new Error(res.code);
});

const get = (path: string, cookie = "") => SELF.fetch(`http://app.localhost/api/tickets/files/${path}`, { headers: { cookie } });

test("the owner gets the photo and its thumbnail with their own types, never shared-cached", async () => {
  const cookie = await as("asha");
  const res = await get(`${messageId}/0`, cookie);
  expect(res.status).toBe(200);
  expect(Object.fromEntries(res.headers)).toMatchObject({
    "content-type": "image/png",
    "x-content-type-options": "nosniff",
    "cache-control": "private, max-age=3600",
    "content-disposition": "inline; filename*=UTF-8''dal%20%281%29%27s%2A.png",
  });
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  const thumb = await get(`${messageId}/0?thumb=1`, cookie);
  expect(thumb.headers.get("content-type")).toBe("image/webp");
  expect(new Uint8Array(await thumb.arrayBuffer())).toEqual(WEBP);
});

test("signed out, another customer, a bad index and a missing object all answer 404", async () => {
  expect((await get(`${messageId}/0`)).status).toBe(404);
  expect((await get(`${messageId}/0`, await as("bela"))).status).toBe(404);
  const cookie = await as("asha");
  for (const n of ["1", "-1", "0x0", "0.0", "abc"]) expect((await get(`${messageId}/${n}`, cookie)).status).toBe(404);
  const listed = await env.FILES.list();
  await env.FILES.delete(listed.objects.map((o) => o.key));
  expect((await get(`${messageId}/0`, cookie)).status).toBe(404);
});
