import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { insertUser, signIn } from "./helpers";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

const HOST = "http://app.localhost";
const PNG: Uint8Array<ArrayBuffer> = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const upload = (bytes: BlobPart, fields: Record<string, string>, cookie?: string) => {
  const body = new FormData();
  body.set("file", new File([bytes], "pic.png", { type: "image/png" }));
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return SELF.fetch(`${HOST}/api/files/upload`, { method: "POST", body, headers: cookie ? { cookie } : {} });
};

test("only staff with the area's permission can upload", async () => {
  expect((await upload(PNG, { prefix: "dishes" })).status).toBe(401);
  await insertUser("files-member@example.com", "member");
  const member = await signIn("files-member@example.com");
  expect((await upload(PNG, { prefix: "dishes" }, member)).status).toBe(403);
});

test("an upload must be a real image in a known area", async () => {
  await insertUser("files-owner-a@example.com", "owner");
  const cookie = await signIn("files-owner-a@example.com");
  const notImage = await upload(new TextEncoder().encode("%PDF-1.4 not an image"), { prefix: "dishes" }, cookie);
  expect(notImage.status).toBe(400);
  expect((await upload(PNG, { prefix: "elsewhere" }, cookie)).status).toBe(400);
});

test("a public upload is served to anyone, a private one only to staff", async () => {
  await insertUser("files-owner-b@example.com", "owner");
  const cookie = await signIn("files-owner-b@example.com");

  const pub = (await (await upload(PNG, { prefix: "plans" }, cookie)).json()) as { url: string };
  expect(pub.url).toMatch(/^\/api\/files\/public\/plans\/[A-Za-z0-9_-]{21}\/pic\.png$/);
  const open = await SELF.fetch(`${HOST}${pub.url}`);
  expect(open.status).toBe(200);
  expect(open.headers.get("content-type")).toBe("image/png");
  expect(new Uint8Array(await open.arrayBuffer())).toEqual(PNG);

  const priv = (await (await upload(PNG, { prefix: "plans", visibility: "private" }, cookie)).json()) as { url: string };
  expect(priv.url).toMatch(/^\/api\/files\/plans\/[A-Za-z0-9_-]{21}\/pic\.png$/);
  expect((await SELF.fetch(`${HOST}${priv.url}`)).status).toBe(401);
  const staff = await SELF.fetch(`${HOST}${priv.url}`, { headers: { cookie } });
  expect(staff.status).toBe(200);
  expect(staff.headers.get("cache-control")).toBe("private, no-store");
});

test("keys outside the upload layout are not found", async () => {
  expect((await SELF.fetch(`${HOST}/api/files/public/dishes/..%2Fsecret.png`)).status).toBe(404);
  expect((await SELF.fetch(`${HOST}/api/files/public/dishes/short/pic.png`)).status).toBe(404);
});
