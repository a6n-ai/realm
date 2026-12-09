import { bookingsService } from "@/lib/services/bookings.service";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { loadPublicClasses } from "@/lib/sessions/public";
import { toBookingItem } from "./booking-item";

export async function classesPageData(userPublicId: string, booked: string | undefined) {
  const [bookings, timeZone, classes] = await Promise.all([
    bookingsService.listForUser(userPublicId),
    studioSessionsService.timezone(),
    loadPublicClasses().then((all) => all.filter((c) => c.bookingType === "bookable")),
  ]);
  const now = Date.now();
  const live = (b: { status: string }) => b.status === "confirmed" || b.status === "pending";
  const upcoming = bookings.filter((b) => b.startsAt.getTime() >= now && live(b)).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const past = bookings.filter((b) => b.startsAt.getTime() < now || !live(b)).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime());
  return { justBooked: Boolean(booked), upcoming: upcoming.map(toBookingItem), past: past.map(toBookingItem), classes, timeZone };
}
