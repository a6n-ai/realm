import { expect, test } from "vitest";
import { countOf } from "../count";

test("one thing is singular, any other number is plural", () => {
  expect([0, 1, 2].map((n) => countOf(n, "permission"))).toEqual(["0 permissions", "1 permission", "2 permissions"]);
});
