import Link from "@/lib/web/link";
import { BrandMark, BrandWordmark } from "@/components/brand-logo";

export function AppBrand({
  href,
  subtitle,
}: {
  href: string;
  subtitle?: string;
}) {
  return (
    <Link
      href={href}
      className="flex min-w-0 max-w-full items-center gap-2.5"
      aria-label="TiffinGrab home"
    >
      <BrandMark />
      <div className="flex min-w-0 flex-col leading-none">
        <BrandWordmark className="truncate text-base" />
        {subtitle ? (
          <span className="text-muted-foreground mt-0.5 truncate text-caption-2 font-medium tracking-wide uppercase">
            {subtitle}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
