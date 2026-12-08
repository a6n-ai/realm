import { BRAND_NAME } from "@/lib/brand";
import "@/app/styles/public.css";
import type { Metadata } from "next";
import { PublicShell } from "@/components/landing/public-shell";
import { NotFoundContent } from "@/components/landing/not-found-content";

export const metadata: Metadata = { title: `Page not found | ${BRAND_NAME}`, robots: { index: false } };

export default function NotFound() {
  return (
    <PublicShell>
      <NotFoundContent />
    </PublicShell>
  );
}
