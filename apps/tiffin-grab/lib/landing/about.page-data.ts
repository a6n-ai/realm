import { summaryOrNull } from "@/lib/landing/reviews";
import { loadSiteFacts } from "@/lib/landing/site-facts";
import { deliveryLine, dropOffNote } from "@/lib/landing/llms-text";
import { loadKitchenCounts, roundedCount } from "@/lib/landing/kitchen-counts";
import { shortMoney } from "@/lib/landing/live-figures";
import { publicOrigin } from "@/lib/routing/apex";


export async function aboutPageData() {
  const [facts, counts, reviews] = await Promise.all([loadSiteFacts(), loadKitchenCounts(), summaryOrNull("tiffingrab")]);
  const origin = publicOrigin();
  const stats = [
    counts && counts.tiffins > 0 ? { n: roundedCount(counts.tiffins), label: "tiffins delivered" } : null,
    counts && counts.households > 0 ? { n: roundedCount(counts.households), label: "GTA households fed" } : null,
    facts.areas.length ? { n: String(facts.areas.length), label: "delivery areas" } : null,
    reviews && reviews.total > 0 ? { n: `${reviews.rating.toFixed(1)}★`, label: `on Google, from ${reviews.total} reviews` } : null,
  ].filter((s): s is { n: string; label: string } => s != null);

  const steps = [
    { title: "Cooked in the morning", body: "Dal, sabzi and roti, cooked in small batches the morning they go out." },
    { title: "Packed the same day", body: "Each tiffin is packed for one person and one day, in the size you picked." },
    {
      title: "Delivered in your window",
      body: `Monday to Friday${facts.runs.length ? `, in one of ${facts.runs.length} delivery windows set by your postal code` : ""}. Weekend tiffins come with Friday's delivery.`,
    },
    {
      title: "Changed the night before",
      body: `Pause, skip or move any day${facts.cutoff ? ` until ${facts.cutoff} the night before` : " before its cutoff"}.`,
    },
  ];

  const promises = [
    facts.free ? { title: "Free delivery", body: `No delivery fee, on every plan.${dropOffNote(facts)}` } : { title: "Delivery shown up front", body: deliveryLine(facts) },
    facts.from != null
      ? { title: "One price per tiffin", body: `From ${shortMoney(facts.from, facts.currency)} a tiffin${facts.biggestOff ? `, up to ${facts.biggestOff}% off on longer plans` : ""}. You see the total before you pay.` }
      : null,
    { title: "Veg and non-veg", body: "Every meal size lists what is in it and its calories, so you know what arrives." },
  ].filter((p): p is { title: string; body: string } => p != null);

  const aboutLd = {
    "@context": "https://schema.org",
    "@type": "AboutPage",
    "@id": `${origin}/about`,
    url: `${origin}/about`,
    name: "About TiffinGrab",
    about: { "@id": `${origin}/#business` },
  };
  return { origin, stats, steps, promises, areas: facts.areas, aboutLd };
}
