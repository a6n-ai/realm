import { breadcrumbJsonLd, jsonLdScript } from "@/lib/landing/business-jsonld";
import { publicOrigin } from "@/lib/routing/apex";

/** A client-rendered page passes the origin: the env is server-only. */
export function BreadcrumbSchema({ name, path, origin = publicOrigin() }: { name: string; path: string; origin?: string }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbJsonLd(origin, name, path)) }} />;
}
