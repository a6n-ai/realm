import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { PageSkeleton } from "@/components/ds";
import { assertStaffSession } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import { overviewPageData } from "@/lib/overview/overview.page-data";
import { OverviewView } from "../_overview/overview-view";

type SearchParams = Promise<Record<string, string | undefined>>;

// The page shell returns synchronously (no top-level await), so `loading.tsx`
// never fires — instead the role gate and each data region stream into their own
// <Suspense> with a skeleton that mirrors the resolved component.
export default function DashboardOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<PageSkeleton variant="table" stats={4} columns={5} action={false} />}>
      <DashboardData searchParams={searchParams} />
    </Suspense>
  );
}

// Staff-only: the overview exposes business-wide stats and customer PII (the layout already sends customers to /me).
async function DashboardData({ searchParams }: { searchParams: SearchParams }) {
  await assertStaffSession();
  const session = await getSession();
  if (!session?.user) redirect("/login");
  const page = await overviewPageData(session, await searchParams);
  return <OverviewView page={page} wait={(value, view) => <Section of={value} view={view} />} />;
}

async function Section<T>({ of, view }: { of: Promise<T>; view: (value: T) => ReactNode }) {
  return view(await of);
}
