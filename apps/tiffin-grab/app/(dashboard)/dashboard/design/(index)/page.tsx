import { requirePagePermission } from "@/lib/auth/guards";
import { DesignView } from "../design-view";

export default async function DesignPage() {
  await requirePagePermission({ settings: ["read"] });
  return <DesignView />;
}
