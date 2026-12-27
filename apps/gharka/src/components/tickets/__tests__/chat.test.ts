import { describe, expect, test } from "vitest";
import { composerAction, dropPicksAcrossNote, NOT_AN_IMAGE, thumbnailOrExplain, toAttachments, TOO_LARGE, withDayChips } from "../chat";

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

  test("composerAction shows a clear message when refused for size (413 / 411)", async () => {
    for (const msg of ["Request too large", "Length required", "<html>413 Request Entity Too Large</html>"]) {
      await expect(composerAction(async () => Promise.reject(new Error(msg)), {})(new FormData())).rejects.toThrow(TOO_LARGE);
    }
  });

  test("a file that is not a readable image gets plain wording, never the thumbnail library's error", async () => {
    const file = new File(["hello"], "notes.png", { type: "image/png" });
    const thumb = new File([], "t.webp");
    await expect(thumbnailOrExplain(file, async () => Promise.reject(new Error("thumbnail: image load failed")))).rejects.toThrow(NOT_AN_IMAGE);
    await expect(thumbnailOrExplain(file, async () => Promise.reject(new Error("thumbnail export failed")))).rejects.toThrow(NOT_AN_IMAGE);
    await expect(thumbnailOrExplain(file, async () => thumb)).resolves.toBe(thumb);
  });

  test("toAttachments builds file and thumbnail URLs by index", () => {
    expect(
      toAttachments("tms_1", [
        { key: "k0", thumbKey: "k0.thumb", name: "a.png", type: "image/png", size: 10 },
        { key: "k1", thumbKey: "k1.thumb", name: "b.jpg", type: "image/jpeg", size: 20 },
      ]),
    ).toEqual([
      { thumbUrl: "/api/tickets/files/tms_1/0?thumb=1", href: "/api/tickets/files/tms_1/0", name: "a.png" },
      { thumbUrl: "/api/tickets/files/tms_1/1?thumb=1", href: "/api/tickets/files/tms_1/1", name: "b.jpg" },
    ]);
  });

  test("picked files are dropped when the kind crosses the internal note boundary, only then", () => {
    const run = (from: "reply" | "note" | "customer", to: "reply" | "note" | "customer") => {
      let files = [new File([], "a.png"), new File([], "b.png")];
      // Like the hook: removeFile updates the latest list, not the one of this render.
      dropPicksAcrossNote({ files, removeFile: (i) => { files = files.filter((_, j) => j !== i); } }, from, to);
      return files.length;
    };
    for (const [from, to] of [["note", "reply"], ["note", "customer"], ["reply", "note"], ["customer", "note"]] as const) expect(run(from, to)).toBe(0);
    for (const [from, to] of [["reply", "customer"], ["customer", "reply"], ["note", "note"]] as const) expect(run(from, to)).toBe(2);
  });
});
