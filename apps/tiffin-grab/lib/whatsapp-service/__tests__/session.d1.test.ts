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
      await onTeamReply(h.db, { ...reply, messageId: "wamid.team", at: Date.now() });
      expect(await isOpen(h.db, personIds(customer)), JSON.stringify([customer, reply])).toBe(false);
    }
  });

  it("stays open when a second identifier turns up mid-menu", async () => {
    await openMenu(h.db, ID);
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
    // Also when that identifier's menu was closed some other day.
    await h.db.delete(s.whatsappSessions);
    await openMenu(h.db, PHONE, Date.now() - 120 * MIN);
    await closeMenu(h.db, PHONE, Date.now() - 119 * MIN);
    await openMenu(h.db, ID);
    expect(await isOpen(h.db, [ID, PHONE])).toBe(true);
  });

  it("a team reply to someone without an open menu leaves no trace", async () => {
    await onTeamReply(h.db, { waUserId: ID, phone: PHONE, messageId: "wamid.team", at: Date.now() });
    for (const t of [s.whatsappSessions, s.whatsappMessages, s.runtimeLeases]) expect(await h.db.select().from(t)).toEqual([]);
  });

  it("our own reply echoed back does not close it", async () => {
    await openMenu(h.db, ID);
    await h.db.insert(s.whatsappMessages).values({ messageId: "wamid.in", waUserId: ID, kind: "text", status: "done", sentId: "wamid.ours", receivedAt: Date.now() });
    await onTeamReply(h.db, { waUserId: ID, messageId: "wamid.ours", at: Date.now() });
    expect(await isOpen(h.db, ID)).toBe(true);
    await onTeamReply(h.db, { waUserId: ID, messageId: "wamid.theirs", at: Date.now() });
    expect(await isOpen(h.db, ID)).toBe(false);
  });

  describe("goes by when things were said, not when they arrive", () => {
    const T = Math.floor(Date.now() / 1000) * 1000 - 10 * MIN;
    const both = [ID, PHONE];
    const opened = (at: number, who: string | string[] = both) => openMenu(h.db, who, Date.now(), at);
    const reply = (at: number, p = { waUserId: ID, phone: PHONE as string | null }) => onTeamReply(h.db, { ...p, messageId: "wamid.team", at });
    const row = async (id = ID) => (await h.db.select().from(s.whatsappSessions)).find((r) => r.waUserId === id);

    it("a team reply from before the menu opened leaves it open", async () => {
      await opened(T);
      await reply(T - 1000);
      expect(await isOpen(h.db, both)).toBe(true);
      expect(await row()).toMatchObject({ openedAt: T, closedAt: null });
    });

    it("a team reply in the same second closes it, and is the closing time", async () => {
      await opened(T);
      await reply(T);
      expect(await isOpen(h.db, both)).toBe(false);
      expect(await row()).toMatchObject({ openedAt: T, closedAt: T });
    });

    it("extending keeps the opening time; opening again sets it and keeps the close mark", async () => {
      await opened(T);
      await opened(T + 2000);
      expect(await row()).toMatchObject({ openedAt: T });
      await reply(T + 1000);
      expect(await isOpen(h.db, both)).toBe(false);
      await opened(T + 5000);
      expect(await row()).toMatchObject({ openedAt: T + 5000, closedAt: T + 1000 });
      expect(await isOpen(h.db, both)).toBe(true);
    });

    it("a reply without a time closes it, even when Meta's clock runs ahead of ours", async () => {
      for (const at of [T, Date.now() + 5000]) {
        await opened(at);
        await reply(0);
        expect(await isOpen(h.db, both), String(at)).toBe(false);
      }
    });

    it("a reply with an absurd time does not lock the menu forever", async () => {
      await opened(T);
      await reply(Date.now() * 1000);
      expect((await row())!.closedAt).toBeLessThanOrEqual(Date.now());
    });

    it("two identifiers count as one: latest opening, latest closing", async () => {
      await opened(T);
      await reply(T, { waUserId: PHONE, phone: PHONE });
      expect(await isOpen(h.db, both)).toBe(false);
      await closeMenu(h.db, ID, T);
      await opened(T + 3000, ID);
      expect(await isOpen(h.db, both)).toBe(true);
      await reply(T + 2000);
      expect(await isOpen(h.db, both)).toBe(true);
      await reply(T + 4000, { waUserId: ID, phone: null });
      expect(await isOpen(h.db, both)).toBe(false);
    });

    it("closing for an old message leaves a menu opened since", async () => {
      await opened(T + 3000);
      await closeMenu(h.db, both, T);
      expect(await isOpen(h.db, both)).toBe(true);
    });
  });
});
