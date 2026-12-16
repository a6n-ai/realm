import { summaryOrNull } from "@/lib/landing/reviews";
import { loadSiteFacts } from "@/lib/landing/site-facts";
import { loadKitchenCounts } from "@/lib/landing/kitchen-counts";
import { shapeAbout } from "./about.shape";

export async function aboutPageData() {
  const [facts, counts, reviews] = await Promise.all([loadSiteFacts(), loadKitchenCounts(), summaryOrNull("tiffingrab")]);
  return shapeAbout(facts, counts, reviews);
}
