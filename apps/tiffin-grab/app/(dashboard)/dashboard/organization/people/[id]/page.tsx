import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { personPageData } from "@/lib/services/organization.page-data";
import { PersonFrame } from "../person-frame";
import { PersonView } from "../person-view";
import { PersonSkeleton } from "./person-skeleton";

export default function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <PersonFrame>
      <Suspense fallback={<PersonSkeleton />}>
        <PersonData params={params} />
      </Suspense>
    </PersonFrame>
  );
}

async function PersonData({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission({ member: ["update"] });
  const person = await personPageData((await params).id);
  if (!person) notFound();
  return <PersonView {...person} />;
}
