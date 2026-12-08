import { FriendWelcome } from "@/components/landing/refer/friend-welcome";
import { ReferContent } from "@/components/landing/refer/refer-content";
import type { friendPageData } from "@/lib/landing/refer.page-data";

export function FriendPageView({ data }: { data: Awaited<ReturnType<typeof friendPageData>> }) {
  if (data.kind === "general") return <ReferContent offer={data.offer} />;
  return <FriendWelcome code={data.code} firstName={data.firstName} friend={data.friend} promo={data.promo} />;
}
