import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { peoplePageData } from "@/lib/services/organization.page-data";
import { personHref } from "../../redirects";
import { PeopleSkeleton, PeopleView } from "../people-view";

type SearchParams = Promise<Record<string, string | undefined>>;

export default function PeoplePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<PeopleSkeleton />}>
      <PeopleData searchParams={searchParams} />
    </Suspense>
  );
}

async function PeopleData({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ member: ["update"] });
  const sp = await searchParams;
  if (sp.member) redirect(personHref(sp.member));
  return <PeopleView {...await peoplePageData(sp)} />;
}
