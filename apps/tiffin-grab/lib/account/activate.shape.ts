import { inStatuses, UNPAID } from "@/lib/payments/status";

export type ActivationFound = {
  order: { deploymentId: string | null; status: string; latitude: number | null; longitude: number | null };
  payment: { publicId: string; status: string } | undefined;
  owns: boolean;
};

export function activationState({ order, payment }: ActivationFound) {
  return order.status === "waitlisted" ? ("waitlisted" as const)
    : payment?.status === "pending_verification" ? ("review" as const)
    : payment && inStatuses(UNPAID, payment.status) ? ("pay" as const)
    : ("active" as const);
}

/** The payment id the viewer may see details of: the owner's alone, staff get the "sign in" line. */
export const ownedPaymentId = ({ owns, payment }: ActivationFound) => (owns && payment ? payment.publicId : null);

export const activationLocation = ({ order }: ActivationFound) => (order.latitude != null && order.longitude != null ? { lat: order.latitude, lng: order.longitude } : null);
