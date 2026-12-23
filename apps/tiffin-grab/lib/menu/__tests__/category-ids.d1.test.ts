import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { categoryIdsByKey, requireCategoryIds } from "../category-ids.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

let n = 0;
const tag = () => `${Date.now().toString(36)}${(n += 1)}`;

describe("category-ids.d1", () => {
  it("maps category keys to ids (including disabled) and fails on unknown keys", async () => {
    const k = tag();
    const [on, off] = await h.db.insert(s.dishCategories).values([
      { key: `sabzi_${k}`, label: "Sabzi", enabled: true },
      { key: `raita_${k}`, label: "Raita", enabled: false },
    ] as never).returning();

    const all = await categoryIdsByKey(h.db);
    expect(all.get(on!.key)).toBe(on!.id);
    expect(all.get(off!.key)).toBe(off!.id);

    const resolved = await requireCategoryIds(h.db, [on!.key, off!.key]);
    expect(resolved.get(on!.key)).toBe(on!.id);
    expect(resolved.get(off!.key)).toBe(off!.id);
    expect((await requireCategoryIds(h.db, [])).get(on!.key)).toBe(on!.id);

    await expect(requireCategoryIds(h.db, [on!.key, `missing_${k}`])).rejects.toThrow(`Category "missing_${k}" does not exist`);
  });
});
