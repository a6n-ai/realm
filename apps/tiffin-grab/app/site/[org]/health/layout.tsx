import type { Metadata } from "next";
import type { ReactNode } from "react";
import { healthOrigin } from "@/lib/routing/apex";

// Canonical and share URLs name health.<apex>. data-site turns on the green tokens (globals.css) for the whole page, shell included.
export function generateMetadata(): Metadata {
  return { metadataBase: new URL(healthOrigin()) };
}

export default function HealthLayout({ children }: { children: ReactNode }) {
  return <div data-site="healthgrab" className="contents">{children}</div>;
}
