import { ValidationError } from "@foundry/commons";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { APP_DEFAULTS } from "@/db/schema/app-defaults";
import { parseAssumptions, type ProfitabilityAssumptions } from "./profitability";

export async function getProfitabilityAssumptions(db: Db): Promise<ProfitabilityAssumptions> {
  const [row] = await db.select({ v: s.app.profitabilityAssumptions }).from(s.app).limit(1);
  return parseAssumptions(row?.v);
}

export async function setProfitabilityAssumptions(db: Db, input: ProfitabilityAssumptions): Promise<void> {
  const parsed = parseAssumptions(input);
  for (const [k, v] of Object.entries(parsed)) {
    if (v > 1_000_000) throw new ValidationError(`${k} is too large`);
  }
  const [row] = await db.select({ id: s.app.id }).from(s.app).limit(1);
  if (row) {
    await db
      .update(s.app)
      .set({ profitabilityAssumptions: parsed as never, updatedAt: Date.now() })
      .where(eq(s.app.id, row.id));
  } else {
    await db.insert(s.app).values({ ...APP_DEFAULTS, profitabilityAssumptions: parsed as never } as never);
  }
}
