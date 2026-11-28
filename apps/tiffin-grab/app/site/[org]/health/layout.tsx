import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Bricolage_Grotesque, Caveat } from "next/font/google";
import { PublicShell } from "@/components/landing/public-shell";
import { healthOrigin } from "@/lib/routing/apex";
import "@/components/landing/styles/health.css";

// Health's own faces, loaded on health. only: a chunky display grotesque (its width axis is what narrows the headings)
// and a handwritten accent. Body copy stays the shared Poppins.
const display = Bricolage_Grotesque({ variable: "--font-hg-display", subsets: ["latin"], axes: ["wdth"] });
const script = Caveat({ variable: "--font-hg-script", subsets: ["latin"], weight: "700" });

// Canonical and share URLs name health.<apex>. data-site turns on the green tokens (globals.css) for the whole page, shell included.
export function generateMetadata(): Metadata {
  return { metadataBase: new URL(healthOrigin()), icons: { icon: { url: "/brand/healthgrab-icon.svg", type: "image/svg+xml", sizes: "any" }, apple: "/brand/healthgrab-apple-touch.png" } };
}

export default function HealthLayout({ children }: { children: ReactNode }) {
  return <div data-site="healthgrab" className={`contents ${display.variable} ${script.variable}`}><PublicShell site="health">{children}</PublicShell></div>;
}
