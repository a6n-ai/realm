import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, like } from "drizzle-orm";

let signedIn: { id: string; role: string } | null = null;
vi.mock("@/lib/auth/session", () => ({ getSession: async () => (signedIn ? { user: signedIn } : null) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

// The storage put: the thing that must not run for a caller who may not reply.
const put = vi.hoisted(() => vi.fn(async (path: string) => ({ filePath: path, url: `/f/${path}` })));
vi.mock("@/lib/files", () => ({
  securedFilesService: () => ({ create: put }),
  filesService: () => ({ create: put }),
  filesSecuredAccess: { mint: async () => ({ accessKey: "k" }) },
}));

const { db } = await import("@/db/d1/client");
const schema = await import("@/db/d1/schema");
const { replyTicket } = await import("../actions");

const MARK = "reply-ticket-it";
let owner: { id: string; publicId: string }, other: { id: string; publicId: string };
let ticketPublicId: string;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const form = () => {
  const f = new FormData();
  f.set("body", "hello");
  f.append("attachment", new File([PNG], "a.png", { type: "image/png" }));
  f.append("attachment_thumb", new File([PNG], "t.png", { type: "image/png" }));
  return f;
};
const messages = async () => {
  const [t] = await db.select({ id: schema.tickets.id }).from(schema.tickets).where(eq(schema.tickets.publicId, ticketPublicId));
  return (await db.select().from(schema.ticketMessages).where(eq(schema.ticketMessages.ticketId, t!.id))).length;
};

async function cleanup() {
  const ids = (await db.select({ id: schema.users.id }).from(schema.users).where(like(schema.users.email, `${MARK}-%`))).map((r) => r.id);
  if (!ids.length) return;
  const tix = (await db.select({ id: schema.tickets.id }).from(schema.tickets).where(inArray(schema.tickets.raisedBy, ids))).map((r) => r.id);
  if (tix.length) await db.delete(schema.ticketMessages).where(inArray(schema.ticketMessages.ticketId, tix));
  await db.delete(schema.tickets).where(inArray(schema.tickets.raisedBy, ids));
  await db.delete(schema.users).where(inArray(schema.users.id, ids));
}

beforeEach(async () => {
  await cleanup();
  put.mockClear();
  const mk = async (n: string) =>
    (await db.insert(schema.users).values({ name: MARK, email: `${MARK}-${n}@example.test`, role: "user" }).returning({ id: schema.users.id, publicId: schema.users.publicId }))[0]!;
  owner = await mk("owner");
  other = await mk("other");
  const [t] = await db.insert(schema.tickets).values({ raisedBy: owner.id, subject: `${MARK} subject`, category: "general" }).returning({ id: schema.tickets.id, publicId: schema.tickets.publicId });
  ticketPublicId = t!.publicId;
  await db.insert(schema.ticketMessages).values({ ticketId: t!.id, authorId: owner.id, authorType: "customer", body: "first" });
});
afterEach(cleanup);

describe("customer replyTicket checks access before it stores anything", () => {
  it("signed out: refused, no file written", async () => {
    signedIn = null;
    await expect(replyTicket(ticketPublicId, form())).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
  });

  it("another family: refused, no file written", async () => {
    signedIn = { id: other.publicId, role: "user" };
    await expect(replyTicket(ticketPublicId, form())).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
  });

  it("the owner can reply and the files are stored", async () => {
    signedIn = { id: owner.publicId, role: "user" };
    await replyTicket(ticketPublicId, form());
    expect(put).toHaveBeenCalledTimes(2);
    expect(await messages()).toBe(2);
  });
});
