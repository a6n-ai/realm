import { AccountPage } from "@/components/customer/account/account-page";
import { ACCOUNT_SECTIONS } from "@/components/customer/account/sections.config";
import type { AccountPageData } from "@/lib/account/account.page-data.d1";

export function AccountView({ data: { activeKey, ...data } }: { data: AccountPageData }) {
  return <AccountPage {...data} active={ACCOUNT_SECTIONS.find((s) => s.key === activeKey) ?? null} />;
}
