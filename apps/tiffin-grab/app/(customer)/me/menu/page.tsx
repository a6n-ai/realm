import { MenuPageView } from "@/components/customer/meals/menu-page-view";
import { requireCustomerIdOrRedirect } from "@/lib/account/customer";
import { menuPageData } from "@/lib/menu/menu.page-data";
import { currentMode } from "@/lib/mode/current-mode";

export default async function MenuPage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const userId = await requireCustomerIdOrRedirect();
  return <MenuPageView data={await menuPageData(userId, (await searchParams).week, await currentMode(userId))} />;
}
