import { AccountView } from "@/components/customer/account/account-view";
import { accountPageData } from "@/lib/account/account.page-data";
import { requireAccountUser } from "@/lib/account/current-user";

export default async function MeAccountPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const [{ user, role }, { section }] = await Promise.all([requireAccountUser(), searchParams]);
  return <AccountView data={await accountPageData(user, role, section)} />;
}
