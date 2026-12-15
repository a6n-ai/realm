import { expect, test } from "vitest";
import { landingFor, safeRedirect } from "../redirect";
import type { Shell } from "../shell";

test.each([
  ["//evil", "/app"],
  ["//evil.example", "/app"],
  ["/\\evil", "/app"],
  ["/\t/evil", "/app"],
  ["https://x", "/app"],
  ["https://evil.example/x", "/app"],
  ["/%2f%2fx", "/app"],
  ["/app/%2f%2fx", "/app"],
  // "/" is the public home, so only paths under /app are kept.
  ["/", "/app"],
  ["/application", "/app"],
  ["/app/../x", "/app"],
  ["/app/%2e%2e/x", "/app"],
  ["/app", "/app"],
  ["/app/staff/settings", "/app/staff/settings"],
  ["/app/staff?a=1", "/app/staff?a=1"],
  [undefined, "/app"],
  [42, "/app"],
  [null, "/app"],
])("safeRedirect(%j) -> %s", (input, out) => {
  expect(safeRedirect(input)).toBe(out);
});

test("staff land in the staff area, everyone else at home", () => {
  const shell: Shell = {
    user: { id: "usr_1", name: "A", email: "a@gharka.test", image: null, emailVerified: true, passwordSet: true, activeOrganizationId: "org_1" },
    organization: { id: "org_1", name: "Org" },
    role: "owner",
    permissions: [],
    grantableRoles: [],
  };
  expect(landingFor({ ...shell, organization: null })).toBe("/app/home");
  expect(landingFor(shell)).toBe("/app/staff");
});
