import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { closeMenu, isOpen, onTeamReply, openMenu, personIds } from "../session.d1";

const MIN = 60_000;
const ID = "CA.111";
const PHONE = "16475550142";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });
beforeEach(async () => { for (const t of [s.whatsappSessions, s.whatsappMessages, s.runtimeLeases]) await h.db.delete(t); });

describe("the open menu", () => {
  it("closes after 30 quiet minutes, and each message extends it", async () => {
    const t0 = Date.now();
    expect(await isOpen(h.db, ID, t0)).toBe(false);
    await openMenu(h.db, ID, t0);
    expect(await isOpen(h.db, ID, t0 + 29 * MIN)).toBe(true);
    expect(await isOpen(h.db, ID, t0 + 31 * MIN)).toBe(false);
    await openMenu(h.db, ID, t0 + 29 * MIN);
    expect(await isOpen(h.db, ID, t0 + 58 * MIN)).toBe(true);
    expect(await isOpen(h.db, "CA.222", t0)).toBe(false);
  });

  it("can be closed and opened again", async () => {
    await openMenu(h.db, ID);
    await closeMenu(h.db, ID);
    expect(await isOpen(h.db, ID)).toBe(false);
    await openMenu(h.db, ID);
    expect(await isOpen(h.db, ID)).toBe(true);
  });

  it("a team reply reaches the same person by either identifier", async () => {
    const both = { waUserId: ID, phone: PHONE };
    const idOnly = { waUserId: ID, phone: null };
    const phoneOnly = { waUserId: PHONE, phone: PHONE };
    for (const [customer, reply] of [[both, both], [both, idOnly], [both, phoneOnly], [phoneOnly, both], [idOnly, both]] as const) {
      await openMenu(h.db, personIds(customer));
      await onTeamReply(h.db, { ...reply, messageId: "wamid.team" });
      expect(await isOpen(h.db, personIds(customer)), JSON.stringify([customer, reply])).toBe(false);
    }
  });

  it("stays open when a second identifier turns up mid-menu", async () => {
    await openMenu(h.db, ID);
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
    // Also when that identifier's menu was closed some other day.
    await openMenu(h.db, PHONE, Date.now() - 120 * MIN);
    await closeMenu(h.db, PHONE, Date.now() - 119 * MIN);
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
  });

  it("a team reply to someone without an open menu leaves no trace", async () => {
    await onTeamReply(h.db, { waUserId: ID, phone: PHONE, messageId: "wamid.team" });
    for (const t of [s.whatsappSessions, s.whatsappMessages, s.runtimeLeases]) expect(await h.db.select().from(t)).toEqual([]);
  });

  it("our own reply echoed back does not close it", async () => {
    await openMenu(h.db, ID);
    await h.db.insert(s.whatsappMessages).values({ messageId: "wamid.in", waUserId: ID, kind: "text", status: "done", sentId: "wamid.ours", receivedAt: Date.now() });
    await onTeamReply(h.db, { waUserId: ID, messageId: "wamid.ours" });
    expect(await isOpen(h.db, ID)).toBe(true);
    await onTeamReply(h.db, { waUserId: ID, messageId: "wamid.theirs" });
    expect(await isOpen(h.db, ID)).toBe(false);
  });
});
