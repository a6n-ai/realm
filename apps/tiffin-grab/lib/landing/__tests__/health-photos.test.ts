import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HERO_WALL, dishPhoto, isRedMeat } from "@/lib/landing/health-photos";

const onDisk = (src: string) => existsSync(join(process.cwd(), "public", src));

describe("health photos", () => {
  it("every hero tile is a file on disk and none shows beef or steak", () => {
    const tiles = HERO_WALL.flat();
    expect(tiles.length).toBe(15);
    for (const t of tiles) {
      expect(onDisk(t.src), t.src).toBe(true);
      expect(isRedMeat(`${t.src} ${t.alt}`), t.alt).toBe(false);
    }
  });

  it("a mapped dish resolves to a file, an unknown one to null", () => {
    const src = dishPhoto("Chicken Shawarma Bowl");
    expect(src && onDisk(src)).toBe(true);
    expect(dishPhoto("Not On The Menu")).toBeNull();
  });
});
