import { cache } from "react";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/guards";
import { customerProfile } from "@/lib/customers/customer-record.page-data";

// The header and the open tab both read the profile; cache() makes that one query per request.
export const loadCustomer = cache(async (id: string) => {
  await requirePagePermission({ customer: ["read"] });
  return { profile: (await customerProfile(id)) ?? notFound() };
});
