import { expect, test } from "vitest";
import { pageOf } from "../paging";

const rows = Array.from({ length: 60 }, (_, i) => i);

test("page 2 starts at offset 25", () => {
  expect(pageOf(rows, 2)).toMatchObject({ page: 2, offset: 25, hasNext: true, rows: rows.slice(25, 50) });
  // The router hands the page over as a string or a number.
  expect(pageOf(rows, "2").offset).toBe(25);
});

test("a page past the end shows the last one", () => {
  expect(pageOf(rows, 9)).toMatchObject({ page: 3, offset: 50, hasNext: false, rows: rows.slice(50) });
  expect(pageOf([], 4)).toMatchObject({ page: 1, offset: 0, hasNext: false, rows: [] });
});

test("anything that is not a page number is page 1", () => {
  expect([undefined, "abc", 0, -3].map((p) => pageOf(rows, p).page)).toEqual([1, 1, 1, 1]);
});
