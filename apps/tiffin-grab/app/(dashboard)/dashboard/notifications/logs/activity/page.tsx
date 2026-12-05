import { Suspense } from "react";
import { NoAccessNote } from "@/components/auth/can";
import { requirePagePermission } from "@/lib/auth/guards";
import { notificationActivityPageData } from "@/lib/notifications/activity.page-data";
import { ActivityCard } from "../log-cards";
import { CustomerLogsTable, CustomerLogsTableSkeleton } from "@/app/(dashboard)/dashboard/settings/logs/customers/customer-logs-table";

type SearchParams = Promise<Record<string, string | undefined>>;

export default async function NotificationActivityLogsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requirePagePermission({ notification: ["read"] });
  return (
    <ActivityCard>
      <Suspense fallback={<CustomerLogsTableSkeleton />}>
        <ActivityData searchParams={searchParams} />
      </Suspense>
    </ActivityCard>
  );
}

async function ActivityData({ searchParams }: { searchParams: SearchParams }) {
  const data = await notificationActivityPageData(await searchParams);
  if (!data) return <NoAccessNote />;
  return <CustomerLogsTable {...data} hideDate />;
}
