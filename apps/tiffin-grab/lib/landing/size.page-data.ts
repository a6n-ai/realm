import { BRAND_NAME } from "@/lib/brand";
import { categoryRules } from "@/lib/catalog/category-rules";
import { loadCatalogSnapshot } from "@/lib/catalog/load";
import { loadDetails, loadImages } from "@/lib/google/merchant/details-store";
import { buildProducts, listedSizes } from "@/lib/google/merchant/products";
import { breadcrumbJsonLd, deliveryRegions, jsonLdScript, productJsonLd } from "@/lib/landing/business-jsonld";
import { paidDropOff } from "@/lib/landing/live-figures";
import { publicOrigin, sizePath } from "@/lib/routing/apex";
import { getAppSettings } from "@/lib/settings";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";

// The same inputs and builder the Merchant Center sync uses, so the page shows what the listing says.
export async function sizePageData(key: string) {
  const [catalog, trial, { currency }, details, images] = await Promise.all([loadCatalogSnapshot(), getTrialSettings(), getAppSettings(), loadDetails(), loadImages()]);
  const listed = listedSizes(catalog, trial).find((s) => s.key === key);
  const item = buildProducts({ catalog, trial, currency, origin: publicOrigin(), details, images }).items.find((i) => i.offerId === key);
  if (!listed || !item) return null;
  const origin = publicOrigin();
  const path = sizePath(listed.key);
  // The smallest plan the checkout sells, so the page states what the listing price is part of.
  const rules = categoryRules(catalog, catalog.plans.find((p) => p.key === listed.size.planKey)?.foodCategory ?? "tiffin");
  const weeks = Math.min(...catalog.durations.map((d) => d.weeks), Infinity);
  const minPlan = listed.trial || rules.ordering !== "days" || !Number.isFinite(weeks) ? null : { units: rules.limits.min, weeks, total: Math.round(listed.price * rules.limits.min * weeks * 100) / 100 };
  // Row ids stay here; the rest of the size is what the plan builder sends too.
  const { id: _id, planId: _planId, ...size } = listed.size;
  return {
    key: listed.key,
    trial: listed.trial,
    size,
    item,
    currency,
    minPlan,
    dropOff: paidDropOff(catalog),
    delivery: Number(item.shippingMicros) / 1e6,
    text: { title: `${item.title} | ${BRAND_NAME}`, description: item.description.slice(0, 160), path },
    schemas: [breadcrumbJsonLd(origin, item.title, path, [{ name: "Plans and pricing", path: "/pricing" }]), productJsonLd(item, origin, path, deliveryRegions(catalog.zones))].map((d) => jsonLdScript(d)),
  };
}
