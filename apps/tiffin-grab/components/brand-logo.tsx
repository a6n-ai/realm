import Image from "next/image";
import Link from "next/link";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { cn } from "@foundry/ui/cn";

// Tiffin icon traced from the brand PNGs in docs/Tiffin Grab Logos.
export function BrandMark({ className }: { className?: string }) {
  return <Image src="/brand/mark.svg" alt="" width={40} height={40} priority className={cn("size-9 shrink-0", className)} />;
}

// Live text in the surrounding font, coloured like the logo: "Tiffin" orange, "Grab" green.
// Forest (#185936) on light; on dark backgrounds the logo's leaf green (#72A94B) keeps contrast.
export function BrandWordmark({ className, grabClassName = "text-[#185936] dark:text-[#72A94B]" }: { className?: string; grabClassName?: string }) {
  return (
    <span className={cn("font-bold leading-none tracking-[-0.02em] whitespace-nowrap", className)}>
      <span className="text-(--brand)">Tiffin</span>
      <span className={grabClassName}>Grab</span>
    </span>
  );
}

// HealthGrab by TiffinGrab: a text wordmark in the Health green with the parent brand beneath it.
export function HealthWordmark({ className }: { className?: string }) {
  return (
    <span className={cn("flex flex-col leading-none", className)}>
      <span className="font-bold tracking-[-0.02em] whitespace-nowrap text-(--brand)">{HEALTH_BRAND_NAME}</span>
      <span className="mt-0.5 text-[0.62em] font-medium tracking-[0.04em] whitespace-nowrap opacity-70">by TiffinGrab</span>
    </span>
  );
}

export function HealthBrandLink({ href }: { href: string }) {
  return <Link href={href} aria-label="HealthGrab home"><HealthWordmark className="text-title-3 max-[359px]:text-subhead" /></Link>;
}
