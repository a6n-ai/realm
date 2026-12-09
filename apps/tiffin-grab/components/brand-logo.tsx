import Image from "@/lib/web/image";
import Link from "@/lib/web/link";
import { HEALTH_BRAND_NAME } from "@/lib/brand";
import { cn } from "@foundry/ui/cn";

export function BrandMark({ className }: { className?: string }) {
  return <Image src="/brand/mark.svg" alt="" width={40} height={40} priority className={cn("size-9 shrink-0", className)} />;
}

// Leaf green (#72A94B) replaces forest on dark backgrounds for contrast.
export function BrandWordmark({ className, grabClassName = "text-[#185936] dark:text-[#72A94B]" }: { className?: string; grabClassName?: string }) {
  return (
    <span className={cn("font-bold leading-none tracking-[-0.02em] whitespace-nowrap", className)}>
      <span className="text-(--brand)">Tiffin</span>
      <span className={grabClassName}>Grab</span>
    </span>
  );
}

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
