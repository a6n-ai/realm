import { expect, test } from "vitest";
import { NAV } from "../../nav";
import { PAGE_LINES } from "../page-lines";

// Every static staff page file, as its path. Records ($id), layouts and redirects are left out.
const files = Object.entries(import.meta.glob("../../../routes/app/staff/**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>);
const pages = files
  .filter(([f, src]) => !f.includes("$") && !f.endsWith("route.tsx") && !src.includes("redirect(") && !src.includes("<Outlet"))
  .map(([f]) => f.replace("../../../routes", "").replace(/(\/index)?\.tsx$/, ""))
  .filter((p) => p !== "/app/staff");

test("every staff page in the sidebar has a line under its title", () => {
  expect(NAV.flatMap((g) => g.items.map((i) => i.to)).filter((to) => !PAGE_LINES[to])).toEqual([]);
});

test("every other staff page has one too, and no line is left for a page that is gone", () => {
  expect(pages.filter((p) => !PAGE_LINES[p])).toEqual([]);
  // A sidebar entry keeps its line even when it only redirects to its first tab.
  const nav = NAV.flatMap((g) => g.items.map((i) => i.to));
  expect(Object.keys(PAGE_LINES).filter((p) => !pages.includes(p) && !nav.includes(p))).toEqual([]);
});
