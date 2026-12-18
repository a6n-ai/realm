import { describe, expect, test } from "vitest";
import { markSeen, unreadCount } from "../unread";

describe("unreadCount", () => {
  test("counts tickets whose newest staff reply is after the last look", () => {
    expect(unreadCount({ tkt_a: 200, tkt_b: 100, tkt_c: 300 }, { tkt_a: 250, tkt_b: 50 })).toBe(2);
  });

  test("nothing unread once each ticket was opened after its reply", () => {
    expect(unreadCount({ tkt_a: 200 }, { tkt_a: 200 })).toBe(0);
    expect(unreadCount({}, {})).toBe(0);
  });
});

describe("markSeen", () => {
  test("marks a newer reply and leaves the other tickets alone", () => {
    expect(markSeen({ tkt_a: 100, tkt_b: 5 }, "tkt_a", 200)).toEqual({ tkt_a: 200, tkt_b: 5 });
    expect(markSeen({}, "tkt_a", 200)).toEqual({ tkt_a: 200 });
  });

  test("null when already seen", () => {
    expect(markSeen({ tkt_a: 200 }, "tkt_a", 200)).toBeNull();
    expect(markSeen({ tkt_a: 300 }, "tkt_a", 200)).toBeNull();
  });
});
