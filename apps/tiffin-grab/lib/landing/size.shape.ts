import { BRAND_NAME } from "@/lib/brand";
import type { CatalogSnapshot } from "@/lib/catalog/types";
import { buildProducts, listedSizes } from "@/lib/google/merchant/products";
import { breadcrumbJsonLd, jsonLdScript, productJsonLd } from "@/lib/landing/business-jsonld";
import { paidDropOff } from "@/lib/landing/live-figures";
import { publicOrigin, sizePath } from "@/lib/routing/apex";

type Listed = Parameters<typeof listedSizes>;
type Build = Parameters<typeof buildProducts>[0];

// The same inputs and builder the Merchant Center sync uses, so the page shows what the listing says.
export function shapeSize(key: string, i: { catalog: CatalogSnapshot; trial: Listed[1]; currency: string; details: Build["details"]; images: Build["images"] }) {
  const { catalog, trial, currency, details, images } = i;
  const listed = listedSizes(catalog, trial).find((s) => s.key === key);
  const item = buildProducts({ catalog, trial, currency, origin: publicOrigin(), details, images }).items.find((i) => i.offerId === key);
  if (!listed || !item) return null;
  const origin = publicOrigin();
  const path = sizePath(listed.key);
  // Row ids stay here; the rest of the size is what the plan builder sends too.
  const { id: _id, planId: _planId, ...size } = listed.size;
  return {
    key: listed.key,
    trial: listed.trial,
    size,
    item,
    currency,
    dropOff: paidDropOff(catalog),
    delivery: Number(item.shippingMicros) / 1e6,
    text: { title: `${item.title} | ${BRAND_NAME}`, description: item.description.slice(0, 160), path },
    schemas: [breadcrumbJsonLd(origin, item.title, path, [{ name: "Plans and pricing", path: "/pricing" }]), productJsonLd(item, origin, path)].map((d) => jsonLdScript(d)),
  };
}
