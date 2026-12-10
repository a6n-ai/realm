import { describe, expect, it } from "vitest";
import { pageHead } from "../site";

describe("pageHead", () => {
  it("gives link previews absolute URLs on the public host", () => {
    const head = pageHead({ title: "T", description: "D", path: "/menu", publicUrl: "https://gharka.test" });
    const content = (property: string) => head.meta.find((m) => "property" in m && m.property === property)?.content;
    expect(content("og:url")).toBe("https://gharka.test/menu");
    expect(content("og:image")).toMatch(/^https:\/\/gharka\.test\/.*og.*\.jpg$/);
    expect(head.links[0].href).toBe("https://gharka.test/menu");
  });
});
