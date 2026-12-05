import { describe, expect, it, vi } from "vitest";

// What the people queries ask the database for is what can reach the browser.
const selected: string[][] = [];
vi.mock("@/db/client", () => {
  const chain: Record<string, unknown> = { then: (done: (v: unknown) => unknown) => Promise.resolve([]).then(done) };
  for (const step of ["from", "innerJoin", "leftJoin", "where", "orderBy", "limit"]) chain[step] = () => chain;
  const select = (fields?: object) => {
    selected.push(fields ? Object.keys(fields) : ["*"]);
    return chain;
  };
  return { db: { select, selectDistinctOn: (_on: unknown, fields?: object) => select(fields) } };
});

const { getMembersForOrgs } = await import("@/app/(dashboard)/dashboard/organization/members/members-query");
const { getInvitationsForOrgs } = await import("@/app/(dashboard)/dashboard/organization/invites/invites-query");

describe("people queries", () => {
  it("name their columns, and none is a password or token", async () => {
    await getMembersForOrgs(["org_1"]);
    await getInvitationsForOrgs(["org_1"]);
    expect(selected).toHaveLength(2);
    for (const key of selected.flat()) expect(key).not.toMatch(/^(\*|password|passwordHash|pin|token|secret|accessToken|refreshToken)$/);
  });
});
