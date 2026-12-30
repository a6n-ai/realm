import { UpdatableRepository } from "@foundry/database";
import { db, type Db } from "@/db/d1/client";
import { bookings } from "@/db/d1/schema";

export type BookingRow = typeof bookings.$inferSelect;

export class BookingsRepository extends UpdatableRepository<typeof bookings, Db, string> {}

export const bookingsRepository = new BookingsRepository(db, bookings, bookings.publicId, bookings.id);
