import { Suspense } from "react";
import { requirePagePermission } from "@/lib/auth/guards";
import { clientsPageData } from "@/lib/services/organization.page-data";
import { ClientsSkeleton, ClientsView } from "../clients-view";

type SearchParams = Promise<{ sort?: string; dir?: string }>;

export default async function ClientsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ member: ["update"] });
  return (
    <Suspense fallback={<ClientsSkeleton />}>
      <ClientsData searchParams={searchParams} />
    </Suspense>
  );
}

async function ClientsData({ searchParams }: { searchParams: SearchParams }) {
  return <ClientsView {...await clientsPageData(await searchParams)} />;
}
