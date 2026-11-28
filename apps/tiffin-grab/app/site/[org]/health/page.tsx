import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageIntro } from "@/components/landing/public-shell";
import { BuildTiffinLink } from "@/components/landing/build-tiffin-link";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { pageMeta } from "@/lib/landing/meta";

export const metadata: Metadata = pageMeta(`Healthy Meal Plans Delivered | ${HEALTH_BRAND_NAME}`, "Balanced, portion-measured meals cooked fresh and delivered to your door on a weekly plan.", "/");
export const revalidate = 3600;
export const dynamic = "error";

export default function HealthHomePage() {
  return (
    <div className="lp-wrap lp-section">
      <PageIntro
        eyebrow={HEALTH_BRAND_NAME}
        title={<>Eat well, <span className="c-accent">every day.</span></>}
        lede="Balanced meals cooked fresh and delivered weekly. Pick a plan, see the menu, and we handle the rest."
      >
        <div className="lp-actions lp-actions--start">
          {/* /subscribe lives on app.: health. 308s it there with ?mode=healthy. */}
          <BuildTiffinLink href="/subscribe" className="lp-cta">Start a plan<ArrowRight aria-hidden className="size-4" strokeWidth={2.2} /></BuildTiffinLink>
          <Link href="/menu" className="lp-textlink">See this week&apos;s menu<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
          <Link href="/pricing" className="lp-textlink">Plans and prices<ArrowRight aria-hidden className="size-4" strokeWidth={2} /></Link>
        </div>
      </PageIntro>
    </div>
  );
}
