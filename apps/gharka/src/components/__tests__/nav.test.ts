import { expect, test } from "vitest";
import { builtInPermissions } from "../../lib/auth/permissions";
import { createItems, NAV } from "../nav";

test("the sidebar only links inside the staff area", () => {
  expect(NAV.flatMap((g) => g.items.map((i) => i.to))).toEqual(["/app/staff/kitchen", "/app/staff/settings"]);
});

test("only someone who may invite gets the invite action", () => {
  expect(createItems(builtInPermissions("member"))).toEqual([]);
  expect(createItems(builtInPermissions("admin")).map((c) => c.kind)).toEqual(["invite"]);
});
