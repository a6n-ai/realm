import { describe, expect, test } from "vitest";
import { composerAction, withDayChips } from "../chat";

describe("chat", () => {
  test("one chip per calendar day, before that day's first message", () => {
    const a = Date.parse("2026-12-13T08:00:00Z"), b = Date.parse("2026-12-13T09:00:00Z"), c = Date.parse("2026-12-14T08:00:00Z");
    const out = withDayChips([{ id: "1", createdAt: a }, { id: "2", createdAt: b }, { id: "3", createdAt: c }], (m) => ({ id: m.id, kind: "theirs", body: "" }));
    expect(out.map((m) => m.kind)).toEqual(["system", "theirs", "theirs", "system", "theirs"]);
  });

  test("composerAction throws the mapped copy on ok:false", async () => {
    const send = composerAction(async () => ({ ok: false, code: "ticket_closed" }), { ticket_closed: "This request is resolved. Start a new one." });
    await expect(send(new FormData())).rejects.toThrow("This request is resolved. Start a new one.");
  });

  test("composerAction never shows a server's raw error or an empty one", async () => {
    await expect(composerAction(async () => ({ ok: false, code: "new_code" }), {})(new FormData())).rejects.toThrow("Something went wrong. Try again.");
    await expect(composerAction(async () => Promise.reject(new Error("D1_ERROR: boom")), {})(new FormData())).rejects.toThrow("Something went wrong. Try again.");
  });
});
