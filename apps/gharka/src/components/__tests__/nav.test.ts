import { expect, test } from "vitest";
import { builtInPermissions } from "../../lib/auth/permissions";
import { createItems, NAV } from "../nav";

test("the sidebar only links inside the staff area", () => {
  for (const to of NAV.flatMap((g) => g.items.map((i) => i.to))) expect(to).toMatch(/^\/app\/staff\//);
});

test("the sidebar has TiffinGrab's sections", () => {
  expect(NAV.map((g) => g.label)).toEqual([undefined, "Dispatch", "Kitchen", "Money", "Engage", "Insights", undefined]);
});

test("members may log a ticket, and only those who may invite get the invite action", () => {
  expect(createItems(builtInPermissions("member")).map((c) => c.kind)).toEqual(["ticket"]);
  expect(createItems(builtInPermissions("admin")).map((c) => c.kind)).toEqual(["ticket", "invite"]);
  expect(createItems([])).toEqual([]);
});
