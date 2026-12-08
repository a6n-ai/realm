import { expect, test } from "vitest";
import { builtInPermissions } from "../../../lib/auth/permissions";
import { findEntries } from "../find";

test("a member finds the pages only; an admin also finds the invite action", () => {
  expect(findEntries(builtInPermissions("member")).map((x) => x.label)).toEqual(["Kitchen", "Settings", "Account settings"]);
  const admin = findEntries(builtInPermissions("admin"));
  expect(admin.map((x) => x.label)).toEqual(["Kitchen", "Settings", "Account settings", "Invite member"]);
  expect(admin.filter((x) => x.group === "Actions").every((x) => x.create && !x.to)).toBe(true);
  expect(admin.filter((x) => x.group === "Pages").every((x) => x.to?.startsWith("/app/staff/") && !x.create)).toBe(true);
});
