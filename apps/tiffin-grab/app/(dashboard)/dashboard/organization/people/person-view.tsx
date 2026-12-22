import type { Bound } from "@/lib/runtime/bound";
import { BreadcrumbLabel } from "@/components/dashboard/app-breadcrumbs";
import type { personPageData } from "@/lib/services/organization.page-data.d1";
import { MemberDetail } from "../members/member-panel";

export function PersonView({ data, resources }: NonNullable<Awaited<ReturnType<Bound<typeof personPageData>>>>) {
  return (
    <>
      <BreadcrumbLabel segment={data.access.id} label={data.member.name || data.member.email || "Person"} />
      <MemberDetail data={data} resources={resources} />
    </>
  );
}
