/**
 * Gives the e2e customer (customer@tiffingrab.ca) a running plan, which most /me and delivery specs need.
 * Run by `pnpm test:e2e:setup` while no payment rail is configured, so the order is paid and active at once.
 */
import { postgresOptions } from "@foundry/database";
import postgres from "postgres";
import { assertDisposableDb } from "../db/disposable-db";
import { mkdirSync, writeFileSync } from "node:fs";
import { e2ePlanStart } from "../db/test-dates";

async function main() {
  const url = assertDisposableDb(process.env.DATABASE_URL);
  const email = process.env.E2E_CUSTOMER_EMAIL ?? "customer@tiffingrab.ca";
  const client = postgres(url, { ...postgresOptions, prepare: false, max: 1 });
  const [has] = await client`select 1 from orders o join users u on u.id = o.user_id where u.email = ${email} limit 1`.finally(() => client.end());
  if (has) return console.log("e2e customer already has a plan");
  const { loadCatalogSnapshot } = await import("../lib/catalog/load");
  const { createOrder } = await import("../lib/orders/create-order");
  const snap = await loadCatalogSnapshot();
  // The biggest veg meal has a choice per slot, which the Edit meal specs need; any non-trial size is the fallback.
  const size = snap.mealSizes.find((m) => m.key === "maharaja_veg" && !m.trial && !m.custom) ?? snap.mealSizes.find((m) => !m.trial && !m.custom);
  if (!size) throw new Error("no meal size to order");
  const { publicId } = await createOrder({
    planKey: size.planKey,
    selections: {
      mealSizeId: size.publicId,
      frequencyKey: "5_day",
      persons: 1,
      mealSlots: ["lunch"],
      includeSaturday: false,
      includeSunday: false,
      durationWeeks: 4,
      startDate: e2ePlanStart(),
    },
    contact: {
      email,
      fullName: "QA Customer",
      phone: "+16475550001",
      addressLine: "1 Test St",
      city: "Toronto",
      postalCode: "M5V 2T6",
    },
  });
  // The specs read the plan start from here instead of recomputing it from their own clock.
  mkdirSync("e2e/.auth", { recursive: true });
  writeFileSync("e2e/.auth/seed.json", `${JSON.stringify({ planStart: e2ePlanStart() })}\n`);
  console.log("e2e customer plan", publicId);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
