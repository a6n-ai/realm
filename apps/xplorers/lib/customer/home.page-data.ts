import { bookingsService } from "@/lib/services/bookings.service";
import { studioSessionsService } from "@/lib/services/studio-sessions.service";
import { walletService } from "@/lib/services/wallet.service";
import { loadPublicSessionCards } from "@/lib/sessions/public";
import { toBookingItem } from "./booking-item";

const MORE_UPCOMING = 3;
const BOOKABLE_PREVIEW = 4;

export async function homePageData(user: { id: string; name: string | null; email: string }) {
  const [bookings, timeZone, wallet, publicSessions, bookedIds] = await Promise.all([
    bookingsService.listForUser(user.id),
    studioSessionsService.timezone(),
    walletService.coinsForFamily(user.id, 5),
    loadPublicSessionCards(),
    bookingsService.listConfirmedOccurrencePublicIds(user.id),
  ]);

  const now = Date.now();
  const upcoming = bookings
    .filter((b) => b.startsAt.getTime() >= now && (b.status === "confirmed" || b.status === "pending"))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const attended = bookings.filter((b) => b.status === "confirmed" && b.startsAt.getTime() < now).length;
  const booked = new Set(bookedIds);
  const toBook = publicSessions.cards
    .filter((c) => c.startsAt.getTime() >= now && c.remaining > 0 && !booked.has(c.publicId))
    .slice(0, BOOKABLE_PREVIEW)
    .map((c) => ({ occurrenceKey: c.occurrenceKey, publicId: c.publicId, title: c.title, startsAt: c.startsAt, spots: c.spots }));

  return {
    firstName: user.name?.split(" ")[0] || user.email.split("@")[0] || "",
    upcomingCount: upcoming.length,
    attended,
    wallet: wallet ? { balance: wallet.balance, value: wallet.value } : null,
    next: upcoming[0] ? toBookingItem(upcoming[0]) : null,
    rest: upcoming.slice(1, 1 + MORE_UPCOMING).map(toBookingItem),
    toBook,
    timeZone,
    sessionsTimeZone: publicSessions.timeZone,
  };
}
