import { DeliverySectionView, type DeliveryLook } from "@/components/landing/delivery-section-view";
import { deliverySectionData } from "@/lib/landing/delivery-section.page-data";

// "Do we deliver to you?": one map card. Every area we serve is a dot on the map,
// and the postal check floats over it.
export async function DeliverySection({ orgId, ...look }: DeliveryLook & { orgId: string | null }) {
  return <DeliverySectionView {...look} {...await deliverySectionData(orgId)} />;
}
