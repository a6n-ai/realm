import { expect, test } from "vitest";
import { filterRows, listSearch, pageOf } from "../paging";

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

test("a page knows how many there are", () => {
  expect(pageOf(rows, 2).pages).toBe(3);
  expect(pageOf([], 1).pages).toBe(1);
});

test("the URL keeps the search, the page and the named filters, as text", () => {
  expect(listSearch({ q: "dal", page: "3", plan: "veg", veg: "", other: "x" }, "plan", "veg")).toEqual({ q: "dal", page: 3, plan: "veg" });
  expect(listSearch({ page: 1, q: 5 })).toEqual({});
});

test("rows are kept when their text holds the words and every filter matches", () => {
  const people = [{ name: "Asha Rao", city: "dubai", phone: null }, { name: "Ben", city: "sharjah", phone: "0501" }];
  const text = (p: (typeof people)[number]) => [p.name, p.phone];
  const match = { city: (p: (typeof people)[number], v: string) => p.city === v };
  expect(filterRows(people, {}, text, match)).toEqual(people);
  expect(filterRows(people, { q: " ASHA " }, text, match)).toEqual([people[0]]);
  expect(filterRows(people, { q: "050" }, text, match)).toEqual([people[1]]);
  expect(filterRows(people, { q: "a", city: "sharjah" }, text, match)).toEqual([]);
});
