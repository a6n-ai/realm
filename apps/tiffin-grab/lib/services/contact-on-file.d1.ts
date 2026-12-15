import { desc, eq } from "drizzle-orm";
import type { Db } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

export type ContactOnFile = {
  fullName: string;
  email: string;
  phone: string;
  addressLine: string;
  addressUnit: string;
  city: string;
  postalCode: string;
};

/** Customer's contact details (customer-facing, scoped by `userId`). Address comes from the most recent order first. */
export async function getContactOnFile(db: Db, userId: string): Promise<ContactOnFile | null> {
  const [[profile], [lastOrder]] = await Promise.all([
    db
      .select({
        name: s.users.name,
        email: s.users.email,
        phone: s.users.phone,
        addressLine: s.users.addressLine,
        addressUnit: s.users.addressUnit,
        city: s.users.city,
        postalCode: s.users.postalCode,
      })
      .from(s.users)
      .where(eq(s.users.id, userId))
      .limit(1),
    db
      .select({
        fullName: s.orders.fullName,
        addressLine: s.orders.addressLine,
        addressUnit: s.orders.addressUnit,
        city: s.orders.city,
        postalCode: s.orders.postalCode,
      })
      .from(s.orders)
      .where(eq(s.orders.userId, userId))
      .orderBy(desc(s.orders.createdAt))
      .limit(1),
  ]);
  if (!profile) return null;

  const address = lastOrder?.addressLine
    ? lastOrder
    : { addressLine: profile.addressLine, addressUnit: profile.addressUnit, city: profile.city, postalCode: profile.postalCode };

  return {
    fullName: profile.name || lastOrder?.fullName || "",
    email: profile.email ?? "",
    phone: profile.phone ?? "",
    addressLine: address.addressLine ?? "",
    addressUnit: address.addressUnit ?? "",
    city: address.city ?? "",
    postalCode: address.postalCode ?? "",
  };
}
