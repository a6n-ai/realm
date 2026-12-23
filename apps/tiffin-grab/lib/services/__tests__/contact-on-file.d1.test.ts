import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getContactOnFile } from "../contact-on-file.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("contact-on-file.d1", () => {
  it("prefers account contact and latest order address as one unit", async () => {
    const a = await seedOrder(h.db, "active");
    await h.db.update(s.users).set({ name: "Account Name", phone: "+14035550100", addressLine: "99 Old Rd", city: "Edmonton", postalCode: "T5T 5T5" }).where(eq(s.users.id, a.user.id));
    expect(await getContactOnFile(h.db, a.user.id)).toEqual({
      fullName: "Account Name",
      email: a.user.email,
      phone: "+14035550100",
      addressLine: "1 Main",
      addressUnit: "",
      city: "Calgary",
      postalCode: "T2T2T2",
    });
    expect(await getContactOnFile(h.db, "usr_missing")).toBeNull();
  });
});
