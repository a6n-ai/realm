import type { Db } from "@/db/d1/client";
import { loadKitchenCountsD1 } from "@/lib/landing/kitchen-counts.d1";
import { reviewsD1 } from "@/lib/landing/reviews.d1";
import { loadSiteFactsD1 } from "@/lib/landing/site-facts.d1";
import { shapeAbout } from "./about.shape";

export async function aboutPageDataD1(db: Db) {
  const [facts, counts, reviews] = await Promise.all([loadSiteFactsD1(db), loadKitchenCountsD1(db), reviewsD1(db).summaryOrNull("tiffingrab")]);
  return shapeAbout(facts, counts, reviews);
}
