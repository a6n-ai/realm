import { ValidationError } from "@foundry/commons";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export async function categoryIdsByKey(db: Db): Promise<Map<string, string>> {
  const rows = await db.select({ id: s.dishCategories.id, key: s.dishCategories.key }).from(s.dishCategories);
  return new Map(rows.map((r) => [r.key, r.id]));
}

/** Resolve the keys a write is about, failing on the first one that names no category. */
export async function requireCategoryIds(db: Db, keys: Iterable<string>): Promise<Map<string, string>> {
  const byKey = await categoryIdsByKey(db);
  for (const key of keys) {
    if (!byKey.has(key)) throw new ValidationError(`Category "${key}" does not exist`);
  }
  return byKey;
}
