import { DeliverySectionView, type DeliveryLook } from "@/components/landing/delivery-section-view";
import { deliverySectionData } from "@/lib/wire/landing-pages.d1";

export async function DeliverySection({ orgId, ...look }: DeliveryLook & { orgId: string | null }) {
  return <DeliverySectionView {...look} {...await deliverySectionData(orgId)} />;
}
