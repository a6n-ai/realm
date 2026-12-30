"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { emailSchema, passwordSchema } from "@foundry/commons";
import { db } from "@/db/d1/client";
import { atomic } from "@/db/d1/atomic";
import { makePublicId } from "@foundry/database";
import { account, users } from "@/db/d1/schema";
import { hashPassword } from "@/lib/auth/password";

const signUpSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(1, "Name is required").max(120),
  password: passwordSchema,
});

export async function signUpCustomer(input: {
  email: string;
  name: string;
  password: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const { email, name, password } = parsed.data;
  const passwordHash = await hashPassword(password);

  try {
    const result = await (async () => {
      const [existingEmail] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (existingEmail) {
        return { ok: false as const, error: "An account with this email already exists." };
      }

      // Both rows or neither. The unique email index settles two signups racing for one address.
      const userId = makePublicId("usr")();
      await atomic([
        db.insert(users).values({
          id: userId,
          email,
          name,
          role: "user",
          // Typing an address here proves nothing about owning it; an emailed
          // code or Google verifies it later. Marking it verified would let a
          // squatter keep their password when the real owner links Google.
          emailVerified: false,
          passwordSet: true,
        }),
        db.insert(account).values({ accountId: userId, providerId: "credential", userId, password: passwordHash }),
      ]);

      return { ok: true as const };
    })();
    return result;
  } catch {
    return { ok: false, error: "Could not create the account. Try again." };
  }
}
