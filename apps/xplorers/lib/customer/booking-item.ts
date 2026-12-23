import type { BookingListItem } from "@/components/customer/classes/booking-row";

/** The six fields a booking row draws; the service's row also carries internal ids and prices. */
export function toBookingItem(b: BookingListItem): BookingListItem {
  return { publicId: b.publicId, sessionTitle: b.sessionTitle, startsAt: b.startsAt, seats: b.seats, status: b.status, paymentPublicId: b.paymentPublicId };
}
