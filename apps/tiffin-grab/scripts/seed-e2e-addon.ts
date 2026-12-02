/**
 * Gives the e2e database one add-on ("Extra Roti" on the veg plan), so the staff Add-ons control on an order has an option.
 * Run by `pnpm test:e2e:setup` after the plan seed; safe to run twice.
 */
import { assertDisposableDb } from "../db/disposable-db";

async function main() {
  assertDisposableDb(process.env.DATABASE_URL);
  const { loadCatalogSnapshot } = await import("../lib/catalog/load");
  const { addonService } = await import("../lib/catalog/catalog.service");
  const snap = await loadCatalogSnapshot();
  if (Object.values(snap.addonsByCategory ?? {}).flat().some((a) => a.key === "e2e-extra-roti")) return console.log("e2e add-on already there");
  const plan = snap.plans.find((p) => p.key === "veg") ?? snap.plans[0];
  if (!plan) throw new Error("no plan to attach the add-on to");
  await addonService.create({ key: "e2e-extra-roti", name: "Extra Roti", category: "roti", planId: plan.publicId, pricePerTiffin: 1.5, tuAmount: 1, maxQty: 5 });
  console.log("e2e add-on created on plan", plan.key);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
