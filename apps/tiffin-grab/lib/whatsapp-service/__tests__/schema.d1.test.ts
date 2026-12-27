import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const user = async () => (await seedOrder(h.db, "active")).order.userId!;
const unique = (column: string) => expect.objectContaining({ message: expect.stringContaining(`UNIQUE constraint failed: ${column}`) });

describe("WhatsApp tables", () => {
  it("links one WhatsApp user to one customer, both ways", async () => {
    const [first, second] = [await user(), await user()];
    await h.db.insert(s.whatsappLinks).values({ waUserId: "wa-1", userId: first });
    await expect(h.db.insert(s.whatsappLinks).values({ waUserId: "wa-1", userId: second })).rejects.toHaveProperty("cause", unique("whatsapp_links.wa_user_id"));
    await expect(h.db.insert(s.whatsappLinks).values({ waUserId: "wa-2", userId: first })).rejects.toHaveProperty("cause", unique("whatsapp_links.user_id"));
  });

  it("takes an incoming message once", async () => {
    const message = { messageId: "wamid-1", waUserId: "wa-1", kind: "text", status: "received" as const, receivedAt: 1 };
    await h.db.insert(s.whatsappMessages).values(message);
    await expect(h.db.insert(s.whatsappMessages).values(message)).rejects.toHaveProperty("cause", unique("whatsapp_messages.message_id"));
  });
});
