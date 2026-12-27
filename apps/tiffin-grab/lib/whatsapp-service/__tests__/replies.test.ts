import { describe, expect, it } from "vitest";
import { zonedDateIso } from "@foundry/commons";
import { actionId, dayLabel, readActionId } from "../replies";

const NOW = Date.UTC(2026, 11, 28, 12);
const ORDER = "ord_01kd9x3v7h8m2n4p6q8r0s2t4v";

describe("action IDs", () => {
  it("round-trip", () => {
    for (const [action, orderId, extra] of [
      ["menu", null, ""],
      ["pause", ORDER, ""],
      ["send_code", null, ""],
      ["confirm", ORDER, "del_01kd9x:2026-12-30>2027-01-02:1"],
      ["undo", ORDER, "a ~ b ~~fw8 2026-12-30"],
      ["undo", ORDER, "2026-02-31,1969-12-31,9999-01-01"],
    ] as const) {
      expect(readActionId(actionId(action, orderId, NOW, extra))).toEqual({ action, orderId, at: NOW, extra });
    }
  });

  it("fit in 200 characters with 20 dates", () => {
    const extra = Array.from({ length: 20 }, (_, i) => new Date(NOW + i * 86_400_000).toISOString().slice(0, 10)).join(",");
    const id = actionId("undo", ORDER, NOW, extra);
    expect(id.length).toBeLessThanOrEqual(200);
    expect(readActionId(id)?.extra).toBe(extra);
  });

  it("refuse to be cut short", () => {
    expect(() => actionId("undo", ORDER, NOW, "x".repeat(200))).toThrow("200");
  });

  it("are null for junk", () => {
    const good = actionId("menu", null, NOW);
    for (const junk of ["", "junk", "menu", "tg:", "tg:fly::abc:", "tg:menu::!!:", "tg:menu::zzzzzzzzzzzzzzzzzz:", `${good}~`, `x${good}`, `${good}${"x".repeat(200)}`]) {
      expect(readActionId(junk), junk).toBeNull();
    }
  });
});

describe("dayLabel", () => {
  it("counts tomorrow in the app's timezone", () => {
    const today = zonedDateIso(Date.parse("2026-12-28T04:30:00Z"), "America/Toronto");
    expect(dayLabel("2026-12-28", today)).toBe("tomorrow, Mon 28 Dec");
    expect(dayLabel("2026-12-27", today)).toBe("today, Sun 27 Dec");
    expect(dayLabel("2027-01-01", today)).toBe("Fri 1 Jan");
  });
});
