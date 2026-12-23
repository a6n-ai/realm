import { NAV } from "../../nav";
import { expect, test } from "vitest";
import { builtInPermissions } from "../../../lib/auth/permissions";
import { findEntries } from "../find";

const PAGES = NAV.flatMap((g) => g.items.map((i) => i.label));

test("a member finds the pages and may log a ticket; an admin also finds the invite action", () => {
  expect(findEntries(builtInPermissions("member")).map((x) => x.label)).toEqual([...PAGES, "Account settings", "New ticket"]);
  const admin = findEntries(builtInPermissions("admin"));
  expect(admin.map((x) => x.label)).toEqual([...PAGES, "Account settings", "New ticket", "Invite member"]);
  expect(admin.filter((x) => x.group === "Actions").every((x) => x.create && !x.to)).toBe(true);
  expect(admin.filter((x) => x.group === "Pages").every((x) => x.to?.startsWith("/app/staff/") && !x.create)).toBe(true);
});
