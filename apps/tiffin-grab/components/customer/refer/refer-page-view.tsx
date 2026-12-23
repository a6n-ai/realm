import type { ReactNode } from "react";
import { PageHeader } from "@/components/kit";

export function ReferPageView({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <PageHeader eyebrow="Refer" title="Share TiffinGrab," accent="earn coins." subtitle="Friends who sign up with your code get coins too." />
      {children}
    </div>
  );
}
