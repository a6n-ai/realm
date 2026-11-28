import type { ReactNode } from "react";
import { PublicShell } from "@/components/landing/public-shell";

// display: contents keeps the wrapper out of layout; health/layout.tsx sets its own data-site.
export default function BrandLayout({ children }: { children: ReactNode }) {
  return <div data-site="tiffingrab" className="contents"><PublicShell>{children}</PublicShell></div>;
}
