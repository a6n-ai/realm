import type { CatalogSnapshot } from "@/lib/catalog/types";
import { isComingSoon, publicPlans } from "@/lib/landing/plan-options";
import { dietPlans, listableMealSizes } from "@/lib/catalog/types";
import { BRAND_NAME, BUSINESS_ADDRESS, CONTACT_EMAIL, SUPPORT_E164 } from "@/lib/brand";
import { deliveryCharge, type MerchantProduct } from "@/lib/google/merchant/products";
import { shortMoney } from "@/lib/landing/live-figures";
import { effectivePrice } from "@/lib/pricing";
import { sizePath } from "@/lib/routing/apex";
import { TEMPLATES } from "@/lib/catalog/templates";

type Rating = { rating: number; total: number; url?: string } | null;
type Opts = { currency: string; rating?: Rating };

const REGION = /\b(region|durham|peel|halton)\b/i;
const priceOf = (m: CatalogSnapshot["mealSizes"][number]) => effectivePrice(m.basePrice, m);
const orderableSizes = (catalog: CatalogSnapshot) => {
  const keys = publicPlans(catalog.plans).filter((p) => !isComingSoon(p.key)).map((p) => p.key);
  return listableMealSizes(catalog.mealSizes).filter((m) => !m.trial && keys.includes(m.planKey));
};

/** schema.org graph for the home page: the business and the site. The address is the registered business
 *  address (delivery only, so this is an entity signal, not a map-pack listing). Rating is Google's own, only when connected. */
export function businessJsonLd(catalog: CatalogSnapshot, origin: string, { currency, rating }: Opts) {
  const areas = catalog.zones.filter((z) => z.active).map((z) => z.name).sort();
  const rates = orderableSizes(catalog).map(priceOf);
  const priceRange = rates.length ? `${shortMoney(Math.min(...rates), currency)}-${shortMoney(Math.max(...rates), currency)}` : undefined;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "FoodEstablishment",
        "@id": `${origin}/#business`,
        name: BRAND_NAME,
        url: `${origin}/`,
        logo: `${origin}/brand/mark.svg`,
        image: `${origin}/opengraph-image.png`,
        description: "Home-style Indian tiffin meals, cooked in small batches and delivered on a subscription you build yourself.",
        servesCuisine: "Indian",
        telephone: `+${SUPPORT_E164}`,
        email: CONTACT_EMAIL,
        address: { "@type": "PostalAddress", streetAddress: BUSINESS_ADDRESS.street, addressLocality: BUSINESS_ADDRESS.city, addressRegion: BUSINESS_ADDRESS.region, postalCode: BUSINESS_ADDRESS.postalCode, addressCountry: BUSINESS_ADDRESS.country },
        contactPoint: { "@type": "ContactPoint", contactType: "customer service", telephone: `+${SUPPORT_E164}`, email: CONTACT_EMAIL, areaServed: "CA", availableLanguage: "English" },
        priceRange,
        hasMenu: `${origin}/menu`,
        ...(rating && rating.total > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.rating, reviewCount: rating.total, bestRating: 5 } } : {}),
        ...(rating?.url ? { sameAs: [rating.url] } : {}),
        areaServed: [{ "@type": "AdministrativeArea", name: "Greater Toronto Area" }, ...areas.map((name) => ({ "@type": REGION.test(name) ? "AdministrativeArea" : "City", name }))],
      },
      { "@type": "WebSite", "@id": `${origin}/#website`, name: BRAND_NAME, url: `${origin}/`, publisher: { "@id": `${origin}/#business` } },
    ],
  };
}

type Crumb = { name: string; path: string };

/** Home > ...parents > this page. Size pages pass Pricing as the parent so the trail matches the site. */
export const breadcrumbJsonLd = (origin: string, name: string, path: string, parents: Crumb[] = []) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: [{ name: "Home", path: "/" }, ...parents, { name, path }].map((c, i) => ({
    "@type": "ListItem",
    position: i + 1,
    name: c.name,
    item: c.path === "/" ? `${origin}/` : `${origin}${c.path}`,
  })),
});

// Food is perishable: the refund policy page says no returns, and the Merchant Center return policy sent from
// Settings > Merchant Center says the same. Nothing is delivered the day it is ordered.
const days = (min: number, max: number) => ({ "@type": "QuantitativeValue", minValue: min, maxValue: max, unitCode: "DAY" });

/** One region per postal prefix of the active zones, so a page never claims delivery to a place no zone covers. */
export function deliveryRegions(zones: CatalogSnapshot["zones"]) {
  const prefixes = zones.filter((z) => z.active).flatMap((z) => z.postalPrefixes.map((p) => p.trim().toUpperCase())).filter(Boolean);
  return [...new Set(prefixes)].sort().map((postalCodePrefix) => ({ "@type": "DefinedRegion", addressCountry: "CA", addressRegion: BUSINESS_ADDRESS.region, postalCodePrefix }));
}

// Without regions there is no shippingDetails at all: "Canada" would claim more than the zones cover.
function offer(origin: string, currency: string, price: number, delivery: number, path: string, regions: ReturnType<typeof deliveryRegions> = []) {
  return {
    "@type": "Offer",
    price: price.toFixed(2),
    priceCurrency: currency,
    url: `${origin}${path}`,
    seller: { "@id": `${origin}/#business` },
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "CA",
      returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
      url: `${origin}/refund-policy`,
    },
    ...(regions.length
      ? {
          shippingDetails: {
            "@type": "OfferShippingDetails",
            shippingRate: { "@type": "MonetaryAmount", value: delivery.toFixed(2), currency },
            shippingDestination: regions,
            deliveryTime: { "@type": "ShippingDeliveryTime", handlingTime: days(0, 0), transitTime: days(1, 1) },
          },
        }
      : {}),
  };
}

// The offers here carry no shippingDetails: each links to its size page, which lists the delivery prefixes once, instead of repeating them for every size.
export function pricingJsonLd(catalog: CatalogSnapshot, origin: string, currency: string) {
  const tiffin = new Set(dietPlans(catalog.plans).filter((p) => TEMPLATES[p.planType].listedOnMainSite).map((p) => p.key));
  const offers = orderableSizes(catalog).map((m) => ({
    ...offer(origin, currency, priceOf(m), deliveryCharge(catalog, priceOf(m)), tiffin.has(m.planKey) ? sizePath(m.key) : "/pricing"),
    name: m.name,
  }));
  return offers.length ? { "@context": "https://schema.org", "@type": "OfferCatalog", name: `${BRAND_NAME} plans`, itemListElement: offers } : null;
}

/** A meal size's page, built from its Merchant Center listing so the two never disagree. */
export function productJsonLd(item: MerchantProduct, origin: string, path: string, regions: ReturnType<typeof deliveryRegions>) {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.title,
    description: item.description,
    sku: item.offerId,
    brand: { "@type": "Brand", name: item.brand },
    ...(item.imageLink ? { image: item.imageLink } : {}),
    offers: { ...offer(origin, item.currency, Number(item.priceMicros) / 1e6, Number(item.shippingMicros) / 1e6, path, regions), availability: "https://schema.org/InStock", itemCondition: "https://schema.org/NewCondition" },
  };
}

export function menuJsonLd(days: { label: string; dishes: Record<string, string[]> }[], origin: string) {
  const hasMenuSection = days
    .map((d) => ({ "@type": "MenuSection", name: d.label, hasMenuItem: [...new Set(Object.values(d.dishes).flat())].map((name) => ({ "@type": "MenuItem", name })) }))
    .filter((s) => s.hasMenuItem.length > 0);
  return hasMenuSection.length ? { "@context": "https://schema.org", "@type": "Menu", "@id": `${origin}/menu`, name: "This week's tiffin menu", url: `${origin}/menu`, hasMenuSection } : null;
}

/** JSON for a <script type="application/ld+json">, with "<" escaped so zone names can't close the tag. */
export const jsonLdScript = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
