import { expect, test } from "vitest";
import { memberFacets } from "../../team/members";
import { suggestionsFor } from "../suggestions";

const facets = memberFacets(["owner", "member"]);

test("one suggestion per unfiltered facet, the preferred option first", () => {
  expect(suggestionsFor(facets, {}).map((s) => [s.key, s.value])).toEqual([["role", "owner"], ["status", "active"]]);
  expect(suggestionsFor(facets, { role: "member" }, { status: "invited" }).map((s) => [s.key, s.value])).toEqual([["status", "invited"]]);
});
