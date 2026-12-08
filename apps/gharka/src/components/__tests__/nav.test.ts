import { expect, test } from "vitest";
import { builtInPermissions } from "../../lib/auth/permissions";
import { createItems, NAV } from "../nav";

test("the sidebar only links inside the staff area", () => {
  for (const to of NAV.flatMap((g) => g.items.map((i) => i.to))) expect(to).toMatch(/^\/app\/staff\//);
});

test("the sidebar has TiffinGrab's sections", () => {
  expect(NAV.map((g) => g.label)).toEqual([undefined, "Kitchen", "Money", "Engage", "Insights", undefined]);
});

test("only someone who may invite gets the invite action", () => {
  expect(createItems(builtInPermissions("member"))).toEqual([]);
  expect(createItems(builtInPermissions("admin")).map((c) => c.kind)).toEqual(["invite"]);
});
