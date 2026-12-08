import { DeliverySectionView, type DeliveryLook } from "@/components/landing/delivery-section-view";
import { deliverySectionData } from "@/lib/landing/delivery-section.page-data";

export async function DeliverySection({ orgId, ...look }: DeliveryLook & { orgId: string | null }) {
  return <DeliverySectionView {...look} {...await deliverySectionData(orgId)} />;
}
