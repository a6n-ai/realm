import { describe, expect, it } from "vitest";
import type { PublicPlan, PublicSize } from "./catalog/public";
import { countTitle, planCards } from "./home-plans";

const size = (over: Partial<PublicSize> = {}): PublicSize => ({ id: "s", name: "Medium", tier: "t", sizeName: "Medium", scale: 100, meals: ["Lunch"], priceAed: 90, fromAed: 40, kcal: [1800, 2000], ...over });
const plan = (over: Partial<PublicPlan> = {}): PublicPlan => ({ key: "keto", name: "Keto", description: "Low carb", image: null, tagLabel: null, tagColor: null, fromAed: 40, sizes: [size()], ...over });
const written = [{ id: "balanced", name: "Balanced", blurb: "Everyday", price: 79, plate: "bal.webp", small: "bal-240.webp" }];

describe("home plan cards", () => {
  it("lists a plan made in the catalogue, with its own price, kcal range and words", () => {
    const cards = planCards([plan({ sizes: [size({ kcal: [1800, 2000], priceAed: 90 }), size({ kcal: [2200, 2600], priceAed: 70 }), size({ meals: [], priceAed: 20, fromAed: 20 })] })], written, "blank.webp");
    expect(cards).toEqual([{ key: "keto", name: "Keto", description: "Low carb", image: null, plate: "blank.webp", small: null, fromAed: 70, kcal: [1800, 2600], tagLabel: null, tagColor: null }]);
  });

  it("hides a plan with no size to sell", () => {
    expect(planCards([plan({ key: "empty", sizes: [], fromAed: null }), plan()], written, "b").map((c) => c.key)).toEqual(["keto"]);
  });

  it("uses the bundled plate for a known key and the neutral one otherwise; a catalogue image wins", () => {
    const [a, b, c] = planCards([plan({ key: "balanced" }), plan({ key: "x" }), plan({ key: "y", image: "https://img/y.jpg" })], written, "blank.webp");
    expect([a.plate, a.small]).toEqual(["bal.webp", "bal-240.webp"]);
    expect([b.plate, b.small]).toEqual(["blank.webp", null]);
    expect([c.image, c.plate]).toEqual(["https://img/y.jpg", "blank.webp"]);
  });

  it("leaves kcal out when no size has recipes yet, and keeps the badge", () => {
    const [c] = planCards([plan({ tagLabel: "New", tagColor: "amber", sizes: [size({ kcal: [0, 0] })] })], written, "b");
    expect(c.kcal).toBeNull();
    expect([c.tagLabel, c.tagColor]).toEqual(["New", "amber"]);
  });

  it("falls back to the written-in plans when the catalogue gives none on sale", () => {
    const [c] = planCards([], written, "b");
    expect(c).toMatchObject({ key: "balanced", description: "Everyday", fromAed: 79, kcal: null, image: null, plate: "bal.webp" });
    expect(planCards([plan({ sizes: [] })], written, "b")).toHaveLength(1);
  });
});

describe("count title", () => {
  it("spells the count", () => {
    expect(countTitle(1)).toBe("One plan.");
    expect(countTitle(4)).toBe("Four plans.");
    expect(countTitle(5)).toBe("Five plans.");
    expect(countTitle(12)).toBe("12 plans.");
  });
});
