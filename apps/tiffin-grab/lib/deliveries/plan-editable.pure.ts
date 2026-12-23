import { ENDED, inOrderStatuses } from "@/lib/orders/status";

export const isPlanClosed = (order: { status: string } | undefined) => !order || inOrderStatuses(ENDED, order.status);
