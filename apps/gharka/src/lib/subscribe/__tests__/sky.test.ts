import { expect, test } from "vitest";
import { skyOf } from "../sky";

const skies = (icons: (string | null)[]) => icons.map((_, i) => skyOf(icons.map((icon) => ({ icon })), i));

test("the usual day runs from dawn to night", () => {
  expect(skies(["sunrise", "cookie", "sun", "cookie", "moon"])).toEqual(["dawn", "morning", "noon", "dusk", "night"]);
});

test("a time with no sky of its own takes it from its side of lunch, or of the middle without a lunch", () => {
  expect(skies([null, "sun", null])).toEqual(["morning", "noon", "dusk"]);
  expect(skies([null, "cookie"])).toEqual(["morning", "dusk"]);
});
