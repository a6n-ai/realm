import Link from "@/lib/web/link";
import { BRAND_NAME, HEALTH_BRAND_NAME, type Brand } from "@/lib/brand";

const OPTIONS: { site: Brand; label: string }[] = [
  { site: "tiffingrab", label: BRAND_NAME },
  { site: "healthgrab", label: HEALTH_BRAND_NAME },
];

/** Segmented control over `?site=`. Plain links, so it needs no client code; `href` is the page it sits on. */
export function SitePicker({ site, href }: { site: Brand; href: string }) {
  return (
    <nav aria-label="Site" className="bg-muted inline-flex gap-1 rounded-lg p-1">
      {OPTIONS.map((o) => (
        <Link
          key={o.site}
          href={o.site === "tiffingrab" ? href : `${href}?site=${o.site}`}
          aria-current={o.site === site ? "page" : undefined}
          className={`rounded-md px-3 py-1 text-sm transition-colors ${o.site === site ? "bg-background font-medium shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}
