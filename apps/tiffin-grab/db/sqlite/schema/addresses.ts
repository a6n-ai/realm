import { text } from "drizzle-orm/sqlite-core";
import { makeAddressTables } from "@foundry/address/schema";
import { sql } from "drizzle-orm";

import { users } from "./auth";
import { addressTags, deliveryStrategies, deliveryStrategyGroups } from "./delivery";
import { organization } from "./organizations";

export const { customerAddresses } = makeAddressTables({
  users,
  organization,
  extraColumns: () => ({
    addressTagId: text("address_tag_id").references(() => addressTags.id),
    deliveryStrategyId: text("delivery_strategy_id").references(() => deliveryStrategies.id),
    // Picked strategy options, at most one per strategy group. No FK on arrays; options are
    // soft-deleted, so ids stay resolvable. Supersedes delivery_strategy_id.
    deliveryStrategyIds: text("delivery_strategy_ids", { mode: "json" }).$type<string[]>().notNull().default(sql`'{}'::bigint[]`),
    // The address's tag (Home, Apartment…), optional; its strategies are in delivery_strategy_ids.
    deliveryTagId: text("delivery_tag_id").references(() => deliveryStrategyGroups.id),
  }),
});
