import { describe, expect, test } from "vitest";
import { unreadCount } from "../unread";

describe.skip("unreadCount (owner writes the body)", () => {
  test("counts tickets whose newest staff reply is after the last look", () => {
    expect(unreadCount({ tkt_a: 200, tkt_b: 100, tkt_c: 300 }, { tkt_a: 250, tkt_b: 50 })).toBe(2);
  });

  test("nothing unread once each ticket was opened after its reply", () => {
    expect(unreadCount({ tkt_a: 200 }, { tkt_a: 200 })).toBe(0);
    expect(unreadCount({}, {})).toBe(0);
  });
});
